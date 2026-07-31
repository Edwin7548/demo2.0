from flask import Blueprint, jsonify
from services.search import STOCKS_DB

filter_engine_bp = Blueprint('filter_engine', __name__, url_prefix='/api/filter-engine')


def _market_cap(value):
    try:
        return float(str(value).replace(',', '').strip())
    except (TypeError, ValueError):
        return None


def _market_cap_category(value):
    if value is None:
        return None
    if value >= 100000:
        return 'Large Cap'
    if value >= 20000:
        return 'Mid Cap'
    return 'Small Cap'


@filter_engine_bp.route('', methods=['GET'])
def list_filter_engine_stocks():
    rows = []
    for stock in STOCKS_DB:
        symbol = str(stock.get('symbol') or '').upper()
        market_cap = _market_cap(stock.get('market_cap'))
        pe = stock.get('pe')
        try:
            eps = round(float(stock.get('price') or 0) / float(pe), 2) if pe and float(pe) > 0 else None
        except (TypeError, ValueError):
            eps = None
        rows.append({
            'name': stock.get('name'), 'symbol': symbol.split('.')[0], 'exchange': 'BSE' if symbol.endswith('.BO') else 'NSE',
            'price': stock.get('price'), 'price_change_pct': None, 'market_cap': market_cap,
            'market_cap_display': stock.get('market_cap'), 'market_cap_category': _market_cap_category(market_cap),
            'sector': stock.get('sector'), 'industry': None, 'pe': pe, 'pb': None, 'eps': eps,
            'roe': None, 'roce': stock.get('roce'), 'dividend_yield': stock.get('div_yield'),
            'profit_growth': stock.get('qtr_profit_var'), 'sales_growth': stock.get('qtr_sales_var'),
            'volume': None, 'average_volume': None, 'week52_high': None, 'week52_low': None,
            'debt_to_equity': None, 'book_value': None, 'current_ratio': None, 'face_value': None,
        })
    return jsonify({'status': 'success', 'stocks': rows, 'supported_metrics': ['pe', 'eps', 'market_cap', 'dividend_yield', 'roce', 'profit_growth', 'sales_growth', 'price', 'sector', 'exchange', 'market_cap_category']})