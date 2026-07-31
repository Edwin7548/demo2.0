"""
Technical indicator calculations (SMA, EMA, RSI, MACD, Bollinger Bands, ATR)
"""

def calculate_sma(prices, window=14):
    """Simple Moving Average"""
    if len(prices) < window:
        return []
    sma = []
    for i in range(len(prices)):
        if i + 1 < window:
            sma.append(None)
        else:
            sma.append(sum(prices[i + 1 - window:i + 1]) / window)
    return sma

def calculate_ema(prices, window=14):
    """Exponential Moving Average"""
    if not prices or len(prices) < window:
        return []
    multiplier = 2 / (window + 1)
    ema = [None] * (window - 1)
    sma_initial = sum(prices[:window]) / window
    ema.append(sma_initial)
    
    for i in range(window, len(prices)):
        val = (prices[i] - ema[-1]) * multiplier + ema[-1]
        ema.append(val)
    return ema

def calculate_rsi(prices, window=14):
    """Relative Strength Index"""
    if len(prices) <= window:
        return []
    gains = []
    losses = []
    for i in range(1, len(prices)):
        diff = prices[i] - prices[i - 1]
        gains.append(max(diff, 0))
        losses.append(max(-diff, 0))
        
    avg_gain = sum(gains[:window]) / window
    avg_loss = sum(losses[:window]) / window
    
    rsi = [None] * window
    if avg_loss == 0:
        rsi.append(100.0)
    else:
        rs = avg_gain / avg_loss
        rsi.append(100 - (100 / (1 + rs)))
        
    for i in range(window, len(gains)):
        avg_gain = (avg_gain * (window - 1) + gains[i]) / window
        avg_loss = (avg_loss * (window - 1) + losses[i]) / window
        if avg_loss == 0:
            rsi.append(100.0)
        else:
            rs = avg_gain / avg_loss
            rsi.append(100 - (100 / (1 + rs)))
    return rsi

def calculate_macd(prices, fast_period=12, slow_period=26, signal_period=9):
    """Moving Average Convergence Divergence"""
    ema_fast = calculate_ema(prices, fast_period)
    ema_slow = calculate_ema(prices, slow_period)
    
    macd_line = []
    for f, s in zip(ema_fast, ema_slow):
        if f is None or s is None:
            macd_line.append(None)
        else:
            macd_line.append(f - s)
            
    valid_macd = [x for x in macd_line if x is not None]
    signal_line_valid = calculate_ema(valid_macd, signal_period)
    
    signal_line = [None] * (len(macd_line) - len(signal_line_valid)) + signal_line_valid
    histogram = []
    for m, s in zip(macd_line, signal_line):
        if m is None or s is None:
            histogram.append(None)
        else:
            histogram.append(m - s)
            
    return {
        'macd': macd_line,
        'signal': signal_line,
        'histogram': histogram
    }
