"""
Filtering Service - Stock screener and custom filtering engine
"""
from .market_data import get_quote
from .search import STOCKS_DB

def filter_stocks(min_price=None, max_price=None, sector=None):
    """Filter stock universe by price range and sector"""
    results = []
    for stock in STOCKS_DB:
        quote = get_quote(stock['symbol'])
        price = quote['price']
        
        if min_price is not None and price < min_price:
            continue
        if max_price is not None and price > max_price:
            continue
        if sector and stock['sector'].lower() != sector.lower():
            continue
            
        results.append({
            'symbol': stock['symbol'],
            'name': stock['name'],
            'sector': stock['sector'],
            'price': price
        })
    return results
