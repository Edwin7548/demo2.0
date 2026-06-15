import pandas as pd
import numpy as np
from datetime import datetime, timedelta
import os

os.makedirs('data', exist_ok=True)

companies = ['TCS', 'AXISBANK', 'ASIANPAINT', 'MARUTI']
start_date = datetime.now() - timedelta(days=365)
dates = [start_date + timedelta(days=i) for i in range(365)]

for company in companies:
    # Set seed for reproducible looking data based on company string hash
    np.random.seed(hash(company) % (2**32 - 1))
    
    base_price = np.random.randint(500, 3000)
    prices = [base_price]
    for _ in range(364):
        prices.append(prices[-1] * (1 + np.random.normal(0, 0.02)))
    
    df = pd.DataFrame({
        'Date': dates,
        'Price': np.round(prices, 2),
        'Volume': np.random.randint(10000, 1000000, size=365)
    })
    df['SMA'] = np.round(df['Price'].rolling(window=14).mean().bfill(), 2)
    
    # Simple RSI calculation
    delta = df['Price'].diff()
    gain = (delta.where(delta > 0, 0)).rolling(window=14).mean()
    loss = (-delta.where(delta < 0, 0)).rolling(window=14).mean()
    rs = gain / loss
    df['RSI'] = np.round((100 - (100 / (1 + rs))).bfill(), 2)
    
    df['PE Ratio'] = np.round(np.random.uniform(15, 35, size=365), 2)
    
    df.to_excel(f'data/{company}.xlsx', index=False)
    print(f"Generated data for {company}.xlsx")


# â”€â”€â”€ Watchlist APIs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
@app.route('/api/watchlists', methods=['GET'])
@login_required
def get_all_watchlists():
    conn = get_db_connection()
    watchlists = conn.execute('SELECT * FROM watchlists').fetchall()
    
    result = []
    for w in watchlists:
        w_dict = {'id': w['id'], 'name': w['name'], 'stocks': []}
        stocks = conn.execute('SELECT id, category, company_name FROM watchlist_stocks WHERE watchlist_id = ?', (w['id'],)).fetchall()
        for s in stocks:
            w_dict['stocks'].append({
                'id': s['id'],
                'category': s['category'],
                'company': s['company_name']
            })
        result.append(w_dict)
    conn.close()
    return jsonify(result)

@app.route('/api/watchlists', methods=['POST'])
@login_required
def create_watchlist():
    data = request.json
    name = data.get('name', '').strip()
    if not name:
        return jsonify({'error': 'Name is required'}), 400
        
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute('INSERT INTO watchlists (name) VALUES (?)', (name,))
    conn.commit()
    new_id = cur.lastrowid
    conn.close()
    return jsonify({'id': new_id, 'name': name}), 201

@app.route('/api/watchlists/<int:watchlist_id>', methods=['DELETE'])
@login_required
def delete_watchlist(watchlist_id):
    conn = get_db_connection()
    conn.execute('DELETE FROM watchlist_stocks WHERE watchlist_id = ?', (watchlist_id,))
    conn.execute('DELETE FROM watchlists WHERE id = ?', (watchlist_id,))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/watchlist/<int:watchlist_id>/add-stock', methods=['POST'])
@login_required
def add_stock_to_watchlist(watchlist_id):
    data = request.json
    category = data.get('category')
    company = data.get('company')
    
    if not category or not company:
        return jsonify({'error': 'Category and company required'}), 400
        
    conn = get_db_connection()
    # Check for duplicates in same category
    cur = conn.cursor()
    cur.execute('SELECT id FROM watchlist_stocks WHERE watchlist_id = ? AND category = ? AND company_name = ?', 
               (watchlist_id, category, company))
    if cur.fetchone():
        conn.close()
        return jsonify({'error': 'Stock already exists in this category'}), 400
        
    cur.execute('INSERT INTO watchlist_stocks (watchlist_id, category, company_name) VALUES (?, ?, ?)',
               (watchlist_id, category, company))
    conn.commit()
    conn.close()
    return jsonify({'success': True, 'company': company, 'category': category})

@app.route('/api/watchlist/<int:watchlist_id>/remove-stock/<int:stock_id>', methods=['DELETE'])
@login_required
def remove_stock_from_watchlist(watchlist_id, stock_id):
    conn = get_db_connection()
    conn.execute('DELETE FROM watchlist_stocks WHERE id = ? AND watchlist_id = ?', (stock_id, watchlist_id))
    conn.commit()
    conn.close()
    return jsonify({'success': True})

@app.route('/api/stock/<company_name>', methods=['GET'])
@login_required
def get_latest_stock_data(company_name):
    matched_company = next((c for c in AVAILABLE_COMPANIES if c.lower() == company_name.lower()), None)
    if not matched_company:
        return jsonify({'error': 'Company not found'}), 404
        
    file_path = os.path.join(DATA_DIR, f"{matched_company}.xlsx")
    if not os.path.exists(file_path):
        return jsonify({'error': 'Data missing'}), 404
        
    try:
        df = load_and_clean_excel(file_path)
        if len(df) == 0:
            return jsonify({'error': 'No data rows'}), 404
            
        latest = df.iloc[-1]
        
        # Determine strict numeric OHLC logic safely
        open_val = float(latest.get('OPEN', 0)) if pd.notna(latest.get('OPEN')) else 0.0
        close_val = float(latest.get('CLOSE', 0)) if pd.notna(latest.get('CLOSE')) else 0.0
        high_val = float(latest.get('HIGH', 0)) if pd.notna(latest.get('HIGH')) else 0.0
        low_val = float(latest.get('LOW', 0)) if pd.notna(latest.get('LOW')) else 0.0
        
        signal = "Bullish" if close_val >= open_val else "Bearish"
        
        date_str = latest.name.strftime('%Y-%m-%d') if hasattr(latest, 'name') and latest.name else 'Unknown'
        
        return jsonify({
            'company': matched_company,
            'date': date_str,
            'open': round(open_val, 2),
            'high': round(high_val, 2),
            'low': round(low_val, 2),
            'close': round(close_val, 2),
            'signal': signal
        })
    except Exception as e:
        import traceback; traceback.print_exc()
        return jsonify({'error': str(e)}), 500

# â”€â”€â”€ Hardcoded Fundamental Data â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
FUNDAMENTALS = {
    'TCS': {
        'PE':             22.50,
        'MAR_CAP':        1_385_000,   # Rs. Cr
        'DIV_YLD':        1.80,        # %
        'NP_QTR':         12_380,      # Rs. Cr
        'QTR_PROFIT_VAR':  4.50,       # %
        'SALES_QTR':      61_237,      # Rs. Cr
        'QTR_SALES_VAR':   5.40,       # %
        'ROCE':           55.60,       # %
    },
    'AXISBANK': {
        'PE':             12.80,
        'MAR_CAP':        340_000,
        'DIV_YLD':        0.10,
        'NP_QTR':         7_130,
        'QTR_PROFIT_VAR': 18.20,
        'SALES_QTR':      31_650,
        'QTR_SALES_VAR':  14.30,
        'ROCE':           8.50,
    },
    'MARUTI': {
        'PE':             25.10,
        'MAR_CAP':        380_000,
        'DIV_YLD':        1.10,
        'NP_QTR':         3_911,
        'QTR_PROFIT_VAR': 17.60,
        'SALES_QTR':      37_757,
        'QTR_SALES_VAR':  14.90,
        'ROCE':           22.30,
    },
    'HDFC BANK': {
        'PE':             15.80,
        'MAR_CAP':        1_150_000,
        'DIV_YLD':        1.30,
        'NP_QTR':         16_370,
        'QTR_PROFIT_VAR': 33.50,
        'SALES_QTR':      71_500,
        'QTR_SALES_VAR':  26.40,
        'ROCE':           9.80,
    },
    'INFY': {
        'PE':             23.40,
        'MAR_CAP':        680_000,
        'DIV_YLD':        2.20,
        'NP_QTR':         6_100,
        'QTR_PROFIT_VAR': -7.50,
        'SALES_QTR':      38_000,
        'QTR_SALES_VAR':  1.30,
        'ROCE':           31.20,
    },
    'HYUNDAI': {
        'PE':             26.50,
        'MAR_CAP':        145_000,
        'DIV_YLD':        1.50,
        'NP_QTR':         1_485,
        'QTR_PROFIT_VAR': -16.00,
        'SALES_QTR':      17_260,
        'QTR_SALES_VAR':  -7.50,
        'ROCE':           42.00,
    },
}

@app.route('/api/fundamentals')
@login_required
def get_fundamentals():
    # Build dictionary for dynamic technical indicators
    tech_map = {}
    for company in AVAILABLE_COMPANIES:
        file_path = os.path.join(DATA_DIR, f"{company}.xlsx")
        tech_map[company] = {
            'CMP': None, 'Volume': None, 'RSI': None, 'SMA20': None, 'SMA50': None
        }
        if os.path.exists(file_path):
            try:
                df = load_and_clean_excel(file_path)
                if 'CLOSE' in df.columns:
                    df['CLOSE'] = pd.to_numeric(df['CLOSE'], errors='coerce')
                    df['VOLUME'] = pd.to_numeric(df.get('VOLUME', 0), errors='coerce')
                    df_clean = df.dropna(subset=['CLOSE'])
                    
                    if len(df_clean) > 0:
                        close_series = df_clean['CLOSE']
                        
                        tech_map[company]['CMP'] = round(float(close_series.iloc[-1]), 2)
                        if 'VOLUME' in df.columns and not pd.isna(df_clean['VOLUME'].iloc[-1]):
                            tech_map[company]['Volume'] = int(df_clean['VOLUME'].iloc[-1])
                            
                        # Calculate indicators
                        if len(close_series) >= 14:
                            rsi = calculate_rsi(close_series, periods=14)
                            if not pd.isna(rsi.iloc[-1]):
                                tech_map[company]['RSI'] = round(float(rsi.iloc[-1]), 2)
                                
                        if len(close_series) >= 20:
                            sma20 = close_series.rolling(window=20).mean()
                            if not pd.isna(sma20.iloc[-1]):
                                tech_map[company]['SMA20'] = round(float(sma20.iloc[-1]), 2)
                                
                        if len(close_series) >= 50:
                            sma50 = close_series.rolling(window=50).mean()
                            if not pd.isna(sma50.iloc[-1]):
                                tech_map[company]['SMA50'] = round(float(sma50.iloc[-1]), 2)
                                
            except Exception as e:
                import traceback; traceback.print_exc()
                print(f"[fundamentals] Error for {company}: {e}")

    result = []
    for company in AVAILABLE_COMPANIES:
        fund = FUNDAMENTALS.get(company, {})
        tech = tech_map.get(company, {})
        result.append({
            'Company':        company,
            'CMP':            tech.get('CMP'),
            'Volume':         tech.get('Volume'),
            'RSI':            tech.get('RSI'),
            'SMA20':          tech.get('SMA20'),
            'SMA50':          tech.get('SMA50'),
            'PE':             fund.get('PE'),
            'MAR_CAP':        fund.get('MAR_CAP'),
            'DIV_YLD':        fund.get('DIV_YLD'),
            'NP_QTR':         fund.get('NP_QTR'),
            'QTR_PROFIT_VAR': fund.get('QTR_PROFIT_VAR'),
            'SALES_QTR':      fund.get('SALES_QTR'),
            'QTR_SALES_VAR':  fund.get('QTR_SALES_VAR'),
            'ROCE':           fund.get('ROCE'),
        })
    return jsonify(result)

@app.route('/company/<name>')
@login_required
def company(name):
    matched_company = next((c for c in AVAILABLE_COMPANIES if c.lower() == name.lower()), None)
    if not matched_company:
        return "Company not found", 404
        
    COMPANY_DETAILS = {
        'TCS': "Tata Consultancy Services (TCS) is an Indian multinational information technology services and consulting company headquartered in Mumbai, Maharashtra.",
        'AXISBANK': "Axis Bank is an Indian banking and financial services company headquartered in Mumbai, Maharashtra. It offers financial services to large and mid-size companies, SMEs and retail businesses.",
        'MARUTI': "Maruti Suzuki India Limited is an Indian automobile manufacturer, based in New Delhi. It is a subsidiary of the Japanese automotive manufacturer Suzuki Motor Corporation.",
        'HDFC BANK': "HDFC Bank Limited is an Indian banking and financial services company headquartered in Mumbai. It is India's largest private sector bank by assets and market capitalization.",
        'INFY': "Infosys Limited is an Indian multinational information technology company that provides business consulting, information technology and outsourcing services, headquartered in Bangalore.",
        'HYUNDAI': "Hyundai Motor India Limited is a wholly owned subsidiary of the Hyundai Motor Company, South Korea. It is the second-largest automobile manufacturer in India."
    }
    company_details = COMPANY_DETAILS.get(matched_company, "Company description unavailable.")
        
    return render_template('company.html', company_name=matched_company, company_details=company_details)

@app.route('/api/search')
@login_required
def search():
    query = request.args.get('q', '').lower()
    results = [c for c in AVAILABLE_COMPANIES if query in c.lower()]
    return jsonify(results)

@app.route('/api/data/<name>')
@login_required
def get_data(name):
    matched_company = next((c for c in AVAILABLE_COMPANIES if c.lower() == name.lower()), None)
    if not matched_company:
        return jsonify({"error": "Company not found"}), 404
    
    modifier = request.args.get('modifier', 'daily').lower()
    
    file_path = os.path.join(DATA_DIR, f"{matched_company}.xlsx")
    if not os.path.exists(file_path):
        return jsonify({"error": "Data file not found"}), 404
        
    try:
        df = load_and_clean_excel(file_path)
        
        # Resample based on modifier
        resample_rule = 'D'
        if modifier == 'weekly':
            resample_rule = 'W'
        elif modifier == 'monthly':
            resample_rule = 'ME'
        elif modifier == 'yearly':
            resample_rule = 'YE'
            
        if resample_rule != 'D':
            agg_dict = {
                'OPEN': 'first',
                'HIGH': 'max',
                'LOW': 'min',
                'CLOSE': 'last',
                'VOLUME': 'sum'
            }
            # Only aggregate columns that exist
            agg_dict = {k: v for k, v in agg_dict.items() if k in df.columns}
            df = df.resample(resample_rule).agg(agg_dict)
            df = df.dropna(subset=['CLOSE'])
            
        # Calculate indicators AFTER resampling
        if 'CLOSE' in df.columns:
            df['SMA'] = df['CLOSE'].rolling(window=14).mean()
            df['RSI'] = calculate_rsi(df['CLOSE'], periods=14)
            df['Price'] = df['CLOSE'] # Alias for frontend
            
        # Rename columns to Title Case for frontend consistency
        df = df.rename(columns={
            'OPEN': 'Open',
            'HIGH': 'High',
            'LOW': 'Low',
            'CLOSE': 'Close',
            'VOLUME': 'Volume'
        })
        
        df = df.reset_index()
        df['Date'] = df['Date'].dt.strftime('%Y-%m-%d')
        
        # Handle NaNs for JSON
        df = df.replace({np.nan: None})
        
        data = df.to_dict(orient='records')
        return jsonify(data)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    app.run(debug=True, port=5000)

