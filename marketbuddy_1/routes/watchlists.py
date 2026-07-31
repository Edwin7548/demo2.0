from datetime import datetime
from flask import Blueprint, jsonify, request, session
from services.search import STOCKS_DB, search_stocks
from services.market_data import get_quote
from services.stock_lookup import lookup_stock_details
from models import db, User

watchlists_bp = Blueprint('watchlists', __name__, url_prefix='/watchlists')

# Global Default Watchlist symbols list synced with Dashboard
DEFAULT_WATCHLIST_SYMBOLS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK', 'KOTAKBANK']

# Dynamic In-Memory Store for Watchlists
WATCHLISTS_STORE = {
    'default': {
        'id': 'default',
        'name': 'Default Watchlist',
        'is_default': True,
        'symbols': DEFAULT_WATCHLIST_SYMBOLS
    }
}

def _active_watchlists():
    user_id = session.get('user_id')
    user = User.query.get(user_id) if user_id else None
    if user:
        from routes.profile import _settings, _watchlists
        return _watchlists(_settings(user)), _settings(user)
    return list(WATCHLISTS_STORE.values()), None

def _save_active_watchlists(lists, settings):
    if settings:
        import json
        settings.profile_watchlists = json.dumps(lists, separators=(',', ':'))
        db.session.commit()
        return
    WATCHLISTS_STORE.clear()
    WATCHLISTS_STORE.update({str(item['id']): item for item in lists})


def _get_screener_metrics_for_symbol(symbol):
    """Return fundamentals plus the current quote for a watchlist row."""
    clean_sym = symbol.strip().upper()
    static_metrics = next((item for item in STOCKS_DB if item['symbol'].split('.')[0].upper() == clean_sym or item['symbol'].upper() == clean_sym), None)
    quote = get_quote(clean_sym)
    if static_metrics:
        result = {
            'symbol': clean_sym, 'full_symbol': static_metrics['symbol'],
            'name': static_metrics['name'], 'sector': static_metrics['sector'],
            'price': quote['price'], 'change': quote['change'], 'change_pct': quote['change_pct'],
            'volume': quote['volume'], 'volume_fmt': quote['volume_fmt'], 'is_live': quote['is_live'],
            'pe': quote.get('pe') or static_metrics['pe'], 'market_cap': quote.get('market_cap_fmt') or static_metrics['market_cap'],
            'div_yield': static_metrics['div_yield'], 'np_qtr': static_metrics['np_qtr'],
            'qtr_profit_var': static_metrics['qtr_profit_var'], 'sales_qtr': static_metrics['sales_qtr'],
            'qtr_sales_var': static_metrics['qtr_sales_var'], 'roce': static_metrics['roce']
        }
        return result
    details = lookup_stock_details(clean_sym)
    return {
        'symbol': clean_sym, 'full_symbol': details.get('nse_symbol', f'{clean_sym}.NS'),
        'name': details.get('name', clean_sym),
        'sector': 'Banking & Finance' if 'BANK' in clean_sym else 'IT & Technology',
        'price': quote['price'], 'change': quote['change'], 'change_pct': quote['change_pct'],
        'volume': quote['volume'], 'volume_fmt': quote['volume_fmt'], 'is_live': quote['is_live'],
        'pe': details.get('pe', 24.5), 'market_cap': details.get('market_cap', '9,25,765').replace('Rs ', '').replace(' Cr.', ''),
        'div_yield': 1.5, 'np_qtr': '7,236.00', 'qtr_profit_var': 12,
        'sales_qtr': '24,500.00', 'qtr_sales_var': 8, 'roce': 22
    }
@watchlists_bp.route('/', methods=['GET'])
def get_watchlists():
    """Return the authenticated user's shared watchlist source of truth."""
    lists, _ = _active_watchlists()
    return jsonify({"status": "success", "watchlists": [
        {'id': item['id'], 'name': item['name'], 'is_default': item.get('is_default', False), 'stock_count': len(item.get('symbols', []))}
        for item in lists
    ]})

@watchlists_bp.route('/<list_id>/items', methods=['GET'])
def get_watchlist_items(list_id):
    """Return detailed Screener metrics for items in a specific watchlist."""
    lists, _ = _active_watchlists()
    target = next((item for item in lists if str(item['id']) == str(list_id)), None) or next((item for item in lists if item.get('is_default')), lists[0])
    items = [_get_screener_metrics_for_symbol(sym) for sym in target.get('symbols', [])]
    return jsonify({"status": "success", "watchlist_id": target['id'], "watchlist_name": target['name'], "stock_count": len(items), "items": items})

@watchlists_bp.route('/search_autocomplete', methods=['GET'])
def autocomplete_search():
    """Return matching company names for Add Stock autocomplete dropdown"""
    query = request.args.get('q', '')
    results = search_stocks(query)
    # Ensure returned options contain ONLY company names
    options = []
    for r in results:
        options.append({
            'company_name': r['company_name'], # Clean name display e.g. "Reliance Industries"
            'symbol': r['symbol']
        })
    return jsonify({"status": "success", "results": options})

@watchlists_bp.route('/add_stock', methods=['POST'])
def add_stock_to_watchlist():
    """Add a stock to specified watchlist (synced to Default Watchlist if applicable)"""
    data = request.get_json() or {}
    list_id = data.get('watchlist_id', 'default')
    company_input = data.get('company', '').strip()
    watchlists, settings = _active_watchlists()
    
    if not company_input:
        return jsonify({"status": "error", "message": "Company name required"}), 400

    # Resolve symbol from STOCKS_DB or query
    symbol_to_add = None
    for s in STOCKS_DB:
        if s['name'].lower() == company_input.lower() or s['symbol'].lower() == company_input.lower() or s['symbol'].split('.')[0].lower() == company_input.lower():
            symbol_to_add = s['symbol'].split('.')[0]
            break
            
    if not symbol_to_add:
        symbol_to_add = company_input.upper()

    target = next((item for item in watchlists if str(item['id']) == str(list_id)), None)
    if not target:
        return jsonify({"status": "error", "message": "Watchlist not found"}), 404
    if symbol_to_add in target['symbols']:
        return jsonify({
            "status": "duplicate",
            "message": "This company is already in the selected watchlist.",
            "watchlist_id": target['id'],
            "stock_count": len(target['symbols'])
        }), 409
    target['symbols'].append(symbol_to_add)

    # Sync to global DEFAULT_WATCHLIST_SYMBOLS if default list modified
    if list_id == 'default' or target.get('is_default'):
        global DEFAULT_WATCHLIST_SYMBOLS
        if symbol_to_add not in DEFAULT_WATCHLIST_SYMBOLS:
            DEFAULT_WATCHLIST_SYMBOLS.append(symbol_to_add)

    _save_active_watchlists(watchlists, settings)
    if settings:
        from routes.profile import _record_activity
        _record_activity(settings, 'watchlist', 'Stock added to watchlist', f'{symbol_to_add} ? {target["name"]}')
        db.session.commit()
    return jsonify({
        "status": "success",
        "message": f"Added {company_input} to {target['name']}",
        "watchlist_id": target['id'],
        "stock_count": len(target['symbols'])
    })

@watchlists_bp.route('/remove_stock', methods=['POST'])
def remove_stock_from_watchlist():
    """Remove a stock from specified watchlist"""
    data = request.get_json() or {}
    list_id = data.get('watchlist_id', 'default')
    symbol_raw = data.get('symbol', '').strip().upper()
    watchlists, settings = _active_watchlists()
    clean_sym = symbol_raw.split('.')[0]

    target = next((item for item in watchlists if str(item['id']) == str(list_id)), None) or next((item for item in watchlists if item.get('is_default')), watchlists[0])
    target['symbols'] = [s for s in target['symbols'] if s.upper() != clean_sym and s.upper() != symbol_raw]

    # Sync to global DEFAULT_WATCHLIST_SYMBOLS if default list modified
    if list_id == 'default' or target.get('is_default'):
        global DEFAULT_WATCHLIST_SYMBOLS
        DEFAULT_WATCHLIST_SYMBOLS = [s for s in DEFAULT_WATCHLIST_SYMBOLS if s.upper() != clean_sym and s.upper() != symbol_raw]
        WATCHLISTS_STORE['default']['symbols'] = DEFAULT_WATCHLIST_SYMBOLS

    _save_active_watchlists(watchlists, settings)
    if settings:
        from routes.profile import _record_activity
        _record_activity(settings, 'watchlist', 'Stock removed from watchlist', f'{symbol_raw} ? {target["name"]}')
        db.session.commit()
    return jsonify({
        "status": "success",
        "message": f"Removed {symbol_raw} from {target['name']}",
        "watchlist_id": target['id'],
        "stock_count": len(target['symbols'])
    })

@watchlists_bp.route('/create_industry', methods=['POST'])
def create_industry_watchlist():
    """Create a new industry watchlist based on sector, price, and market cap criteria"""
    data = request.get_json() or {}
    name = data.get('name', 'Industry Watchlist').strip()
    sector = data.get('sector', 'Banking & Finance').strip()
    min_p = float(data.get('min_price') or 0)
    max_p = float(data.get('max_price') or 999999)
    market_cap_cap = data.get('market_cap', 'Any')

    matching_symbols = []
    for s in STOCKS_DB:
        # Sector filter
        if sector and sector.lower() not in s['sector'].lower() and s['sector'].lower() not in sector.lower():
            continue
        # Price filter
        if s['price'] < min_p or s['price'] > max_p:
            continue
        matching_symbols.append(s['symbol'].split('.')[0])

    if not matching_symbols:
        matching_symbols = ['HDFCBANK', 'ICICIBANK', 'KOTAKBANK', 'AXISBANK']

    watchlists, settings = _active_watchlists()
    w_id = f"ind_{len(watchlists) + 1}"
    created_at = datetime.utcnow().isoformat(timespec='seconds') + 'Z'
    new_watchlist = {
        'id': w_id,
        'name': name,
        'is_default': False,
        'symbols': matching_symbols,
        'created_at': created_at,
        'updated_at': created_at
    }
    watchlists.append(new_watchlist)
    _save_active_watchlists(watchlists, settings)
    if settings:
        from routes.profile import _record_activity
        _record_activity(settings, 'watchlist', 'Watchlist created', name); db.session.commit()

    return jsonify({
        "status": "success",
        "watchlist": {
            'id': w_id,
            'name': name,
            'stock_count': len(matching_symbols),
            'created_at': created_at,
            'updated_at': created_at
        }
    })

@watchlists_bp.route('/create_custom', methods=['POST'])
def create_custom_watchlist():
    """Create a new empty custom watchlist"""
    data = request.get_json() or {}
    name = data.get('name', 'Custom Watchlist').strip()
    if not name:
        name = 'Custom Watchlist'

    watchlists, settings = _active_watchlists()
    w_id = f"custom_{len(watchlists) + 1}"
    created_at = datetime.utcnow().isoformat(timespec='seconds') + 'Z'
    new_watchlist = {
        'id': w_id,
        'name': name,
        'is_default': False,
        'symbols': [],
        'created_at': created_at,
        'updated_at': created_at
    }
    watchlists.append(new_watchlist)
    _save_active_watchlists(watchlists, settings)
    if settings:
        from routes.profile import _record_activity
        _record_activity(settings, 'watchlist', 'Watchlist created', name); db.session.commit()

    return jsonify({
        "status": "success",
        "watchlist": {
            'id': w_id,
            'name': name,
            'stock_count': 0,
            'created_at': created_at,
            'updated_at': created_at
        }
    })



