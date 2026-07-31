from flask import Blueprint, render_template, jsonify
from services.market_data import get_quote, get_top_gainers_and_losers
from models import Alert
from routes.alerts import evaluate
import routes.watchlists as wl_module

dashboard_bp = Blueprint('dashboard', __name__, url_prefix='/dashboard')

@dashboard_bp.route('/')
def index():
    return render_template('index.html')

@dashboard_bp.route('/api/summary')
def summary_api():
    """Return live quotes for default watchlist, top gainers, and top losers via yfinance"""
    watchlist_data = []
    symbols = getattr(wl_module, 'DEFAULT_WATCHLIST_SYMBOLS', ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK'])
    for sym in symbols:
        quote = get_quote(sym)
        watchlist_data.append({
            'symbol': quote['symbol'],
            'name': quote['name'],
            'price': quote['price'],
            'currency_sym': quote.get('currency_sym', '₹'),
            'change': quote['change'],
            'change_pct': quote['change_pct'],
            'volume': quote.get('volume_fmt', str(quote.get('volume', 0))),
            'market_cap': quote.get('market_cap_fmt'), 'pe': quote.get('pe'),
            'is_gain': quote['change'] >= 0,
            'is_live': quote.get('is_live', False),
            'data_source': quote.get('data_source', 'unknown')
        })

    movers = get_top_gainers_and_losers()

    try: evaluate(None)
    except Exception: pass
    active = Alert.query.filter_by(is_active=True).count()
    return jsonify({
        "status": "success",
        "market_open": any(item.get("is_live") for item in watchlist_data),
        "market_status": "NSE/BSE Live Data" if any(item.get("is_live") for item in watchlist_data) else "Live provider unavailable - showing symbol-specific fallback",
        "stats": {
            "my_watchlists": 1,
            "stocks_tracked": len(watchlist_data),
            "active_alerts": active,
            "alerts_today": 0
        },
        "default_watchlist": watchlist_data,
        "top_gainers": movers.get('top_gainers', []),
        "top_losers": movers.get('top_losers', [])
    })



