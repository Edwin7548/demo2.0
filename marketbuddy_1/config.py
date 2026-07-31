import os
from dotenv import load_dotenv

# Load environment variables from .env
load_dotenv()

class Config:
    SECRET_KEY = os.environ.get('SECRET_KEY') or 'dev-secret-key-change-in-production'
    SQLALCHEMY_DATABASE_URI = os.environ.get('DATABASE_URL') or 'sqlite:///app.db'
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    DEBUG = True
    MARKET_DATA_PROVIDER = os.environ.get('MARKET_DATA_PROVIDER', 'finnhub').lower()
    FINNHUB_API_KEY = os.environ.get('FINNHUB_API_KEY', '')
    TWELVE_DATA_API_KEY = os.environ.get('TWELVE_DATA_API_KEY', '')
    MARKET_DATA_REFRESH_INTERVAL_MS = int(os.environ.get('MARKET_DATA_REFRESH_INTERVAL_MS', '30000'))

class DevelopmentConfig(Config):
    DEBUG = True

class ProductionConfig(Config):
    DEBUG = False

config_by_name = {
    'dev': DevelopmentConfig,
    'prod': ProductionConfig,
    'default': DevelopmentConfig
}
