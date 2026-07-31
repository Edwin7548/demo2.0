from .auth import auth_bp
from .dashboard import dashboard_bp
from .portfolio import portfolio_bp
from .watchlists import watchlists_bp
from .trading import trading_bp
from .admin import admin_bp
from .profile import profile_bp
from .stocks import stocks_bp
from .alerts import alerts_bp
from .filter_engine import filter_engine_bp

__all__ = [
    'auth_bp',
    'dashboard_bp',
    'portfolio_bp',
    'watchlists_bp',
    'trading_bp',
    'admin_bp',
    'profile_bp',
    'stocks_bp', 'alerts_bp', 'filter_engine_bp'
]
