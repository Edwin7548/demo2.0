"""
Portfolio Calculations Service - Portfolio math, asset allocations, profit & loss
"""
from .market_data import get_quote

def calculate_portfolio_metrics(positions):
    """Calculate total value, cost basis, unrealized PnL, and allocation percentages"""
    total_value = 0.0
    total_cost = 0.0
    processed_positions = []

    for pos in positions:
        quote = get_quote(pos.get('symbol', ''))
        current_price = quote['price']
        qty = pos.get('quantity', 0.0)
        avg_price = pos.get('average_price', 0.0)
        
        val = qty * current_price
        cost = qty * avg_price
        pnl = val - cost
        pnl_pct = ((pnl / cost) * 100) if cost > 0 else 0.0
        
        total_value += val
        total_cost += cost
        
        processed_positions.append({
            'symbol': pos.get('symbol'),
            'quantity': qty,
            'average_price': avg_price,
            'current_price': current_price,
            'market_value': round(val, 2),
            'pnl': round(pnl, 2),
            'pnl_pct': round(pnl_pct, 2)
        })

    for p in processed_positions:
        p['allocation_pct'] = round((p['market_value'] / total_value * 100), 2) if total_value > 0 else 0.0

    total_pnl = total_value - total_cost
    total_pnl_pct = ((total_pnl / total_cost) * 100) if total_cost > 0 else 0.0

    return {
        'total_value': round(total_value, 2),
        'total_cost': round(total_cost, 2),
        'total_pnl': round(total_pnl, 2),
        'total_pnl_pct': round(total_pnl_pct, 2),
        'positions': processed_positions
    }
