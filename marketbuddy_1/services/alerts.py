"""
Alerts Service - Evaluation of price and volume alerts logic
"""
from .market_data import get_quote

def check_user_alerts(alerts):
    """Evaluate active alerts against current market prices"""
    triggered_alerts = []
    for alert in alerts:
        if not alert.get('is_active', True):
            continue
        quote = get_quote(alert['symbol'])
        current_price = quote['price']
        target_price = alert['target_price']
        condition = alert['condition'] # 'ABOVE' or 'BELOW'
        
        triggered = False
        if condition == 'ABOVE' and current_price >= target_price:
            triggered = True
        elif condition == 'BELOW' and current_price <= target_price:
            triggered = True
            
        if triggered:
            triggered_alerts.append({
                'alert_id': alert.get('id'),
                'symbol': alert['symbol'],
                'target_price': target_price,
                'current_price': current_price,
                'condition': condition
            })
    return triggered_alerts
