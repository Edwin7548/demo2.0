from collections import defaultdict

from flask import Blueprint, jsonify

from models import Position, Trade
from services.market_data import get_quote
from services.search import STOCKS_DB

portfolio_bp = Blueprint('portfolio', __name__, url_prefix='/portfolio')

# The quote service intentionally focuses on prices and may not include sector
# metadata. Use the application's existing stock universe as the shared,
# deterministic classification source for portfolio grouping.
STOCK_METADATA = {
    str(stock['symbol']).upper().replace('.NS', '').replace('.BO', ''): stock
    for stock in STOCKS_DB
}


def _allocation_rows(values, total):
    return [
        {'name': name, 'value': round(value, 2), 'percentage': round((value / total * 100), 2) if total else 0.0}
        for name, value in sorted(values.items(), key=lambda item: item[1], reverse=True)
    ]


@portfolio_bp.route('/')
def list_portfolios():
    """Return the live portfolio dashboard from the user's trading account."""
    from routes.trading import _current_user, _portfolio_for_user

    portfolio = _portfolio_for_user(_current_user())
    if not portfolio:
        return jsonify({'status': 'error', 'message': 'No portfolio is available.'}), 401

    total_value = 0.0
    total_cost = 0.0
    today_pnl = 0.0
    processed_positions = []
    sector_values = defaultdict(float)
    industry_values = defaultdict(float)
    positions = Position.query.filter_by(portfolio_id=portfolio.id).filter(Position.quantity > 0).all()

    for position in positions:
        quote = get_quote(position.symbol)
        metadata = STOCK_METADATA.get(str(position.symbol).upper().replace('.NS', '').replace('.BO', ''), {})
        price = float(quote.get('price') or metadata.get('price') or 0)
        quantity = float(position.quantity or 0)
        cost = quantity * float(position.average_price or 0)
        value = quantity * price
        pnl = value - cost
        total_value += value
        total_cost += cost
        today_pnl += quantity * float(quote.get('change') or 0)
        sector = quote.get('sector') or metadata.get('sector') or 'Other'
        industry = quote.get('industry') or metadata.get('industry') or sector
        company_name = quote.get('name') or metadata.get('name') or position.symbol
        sector_values[sector] += value
        industry_values[industry] += value
        processed_positions.append({
            'id': position.id, 'symbol': position.symbol, 'name': company_name,
            'quantity': quantity, 'average_price': float(position.average_price or 0),
            'current_price': price, 'market_value': round(value, 2), 'pnl': round(pnl, 2),
            'pnl_pct': round((pnl / cost * 100), 2) if cost else 0.0,
            'change': float(quote.get('change') or 0), 'change_pct': float(quote.get('change_pct') or 0),
            'sector': sector, 'industry': industry, 'is_gain': pnl >= 0,
        })

    overall_pnl = total_value - total_cost
    available_cash = round(float(portfolio.cash_balance or 0), 2)
    net_balance = round(available_cash + total_value, 2)
    orders = Trade.query.filter_by(portfolio_id=portfolio.id).order_by(Trade.timestamp.desc()).limit(50).all()
    order_rows = [{
        'id': order.id, 'symbol': order.symbol, 'trade_type': order.trade_type,
        'quantity': float(order.quantity), 'price': float(order.price),
        'value': round(float(order.quantity) * float(order.price), 2),
        'timestamp': order.timestamp.isoformat() if order.timestamp else None,
        'client_order_id': None, 'company_name': (STOCK_METADATA.get(str(order.symbol).upper(), {}) or {}).get('name'),
        'executed_quantity': float(order.quantity), 'remaining_quantity': 0.0,
        'executed_price': float(order.price), 'order_type': 'MARKET', 'status': 'EXECUTED',
        'timeline': [{'status': 'EXECUTED', 'timestamp': order.timestamp.isoformat() if order.timestamp else None}],
        'fees': None, 'commission': None, 'settlement': None,
    } for order in orders]

    return jsonify({
        'status': 'success', 'portfolio_id': portfolio.id,
        'cash_summary': {
            'available_cash': available_cash, 'net_balance': net_balance,
            'outstanding_buy_amount': 0.0, 'other_blocked_amount': 0.0,
        },
        'balance': available_cash, 'total_value': round(total_value, 2),
        'today_pnl': round(today_pnl, 2), 'total_cost': round(total_cost, 2),
        'total_pnl': round(overall_pnl, 2), 'positions': processed_positions,
        'holdings_count': len(processed_positions), 'orders': order_rows,
        'analytics': {
            'sectors': _allocation_rows(sector_values, total_value),
            'industries': _allocation_rows(industry_values, total_value),
        },
    })
