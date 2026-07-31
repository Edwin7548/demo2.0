import os
from flask import Flask, render_template
from config import config_by_name
from models import db
from sqlalchemy import inspect, text
from routes import (
    auth_bp,
    dashboard_bp,
    portfolio_bp,
    watchlists_bp,
    trading_bp,
    admin_bp,
    profile_bp,
    stocks_bp,
    alerts_bp,
    filter_engine_bp
)

def create_app(config_name=None):
    if config_name is None:
        config_name = os.getenv('FLASK_ENV', 'dev')

    app = Flask(__name__)
    app.config.from_object(config_by_name.get(config_name, config_by_name['dev']))

    # Initialize SQLAlchemy database
    db.init_app(app)

    # Register Blueprints
    app.register_blueprint(auth_bp)
    app.register_blueprint(dashboard_bp)
    app.register_blueprint(portfolio_bp)
    app.register_blueprint(watchlists_bp)
    app.register_blueprint(trading_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(profile_bp)
    app.register_blueprint(stocks_bp)
    app.register_blueprint(alerts_bp)
    app.register_blueprint(filter_engine_bp)

    @app.context_processor
    def inject_runtime_config():
        return {'market_data_refresh_interval_ms': app.config['MARKET_DATA_REFRESH_INTERVAL_MS']}

    @app.route('/')
    def index():
        return render_template('index.html')

    with app.app_context():
        db.create_all()
        # Keep the bundled SQLite database compatible with the extended alert schema.
        cols = {c['name'] for c in inspect(db.engine).get_columns('alerts')}
        additions = {'alert_type': "VARCHAR(30) DEFAULT 'PRICE'", 'frequency': "VARCHAR(20) DEFAULT 'ONCE'", 'status': "VARCHAR(20) DEFAULT 'ACTIVE'", 'company_name': 'VARCHAR(160)', 'last_triggered_at': 'DATETIME', 'last_condition_met': 'BOOLEAN DEFAULT 0'}
        portfolio_cols = {c['name'] for c in inspect(db.engine).get_columns('portfolios')}
        if 'cash_balance' not in portfolio_cols:
            with db.engine.begin() as conn: conn.execute(text('ALTER TABLE portfolios ADD COLUMN cash_balance FLOAT NOT NULL DEFAULT 1000000.0'))
        with db.engine.begin() as conn:
            for name, spec in additions.items():
                if name not in cols: conn.execute(text(f'ALTER TABLE alerts ADD COLUMN {name} {spec}'))

    return app

app = create_app()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
