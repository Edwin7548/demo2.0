"""Market data service shared by dashboard, watchlists, portfolio and stock details."""
import hashlib
import os
import tempfile
import time
import requests

import yfinance as yf
import yfinance.cache as yf_cache

# yfinance 1.x stores timezone/cookie metadata in a SQLite cache. In some local
# installations the default user cache is not writable, causing every request
# to fail before it reaches Yahoo and forcing the old identical fallback quote.
_CACHE_DIR = os.path.join(tempfile.gettempdir(), 'marketbuddy-yfinance-cache')
os.makedirs(_CACHE_DIR, exist_ok=True)
try:
    yf_cache.set_cache_location(_CACHE_DIR)
except Exception:
    pass

_CACHE = {}
CACHE_TIMEOUT = 30

DEFAULT_UNIVERSE = [
    'RELIANCE.NS', 'TCS.NS', 'INFY.NS', 'HDFCBANK.NS', 'ICICIBANK.NS',
    'BHARTIARTL.NS', 'ITC.NS', 'AXISBANK.NS', 'KOTAKBANK.NS', 'LT.NS',
    'SBI.NS', 'HINDUNILVR.NS', 'MARUTI.NS', 'WIPRO.NS', 'TATAMOTORS.NS'
]

# Used only when the external provider is genuinely unavailable. Values are
# intentionally symbol-specific so the UI never presents one quote as many.
# They are marked is_live=False by the response and must not be described as live.
_FALLBACK_QUOTES = {
    'RELIANCE': (2941.83, 18.42, 0.63, 18420000),
    'TCS': (3543.13, -21.80, -0.61, 2860000),
    'INFY': (1579.64, 12.35, 0.79, 7420000),
    'HDFCBANK': (1916.61, -7.15, -0.37, 11980000),
    'ICICIBANK': (1390.70, 8.90, 0.64, 9650000),
    'KOTAKBANK': (1657.70, -4.20, -0.25, 3280000),
    'BHARTIARTL': (1412.35, 16.20, 1.16, 8210000),
    'ITC': (430.91, -1.12, -0.26, 12300000),
    'AXISBANK': (1191.36, 6.70, 0.56, 6640000),
    'LT': (3648.82, 24.15, 0.67, 2100000),
    'SBI': (840.50, -5.30, -0.63, 15400000),
    'HINDUNILVR': (2303.41, -12.80, -0.55, 1890000),
    'MARUTI': (12378.91, 75.40, 0.61, 910000),
    'WIPRO': (512.40, 3.10, 0.61, 6800000),
    'TATAMOTORS': (980.20, 9.55, 0.98, 11200000),
}


def _format_symbol(symbol):
    sym = str(symbol or '').strip().upper()
    return sym if sym.endswith(('.NS', '.BO')) else f'{sym}.NS'


def _fallback_quote(clean_sym, formatted_sym):
    key = clean_sym.replace('.NS', '').replace('.BO', '')
    if key in _FALLBACK_QUOTES:
        price, change, change_pct, volume = _FALLBACK_QUOTES[key]
    else:
        digest = int(hashlib.sha256(key.encode()).hexdigest()[:8], 16)
        price = round(100 + (digest % 490000) / 100, 2)
        change = round(((digest // 17) % 2001 - 1000) / 100, 2)
        change_pct = round(change / price * 100, 2)
        volume = 500000 + digest % 15000000
    return {
        'symbol': key, 'nse_symbol': formatted_sym, 'name': key,
        'price': price, 'currency_sym': '₹', 'change': change,
        'change_pct': change_pct, 'volume': int(volume),
        'volume_fmt': f'{int(volume):,}', 'is_gain': change >= 0,
        'is_live': False, 'data_source': 'fallback', 'market_cap': None, 'market_cap_fmt': None, 'pe': None, 'dividend_yield': None
    }


def _provider_quote(symbol):
    key = str(symbol).upper().replace('.NS', '').replace('.BO', '')
    provider = os.environ.get('MARKET_DATA_PROVIDER', 'finnhub').lower()
    finnhub_key = os.environ.get('FINNHUB_API_KEY', '')
    twelve_key = os.environ.get('TWELVE_DATA_API_KEY', '')
    if provider == 'twelvedata' and twelve_key:
        r = requests.get('https://api.twelvedata.com/quote', params={'symbol': f'{key}:NSE', 'apikey': twelve_key}, timeout=8); r.raise_for_status(); d = r.json()
        if d.get('status') == 'error' or not d.get('close'): raise RuntimeError(d.get('message', 'no quote'))
        price, prev, volume = float(d['close']), float(d.get('previous_close') or d['close']), int(float(d.get('volume') or 0)); name = d.get('name') or key
    elif finnhub_key:
        r = requests.get('https://finnhub.io/api/v1/quote', params={'symbol': f'NSE:{key}', 'token': finnhub_key}, timeout=8); r.raise_for_status(); d = r.json()
        price, prev, volume = float(d.get('c') or 0), float(d.get('pc') or 0), 0
        if not price: raise RuntimeError('no quote')
        profile = requests.get('https://finnhub.io/api/v1/stock/profile2', params={'exchange':'NSE','symbol':key,'token':finnhub_key}, timeout=8).json()
        metrics = requests.get('https://finnhub.io/api/v1/stock/metric', params={'symbol':f'NSE:{key}','metric':'all','token':finnhub_key}, timeout=8).json().get('metric', {})
        profile.update({'marketCapitalization': metrics.get('marketCapitalization'), 'peBasicExclExtraTTM': metrics.get('peBasicExclExtraTTM'), 'dividendYieldIndicatedAnnual': metrics.get('dividendYieldIndicatedAnnual')})
        name = profile.get('name') or key
    else: raise RuntimeError('no configured provider key')
    change = round(price - prev, 2); market_cap = locals().get('profile', {}).get('marketCapitalization'); pe = locals().get('profile', {}).get('peBasicExclExtraTTM'); div = locals().get('profile', {}).get('dividendYieldIndicatedAnnual'); market_cap_cr = round(float(market_cap) / 10, 2) if market_cap else None
    return {'symbol': key, 'nse_symbol': f'{key}.NS', 'name': name, 'price': round(price,2), 'currency_sym':'₹', 'change':change, 'change_pct':round(change / prev * 100, 2) if prev else 0.0, 'volume':volume, 'volume_fmt':f'{volume:,}', 'is_gain':change >= 0, 'is_live':True, 'data_source':provider, 'market_cap':market_cap_cr, 'market_cap_fmt':f'Rs {market_cap_cr} Cr.' if market_cap_cr else None, 'pe':pe, 'dividend_yield':div}

def get_quote(symbol):
    """Return a symbol-specific quote from the configured provider."""
    clean_sym = str(symbol or '').strip().upper()
    formatted_sym = _format_symbol(clean_sym)
    cache_key = f'quote_{formatted_sym}'
    cached = _CACHE.get(cache_key)
    if cached and time.time() - cached[1] < CACHE_TIMEOUT:
        return cached[0]

    try:
        try:
            result = _provider_quote(clean_sym); _CACHE[cache_key] = (result, time.time()); return result
        except Exception as provider_exc:
            print(f'[MARKET DATA] configured provider unavailable for {formatted_sym}: {provider_exc}')
        ticker = yf.Ticker(formatted_sym)
        info = ticker.info or {}
        price = info.get('currentPrice') or info.get('regularMarketPrice')
        prev_close = info.get('previousClose') or info.get('regularMarketPreviousClose')
        if price is None:
            df = ticker.history(period='5d')
            if not df.empty:
                price = float(df['Close'].iloc[-1])
                prev_close = float(df['Close'].iloc[-2]) if len(df) > 1 else prev_close
        if price is None:
            raise RuntimeError('provider returned no current price')
        price = float(price)
        prev_close = float(prev_close or price)
        change = round(price - prev_close, 2)
        result = {
            'symbol': clean_sym.replace('.NS', '').replace('.BO', ''),
            'nse_symbol': formatted_sym,
            'name': info.get('longName') or info.get('shortName') or clean_sym.replace('.NS', '').replace('.BO', ''),
            'price': round(price, 2), 'currency_sym': '₹', 'change': change,
            'change_pct': round(change / prev_close * 100, 2) if prev_close else 0.0,
            'volume': int(info.get('volume') or info.get('regularMarketVolume') or 0),
            'is_gain': change >= 0, 'is_live': True, 'data_source': 'yahoo', 'market_cap': info.get('marketCap'), 'market_cap_fmt': f"Rs {round(info['marketCap'] / 10000000, 2)} Cr." if info.get('marketCap') else None, 'pe': info.get('trailingPE'), 'dividend_yield': info.get('dividendYield')
        }
        result['volume_fmt'] = f"{result['volume']:,}"
        _CACHE[cache_key] = (result, time.time())
        return result
    except Exception as exc:
        print(f'[MARKET DATA] {formatted_sym} unavailable: {exc}')
        return _fallback_quote(clean_sym, formatted_sym)


def get_batch_quotes(symbols):
    return {sym: get_quote(sym) for sym in symbols}


def get_top_gainers_and_losers():
    quotes = [get_quote(sym) for sym in DEFAULT_UNIVERSE]
    sorted_quotes = sorted(quotes, key=lambda item: item['change_pct'], reverse=True)
    # Always return a complete five-row card. A quiet/partially unavailable
    # market can legitimately have fewer than five negative movers; use the
    # lowest remaining quotes to keep the losers panel populated.
    gainers = [q for q in sorted_quotes if q['change_pct'] >= 0][:5]
    if len(gainers) < 5:
        selected = {q['symbol'] for q in gainers}
        gainers.extend(q for q in sorted_quotes if q['symbol'] not in selected and len(gainers) < 5)

    losers = [q for q in reversed(sorted_quotes) if q['change_pct'] < 0][:5]
    if len(losers) < 5:
        selected = {q['symbol'] for q in losers}
        losers.extend(q for q in reversed(sorted_quotes) if q['symbol'] not in selected and len(losers) < 5)

    return {'top_gainers': gainers, 'top_losers': losers}


def get_historical_prices(symbol, interval='1d', period='1mo'):
    try:
        df = yf.Ticker(_format_symbol(symbol)).history(period=period, interval=interval)
        return [{'date': idx.strftime('%d %b'), 'price': round(float(row['Close']), 2), 'volume': int(row['Volume'])} for idx, row in df.iterrows()]
    except Exception as exc:
        print(f'[MARKET DATA HISTORY] {symbol} unavailable: {exc}')
        return []
