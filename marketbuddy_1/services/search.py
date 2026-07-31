"""
Stock Search Service - Search stock universe and autocomplete recommendations
"""

STOCKS_DB = [
    {'symbol': 'RELIANCE.NS', 'name': 'Reliance Industries', 'sector': 'Energy & Oil', 'price': 2941.83, 'pe': 26.4, 'market_cap': '19,89,450', 'div_yield': 0.9, 'np_qtr': '20,108.00', 'qtr_profit_var': 28, 'sales_qtr': '41,608.00', 'qtr_sales_var': -7, 'roce': 13},
    {'symbol': 'TCS.NS', 'name': 'Tata Consultancy Services', 'sector': 'IT & Technology', 'price': 3543.13, 'pe': 29.8, 'market_cap': '12,82,340', 'div_yield': 1.4, 'np_qtr': '12,434.00', 'qtr_profit_var': 9, 'sales_qtr': '60,583.00', 'qtr_sales_var': 5, 'roce': 48},
    {'symbol': 'INFY.NS', 'name': 'Infosys', 'sector': 'IT & Technology', 'price': 1579.64, 'pe': 24.2, 'market_cap': '6,55,120', 'div_yield': 2.3, 'np_qtr': '6,106.00', 'qtr_profit_var': 7, 'sales_qtr': '37,923.00', 'qtr_sales_var': 4, 'roce': 38},
    {'symbol': 'HDFCBANK.NS', 'name': 'HDFC Bank', 'sector': 'Banking & Finance', 'price': 1916.61, 'pe': 19.5, 'market_cap': '14,58,900', 'div_yield': 1.1, 'np_qtr': '16,657.00', 'qtr_profit_var': 37, 'sales_qtr': '38,157.00', 'qtr_sales_var': 22, 'roce': 12},
    {'symbol': 'ICICIBANK.NS', 'name': 'ICICI Bank', 'sector': 'Banking & Finance', 'price': 1390.70, 'pe': 18.2, 'market_cap': '9,77,450', 'div_yield': 0.8, 'np_qtr': '10,707.00', 'qtr_profit_var': 14, 'sales_qtr': '37,109.00', 'qtr_sales_var': 19, 'roce': 14},
    {'symbol': 'KOTAKBANK.NS', 'name': 'Kotak Mahindra Bank', 'sector': 'Banking & Finance', 'price': 1657.70, 'pe': 24.76, 'market_cap': '9,25,765', 'div_yield': 2.1, 'np_qtr': '7,236.00', 'qtr_profit_var': -4, 'sales_qtr': '8,736.00', 'qtr_sales_var': 1, 'roce': 41},
    {'symbol': 'BHARTIARTL.NS', 'name': 'Bharti Airtel', 'sector': 'Telecom', 'price': 1412.35, 'pe': 45.2, 'market_cap': '8,12,300', 'div_yield': 0.6, 'np_qtr': '4,160.00', 'qtr_profit_var': 158, 'sales_qtr': '38,506.00', 'qtr_sales_var': 3, 'roce': 15},
    {'symbol': 'ITC.NS', 'name': 'ITC', 'sector': 'FMCG', 'price': 430.91, 'pe': 26.1, 'market_cap': '5,37,800', 'div_yield': 3.1, 'np_qtr': '5,088.00', 'qtr_profit_var': -1, 'sales_qtr': '18,219.00', 'qtr_sales_var': 7, 'roce': 39},
    {'symbol': 'AXISBANK.NS', 'name': 'Axis Bank', 'sector': 'Banking & Finance', 'price': 1191.36, 'pe': 13.8, 'market_cap': '3,67,400', 'div_yield': 0.1, 'np_qtr': '6,035.00', 'qtr_profit_var': 4, 'sales_qtr': '28,946.00', 'qtr_sales_var': 12, 'roce': 11},
    {'symbol': 'LT.NS', 'name': 'Larsen and Toubro', 'sector': 'Infrastructure', 'price': 3648.82, 'pe': 34.5, 'market_cap': '5,01,200', 'div_yield': 0.9, 'np_qtr': '4,396.00', 'qtr_profit_var': 12, 'sales_qtr': '67,078.00', 'qtr_sales_var': 15, 'roce': 16},
    {'symbol': 'SBI.NS', 'name': 'State Bank of India', 'sector': 'Banking & Finance', 'price': 840.50, 'pe': 10.4, 'market_cap': '7,50,100', 'div_yield': 1.6, 'np_qtr': '17,035.00', 'qtr_profit_var': 24, 'sales_qtr': '1,11,043.00', 'qtr_sales_var': 14, 'roce': 10},
    {'symbol': 'HINDUNILVR.BO', 'name': 'Hindustan Unilever', 'sector': 'FMCG', 'price': 2303.41, 'pe': 52.8, 'market_cap': '5,41,200', 'div_yield': 1.8, 'np_qtr': '2,561.00', 'qtr_profit_var': -3, 'sales_qtr': '15,333.00', 'qtr_sales_var': 1, 'roce': 34},
    {'symbol': 'MARUTI.NS', 'name': 'Maruti Suzuki', 'sector': 'Automobile', 'price': 12378.91, 'pe': 28.6, 'market_cap': '3,89,100', 'div_yield': 1.0, 'np_qtr': '3,878.00', 'qtr_profit_var': 47, 'sales_qtr': '38,235.00', 'qtr_sales_var': 19, 'roce': 22},
    {'symbol': 'WIPRO.NS', 'name': 'Wipro', 'sector': 'IT & Technology', 'price': 512.40, 'pe': 22.1, 'market_cap': '2,67,800', 'div_yield': 0.2, 'np_qtr': '2,835.00', 'qtr_profit_var': 5, 'sales_qtr': '21,964.00', 'qtr_sales_var': -4, 'roce': 17},
    {'symbol': 'TATAMOTORS.NS', 'name': 'Tata Motors', 'sector': 'Automobile', 'price': 980.20, 'pe': 11.2, 'market_cap': '3,58,900', 'div_yield': 0.6, 'np_qtr': '5,566.00', 'qtr_profit_var': 74, 'sales_qtr': '1,05,016.00', 'qtr_sales_var': 13, 'roce': 21},
    {'symbol': 'TITAN.NS', 'name': 'Titan Company', 'sector': 'FMCG', 'price': 3420.15, 'pe': 84.5, 'market_cap': '3,03,600', 'div_yield': 0.3, 'np_qtr': '771.00', 'qtr_profit_var': -1, 'sales_qtr': '12,494.00', 'qtr_sales_var': 22, 'roce': 24},
    {'symbol': 'ULTRACEMCO.NS', 'name': 'UltraTech Cement', 'sector': 'Metals & Mining', 'price': 11240.00, 'pe': 44.1, 'market_cap': '3,24,500', 'div_yield': 0.6, 'np_qtr': '2,258.00', 'qtr_profit_var': 36, 'sales_qtr': '20,419.00', 'qtr_sales_var': 13, 'roce': 15},
    {'symbol': 'NTPC.NS', 'name': 'NTPC', 'sector': 'Power', 'price': 395.60, 'pe': 18.9, 'market_cap': '3,83,700', 'div_yield': 2.0, 'np_qtr': '6,490.00', 'qtr_profit_var': 33, 'sales_qtr': '47,622.00', 'qtr_sales_var': 7, 'roce': 10},
    {'symbol': 'POWERGRID.NS', 'name': 'Power Grid Corporation', 'sector': 'Power', 'price': 342.80, 'pe': 20.3, 'market_cap': '3,18,900', 'div_yield': 3.3, 'np_qtr': '4,166.00', 'qtr_profit_var': 4, 'sales_qtr': '11,550.00', 'qtr_sales_var': -2, 'roce': 13},
    {'symbol': 'BAJFINANCE.NS', 'name': 'Bajaj Finance', 'sector': 'Fintech', 'price': 6850.00, 'pe': 29.5, 'market_cap': '4,23,600', 'div_yield': 0.5, 'np_qtr': '3,825.00', 'qtr_profit_var': 21, 'sales_qtr': '14,926.00', 'qtr_sales_var': 31, 'roce': 14},
    {'symbol': 'SUNPHARMA.NS', 'name': 'Sun Pharmaceutical', 'sector': 'Pharma & Healthcare', 'price': 1710.00, 'pe': 38.2, 'market_cap': '4,10,300', 'div_yield': 0.8, 'np_qtr': '2,654.00', 'qtr_profit_var': 34, 'sales_qtr': '11,982.00', 'qtr_sales_var': 10, 'roce': 17},
    {'symbol': 'ASIANPAINT.NS', 'name': 'Asian Paints', 'sector': 'FMCG', 'price': 2915.00, 'pe': 51.4, 'market_cap': '2,79,600', 'div_yield': 1.1, 'np_qtr': '1,170.00', 'qtr_profit_var': -24, 'sales_qtr': '8,943.00', 'qtr_sales_var': 2, 'roce': 31},
    {'symbol': 'HCLTECH.NS', 'name': 'HCL Technologies', 'sector': 'IT & Technology', 'price': 1580.00, 'pe': 26.8, 'market_cap': '4,28,700', 'div_yield': 3.3, 'np_qtr': '4,257.00', 'qtr_profit_var': 7, 'sales_qtr': '28,499.00', 'qtr_sales_var': 7, 'roce': 30},
    {'symbol': 'JSWSTEEL.NS', 'name': 'JSW Steel', 'sector': 'Metals & Mining', 'price': 935.00, 'pe': 27.6, 'market_cap': '2,28,500', 'div_yield': 0.8, 'np_qtr': '1,299.00', 'qtr_profit_var': -64, 'sales_qtr': '46,269.00', 'qtr_sales_var': -1, 'roce': 14},
    {'symbol': 'COALINDIA.NS', 'name': 'Coal India', 'sector': 'Metals & Mining', 'price': 490.00, 'pe': 8.2, 'market_cap': '3,02,100', 'div_yield': 5.2, 'np_qtr': '8,682.00', 'qtr_profit_var': 26, 'sales_qtr': '37,410.00', 'qtr_sales_var': -2, 'roce': 62},
    {'symbol': 'TATASTEEL.NS', 'name': 'Tata Steel', 'sector': 'Metals & Mining', 'price': 165.00, 'pe': 42.0, 'market_cap': '2,06,400', 'div_yield': 2.1, 'np_qtr': '918.00', 'qtr_profit_var': 120, 'sales_qtr': '58,687.00', 'qtr_sales_var': -6, 'roce': 9},
    {'symbol': 'ADANIENT.NS', 'name': 'Adani Enterprises', 'sector': 'Infrastructure', 'price': 3120.00, 'pe': 98.4, 'market_cap': '3,55,700', 'div_yield': 0.1, 'np_qtr': '1,454.00', 'qtr_profit_var': 130, 'sales_qtr': '29,180.00', 'qtr_sales_var': 12, 'roce': 11},
    {'symbol': 'DLF.NS', 'name': 'DLF', 'sector': 'Realty', 'price': 845.00, 'pe': 61.2, 'market_cap': '2,09,100', 'div_yield': 0.6, 'np_qtr': '928.00', 'qtr_profit_var': 8, 'sales_qtr': '2,428.00', 'qtr_sales_var': 13, 'roce': 8}
]

def search_stocks(query):
    """Search stock universe returning ONLY company names for autocomplete display"""
    if not query or not query.strip():
        return []
    q = query.strip().lower()
    
    results = []
    for s in STOCKS_DB:
        # Match by company name or symbol
        if q in s['name'].lower() or q in s['symbol'].lower():
            results.append({
                'company_name': s['name'],  # Displayed exclusively in autocomplete
                'symbol': s['symbol'],
                'sector': s['sector'],
                'price': s['price'],
                'pe': s['pe'],
                'market_cap': s['market_cap'],
                'div_yield': s['div_yield'],
                'np_qtr': s['np_qtr'],
                'qtr_profit_var': s['qtr_profit_var'],
                'sales_qtr': s['sales_qtr'],
                'qtr_sales_var': s['qtr_sales_var'],
                'roce': s['roce']
            })
    return results

