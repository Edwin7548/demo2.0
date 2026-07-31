from flask import Blueprint, jsonify, request, session
from models import db, Trade, Position, Portfolio, User
from services.market_data import get_quote

trading_bp = Blueprint('trading', __name__, url_prefix='/api/trading')
DEFAULT_HOLDINGS = [{'symbol': 'RELIANCE', 'quantity': 50, 'average_price': 2800.0}, {'symbol': 'HDFCBANK', 'quantity': 100, 'average_price': 1850.0}]
DEFAULT_CASH_BALANCE = 1000000.0

def _current_user():
    user_id = session.get('user_id')
    return (User.query.get(user_id) if user_id else None) or User.query.order_by(User.id.asc()).first()

def _portfolio_for_user(user):
    if not user: return None
    portfolio = Portfolio.query.filter_by(user_id=user.id).order_by(Portfolio.id.asc()).first()
    if portfolio:
        if portfolio.cash_balance is None:
            portfolio.cash_balance = DEFAULT_CASH_BALANCE; db.session.commit()
        return portfolio
    portfolio = Portfolio(name='Main Portfolio', user_id=user.id, cash_balance=DEFAULT_CASH_BALANCE)
    db.session.add(portfolio); db.session.flush()
    for holding in DEFAULT_HOLDINGS:
        db.session.add(Position(portfolio_id=portfolio.id, symbol=holding['symbol'], quantity=holding['quantity'], average_price=holding['average_price']))
    db.session.commit(); return portfolio

def _price(symbol, requested=None):
    try: requested = float(requested)
    except (TypeError, ValueError): requested = 0
    return requested if requested > 0 else float(get_quote(symbol).get('price') or 0)

def _context_payload(portfolio, symbol):
    clean = str(symbol or '').strip().upper().split('.')[0]
    position = Position.query.filter_by(portfolio_id=portfolio.id, symbol=clean).first()
    return {'status':'success','portfolio_id':portfolio.id,'balance':round(float(portfolio.cash_balance or 0),2),'symbol':clean,'price':_price(clean),'holding_quantity':round(float(position.quantity),8) if position else 0}

@trading_bp.route('/context', methods=['GET'])
def trading_context():
    portfolio = _portfolio_for_user(_current_user())
    if not portfolio: return jsonify({'status':'error','message':'No trading account is available.'}), 401
    return jsonify(_context_payload(portfolio, request.args.get('symbol','')))

@trading_bp.route('/history', methods=['GET'])
def trade_history():
    portfolio = _portfolio_for_user(_current_user())
    if not portfolio: return jsonify({'status':'error','message':'No trading account is available.'}), 401
    orders = Trade.query.filter_by(portfolio_id=portfolio.id).order_by(Trade.timestamp.desc()).all()
    return jsonify({'status':'success','orders':[{'id':o.id,'symbol':o.symbol,'trade_type':o.trade_type,'quantity':o.quantity,'price':o.price,'timestamp':o.timestamp.isoformat() if o.timestamp else None} for o in orders]})

@trading_bp.route('/execute', methods=['POST'])
def execute_trade():
    data = request.get_json(silent=True) or {}; user = _current_user(); portfolio = _portfolio_for_user(user)
    if not portfolio: return jsonify({'status':'error','message':'No trading account is available.'}), 401
    symbol = str(data.get('symbol') or '').strip().upper().split('.')[0]; side = str(data.get('trade_type') or '').strip().upper()
    try: quantity = float(data.get('quantity')); price = _price(symbol, data.get('price'))
    except (TypeError, ValueError): quantity, price = 0, 0
    if not symbol or side not in ('BUY','SELL') or quantity <= 0 or price <= 0: return jsonify({'status':'error','message':'Enter a valid side, stock, quantity, and price.'}), 400
    position = Position.query.filter_by(portfolio_id=portfolio.id, symbol=symbol).first(); total = round(quantity * price, 2)
    if side == 'BUY' and total > float(portfolio.cash_balance or 0): return jsonify({'status':'error','message':f'Insufficient balance. You need \u20b9{total:,.2f}.'}), 400
    if side == 'SELL' and (not position or float(position.quantity) < quantity): return jsonify({'status':'error','message':f'Insufficient holdings. Available quantity: {float(position.quantity) if position else 0:g}.'}), 400
    order = Trade(portfolio_id=portfolio.id, symbol=symbol, trade_type=side, quantity=quantity, price=price); db.session.add(order)
    if side == 'BUY':
        portfolio.cash_balance = float(portfolio.cash_balance or 0) - total
        if position:
            new_quantity = position.quantity + quantity; position.average_price = ((position.quantity * position.average_price) + total) / new_quantity; position.quantity = new_quantity
        else:
            position = Position(portfolio_id=portfolio.id, symbol=symbol, quantity=quantity, average_price=price); db.session.add(position)
    else:
        portfolio.cash_balance = float(portfolio.cash_balance or 0) + total; position.quantity -= quantity
        if position.quantity <= 0: db.session.delete(position)
    db.session.commit()
    if user:
        try:
            from routes.profile import _record_activity, _settings
            _record_activity(_settings(user), 'trade', f'{side} order placed', f'{quantity:g} {symbol} at ?{price:,.2f}'); db.session.commit()
        except Exception: db.session.rollback()
    remaining = 0 if side == 'SELL' and position.quantity <= 0 else float(position.quantity)
    return jsonify({'status':'success','message':f'{side} order executed for {quantity:g} shares of {symbol}.','order_id':order.id,'balance':round(float(portfolio.cash_balance),2),'holding_quantity':round(remaining,8)})
