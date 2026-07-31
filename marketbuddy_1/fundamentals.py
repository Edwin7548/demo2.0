"""
Fundamental analysis calculation utilities (P/E ratio, EPS, Debt-to-Equity, ROE, Free Cash Flow, etc.)
"""

def calculate_pe_ratio(stock_price, eps):
    """Price-to-Earnings Ratio"""
    if not eps or eps <= 0:
        return None
    return round(stock_price / eps, 2)

def calculate_pb_ratio(stock_price, book_value_per_share):
    """Price-to-Book Ratio"""
    if not book_value_per_share or book_value_per_share <= 0:
        return None
    return round(stock_price / book_value_per_share, 2)

def calculate_debt_to_equity(total_liabilities, total_shareholder_equity):
    """Debt-to-Equity Ratio"""
    if not total_shareholder_equity or total_shareholder_equity == 0:
        return None
    return round(total_liabilities / total_shareholder_equity, 2)

def calculate_roe(net_income, shareholder_equity):
    """Return on Equity (%)"""
    if not shareholder_equity or shareholder_equity == 0:
        return None
    return round((net_income / shareholder_equity) * 100, 2)

def calculate_free_cash_flow(operating_cash_flow, capital_expenditures):
    """Free Cash Flow calculation"""
    if operating_cash_flow is None or capital_expenditures is None:
        return None
    return operating_cash_flow - capital_expenditures

def get_fundamental_summary(market_data):
    """Generate a fundamental health summary dict based on metrics"""
    price = market_data.get('price', 0)
    eps = market_data.get('eps', 0)
    bvps = market_data.get('book_value_per_share', 0)
    
    return {
        'pe_ratio': calculate_pe_ratio(price, eps),
        'pb_ratio': calculate_pb_ratio(price, bvps),
        'market_cap': market_data.get('market_cap'),
        'dividend_yield': market_data.get('dividend_yield', 0.0),
        '52_week_high': market_data.get('52_week_high'),
        '52_week_low': market_data.get('52_week_low')
    }
