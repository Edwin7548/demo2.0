import os
import random
import re
import sqlite3
import time
from datetime import datetime, timedelta
from functools import wraps

import requests
from flask import Flask, jsonify, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

try:
    from flask_socketio import SocketIO
except Exception:
    SocketIO = None

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.getenv("MARKETBUDDY_DB", "file:marketbuddy?mode=memory&cache=shared")
FINNHUB_API = os.getenv("FINNHUB_API", "d67htm9r01qobepi2mogd67htm9r01qobepi2mp0")
ALLOWED_SYMBOL = re.compile(r"^[A-Z0-9&-]{2,20}\.(NS|BO)$")

app = Flask(__name__)
app.secret_key = os.getenv("SECRET_KEY", "marketbuddy-dev-key")
socketio = SocketIO(app, cors_allowed_origins="*") if SocketIO else None


_KEEPALIVE = None


def connect_db():
    return sqlite3.connect(DB_PATH, uri=DB_PATH.startswith("file:"), check_same_thread=False)


def db():
    if not DB_PATH.startswith("file:"):
        os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = connect_db()
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def login_required(fn):
    @wraps(fn)
    def inner(*args, **kwargs):
        if not session.get("user_id"):
            return redirect(url_for("login"))
        return fn(*args, **kwargs)
    return inner


def admin_required(fn):
    @wraps(fn)
    def inner(*args, **kwargs):
        if not session.get("user_id"):
            return redirect(url_for("admin_login"))
        if session.get("role") != "admin":
            return redirect(url_for("dashboard"))
        return fn(*args, **kwargs)
    return inner


def user_id():
    return int(session["user_id"])


def log_activity(action, details="", uid=None):
    try:
        conn = db()
        conn.execute("INSERT INTO activity_logs(user_id,action,details,ip_address,created_at) VALUES(?,?,?,?,?)",
                     (uid or session.get("user_id"), action, details, request.remote_addr or "local", now()))
        conn.commit()
        conn.close()
    except Exception:
        pass


def init_db():
    global _KEEPALIVE
    if DB_PATH.startswith("file:") and _KEEPALIVE is None:
        _KEEPALIVE = connect_db()
    conn = db()
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
      mobile TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
      verified INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stocks(
      symbol TEXT PRIMARY KEY, name TEXT NOT NULL, exchange TEXT NOT NULL, price REAL NOT NULL,
      market_cap REAL, pe REAL, volume INTEGER, high52 REAL, low52 REAL, profit_growth REAL,
      revenue_growth REAL, dividend_yield REAL, rsi REAL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS price_points(
      id INTEGER PRIMARY KEY AUTOINCREMENT, symbol TEXT NOT NULL, price REAL NOT NULL, ts INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS watchlists(
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL,
      created_at TEXT NOT NULL, UNIQUE(user_id,name), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS watchlist_stocks(
      id INTEGER PRIMARY KEY AUTOINCREMENT, watchlist_id INTEGER NOT NULL, symbol TEXT NOT NULL,
      added_at TEXT NOT NULL, UNIQUE(watchlist_id,symbol), FOREIGN KEY(watchlist_id) REFERENCES watchlists(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS search_history(
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, symbol TEXT NOT NULL, searched_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS alerts(
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, symbol TEXT NOT NULL, condition TEXT NOT NULL,
      target REAL NOT NULL, channel TEXT NOT NULL, triggered INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
      UNIQUE(user_id,symbol,condition,target), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS notifications(
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, alert_id INTEGER, symbol TEXT NOT NULL,
      message TEXT NOT NULL, channel TEXT NOT NULL, price REAL NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activity_logs(
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL,
      details TEXT, ip_address TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS api_settings(
      id INTEGER PRIMARY KEY AUTOINCREMENT, stock_provider TEXT, stock_api_key TEXT, stock_secret_key TEXT,
      sms_provider TEXT, sms_api_key TEXT, sender_id TEXT, sms_secret TEXT,
      status TEXT NOT NULL DEFAULT 'Not checked', updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_notifications(
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, message TEXT NOT NULL,
      type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unread', created_at TEXT NOT NULL
    );
    """)
    ensure_column(conn, "users", "profile_photo", "TEXT")
    ensure_column(conn, "users", "two_factor_enabled", "INTEGER NOT NULL DEFAULT 0")
    ensure_column(conn, "users", "status", "TEXT NOT NULL DEFAULT 'Active'")
    ensure_column(conn, "users", "updated_at", "TEXT")
    ensure_column(conn, "stocks", "sector", "TEXT")
    ensure_column(conn, "stocks", "day_change", "REAL NOT NULL DEFAULT 0")
    ensure_column(conn, "alerts", "metric", "TEXT NOT NULL DEFAULT 'price'")
    ensure_column(conn, "alerts", "enabled", "INTEGER NOT NULL DEFAULT 1")
    admin = conn.execute("SELECT id FROM users WHERE role='admin'").fetchone()
    if not admin:
        conn.execute(
            "INSERT INTO users(name,email,mobile,password_hash,role,created_at) VALUES(?,?,?,?,?,?)",
            ("Admin", "admin@marketbuddy.local", "9999999999", generate_password_hash("admin123"), "admin", now()),
        )
    settings = conn.execute("SELECT id FROM api_settings LIMIT 1").fetchone()
    if not settings:
        conn.execute("""INSERT INTO api_settings(stock_provider,stock_api_key,stock_secret_key,sms_provider,sms_api_key,sender_id,sms_secret,status,updated_at)
                        VALUES(?,?,?,?,?,?,?,?,?)""",
                     ("Yahoo Finance", "", "", "Fast2SMS", "", "", "", "Fallback Ready", now()))
    seeds = [
        ("RELIANCE.NS", "Reliance Industries", "NSE", 2865, "Energy"),
        ("TCS.NS", "Tata Consultancy Services", "NSE", 3890, "IT"),
        ("INFY.NS", "Infosys", "NSE", 1460, "IT"),
        ("HDFCBANK.NS", "HDFC Bank", "NSE", 1532, "Banking"),
        ("ICICIBANK.NS", "ICICI Bank", "NSE", 1115, "Banking"),
        ("SBIN.NS", "State Bank of India", "NSE", 742, "Banking"),
        ("MARUTI.NS", "Maruti Suzuki", "NSE", 12240, "Auto"),
        ("TATAMOTORS.NS", "Tata Motors", "NSE", 964, "Auto"),
        ("ASIANPAINT.NS", "Asian Paints", "NSE", 2875, "Paints"),
        ("HINDUNILVR.BO", "Hindustan Unilever", "BSE", 2340, "FMCG"),
        ("LT.NS", "Larsen and Toubro", "NSE", 3650, "Infrastructure"),
        ("KOTAKBANK.NS", "Kotak Mahindra Bank", "NSE", 1738, "Banking"),
        ("BHARTIARTL.NS", "Bharti Airtel", "NSE", 1410, "Telecom"),
        ("AXISBANK.NS", "Axis Bank", "NSE", 1186, "Banking"),
        ("ITC.NS", "ITC", "NSE", 438, "FMCG"),
    ]
    for symbol, name_, exch, price, sector in seeds:
        change = round(random.uniform(-1.4, 1.8), 2)
        conn.execute("""INSERT OR IGNORE INTO stocks(symbol,name,exchange,price,market_cap,pe,volume,high52,low52,profit_growth,revenue_growth,dividend_yield,rsi,updated_at,sector,day_change)
                        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", (
            symbol, name_, exch, price, random.randint(50000, 2200000), round(random.uniform(12, 52), 2),
            random.randint(900000, 9000000), price * 1.18, price * .72, round(random.uniform(-8, 35), 2),
            round(random.uniform(-3, 28), 2), round(random.uniform(.1, 3.2), 2), round(random.uniform(28, 76), 2), now(),
            sector, change
        ))
        conn.execute("UPDATE stocks SET sector=COALESCE(sector, ?), day_change=CASE WHEN day_change=0 THEN ? ELSE day_change END WHERE symbol=?",
                     (sector, change, symbol))
        if conn.execute("SELECT COUNT(*) c FROM price_points WHERE symbol=?", (symbol,)).fetchone()["c"] < 20:
            for i in range(80):
                conn.execute("INSERT INTO price_points(symbol,price,ts) VALUES(?,?,?)",
                             (symbol, round(price + random.uniform(-price*.04, price*.04), 2), int(time.time()) - (80-i)*120))
    conn.commit()
    conn.close()


def market_status():
    dt = datetime.now()
    mins = dt.hour * 60 + dt.minute
    open_ = dt.weekday() < 5 and 555 <= mins <= 930
    return {"open": open_, "label": "Market Open" if open_ else "Market Closed", "time": dt.strftime("%I:%M %p")}


def ensure_column(conn, table, column, definition):
    cols = [row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()]
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def valid_symbol(symbol):
    symbol = (symbol or "").strip().upper()
    return symbol if ALLOWED_SYMBOL.match(symbol) else None


def fetch_or_create_stock(symbol):
    symbol = valid_symbol(symbol)
    if not symbol:
        return None
    conn = db()
    item = conn.execute("SELECT * FROM stocks WHERE symbol=?", (symbol,)).fetchone()
    if item:
        conn.close()
        return dict(item)
    price = None
    try:
        r = requests.get("https://finnhub.io/api/v1/quote", params={"symbol": symbol, "token": FINNHUB_API}, timeout=4)
        data = r.json()
        price = float(data.get("c") or 0) or None
    except Exception:
        pass
    price = price or round(random.uniform(120, 5200), 2)
    name_ = symbol.replace(".NS", "").replace(".BO", "").replace("-", " ").title()
    sector = guess_sector(symbol, name_)
    row = (symbol, name_, symbol.split(".")[-1], price, random.randint(20000, 900000), round(random.uniform(10, 45), 2),
           random.randint(100000, 6000000), price*1.25, price*.70, round(random.uniform(-10, 30), 2),
           round(random.uniform(-5, 32), 2), round(random.uniform(.1, 2.8), 2), round(random.uniform(25, 80), 2), now(),
           sector, round(random.uniform(-1.6, 1.8), 2))
    conn.execute("""INSERT INTO stocks(symbol,name,exchange,price,market_cap,pe,volume,high52,low52,profit_growth,revenue_growth,dividend_yield,rsi,updated_at,sector,day_change)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", row)
    conn.commit()
    item = conn.execute("SELECT * FROM stocks WHERE symbol=?", (symbol,)).fetchone()
    conn.close()
    return dict(item)


def guess_sector(symbol, name_):
    text = f"{symbol} {name_}".upper()
    if any(x in text for x in ["BANK", "FIN", "HDFC", "ICICI", "KOTAK", "SBIN", "AXIS"]):
        return "Banking"
    if any(x in text for x in ["TCS", "INFY", "TECH", "WIPRO", "SOFT"]):
        return "IT"
    if any(x in text for x in ["MOTOR", "MARUTI", "AUTO"]):
        return "Auto"
    if any(x in text for x in ["RELIANCE", "OIL", "POWER", "ENERGY"]):
        return "Energy"
    if any(x in text for x in ["HIND", "ITC", "FMCG"]):
        return "FMCG"
    return "Diversified"


def touch_price(symbol):
    conn = db()
    stock = conn.execute("SELECT * FROM stocks WHERE symbol=?", (symbol,)).fetchone()
    if not stock:
        conn.close()
        return None
    previous = float(stock["price"] or 0)
    price = max(1, round(previous * (1 + random.uniform(-.006, .006)), 2))
    day_change = round(((price - previous) / previous) * 100, 2) if previous else 0
    rsi = min(99, max(1, round((stock["rsi"] or 50) + random.uniform(-1.8, 1.8), 2)))
    conn.execute("UPDATE stocks SET price=?, day_change=?, rsi=?, updated_at=? WHERE symbol=?", (price, day_change, rsi, now(), symbol))
    conn.execute("INSERT INTO price_points(symbol,price,ts) VALUES(?,?,?)", (symbol, price, int(time.time())))
    conn.execute("DELETE FROM price_points WHERE id NOT IN (SELECT id FROM price_points WHERE symbol=? ORDER BY ts DESC LIMIT 240) AND symbol=?", (symbol, symbol))
    conn.commit()
    conn.close()
    evaluate_alerts(symbol, price)
    return price


def stock_ohlc(symbol):
    conn = db()
    rows = [dict(x) for x in conn.execute(
        "SELECT price,ts FROM price_points WHERE symbol=? ORDER BY ts DESC LIMIT 80", (symbol,)
    ).fetchall()]
    row = conn.execute("SELECT volume FROM stocks WHERE symbol=?", (symbol,)).fetchone()
    conn.close()
    ordered = list(reversed(rows))
    prices = [float(x["price"]) for x in ordered]
    if not prices:
        return {"open": 0, "high": 0, "low": 0, "close": 0, "volume": 0}
    return {
        "open": prices[0],
        "high": max(prices),
        "low": min(prices),
        "close": prices[-1],
        "volume": int(row["volume"] if row else 0),
    }


def moving_average(values, window):
    result = []
    for index in range(len(values)):
        start = max(0, index - window + 1)
        chunk = values[start:index + 1]
        result.append(round(sum(chunk) / len(chunk), 2) if chunk else None)
    return result


def enrich_history_rows(rows, stock):
    if not rows:
        return []
    closes = [float(row["price"]) for row in rows]
    dma50 = moving_average(closes, 50)
    dma200 = moving_average(closes, 200)
    base_pe = float(stock.get("pe") or 24)
    base_eps = closes[-1] / max(base_pe, 1)
    enriched = []
    pe_values = []
    for index, row in enumerate(rows):
        price = float(row["price"])
        trend = (index / max(1, len(rows) - 1)) - 0.5
        cycle = ((index * 17) % 31 - 15) / 100
        eps = max(0.1, base_eps * (1 + trend * 0.18 + cycle * 0.22))
        pe = max(1, price / eps)
        pe_values.append(pe)
        market_cap = float(stock.get("market_cap") or 0) * price / max(closes[-1], 1)
        ps = max(0.1, market_cap / max(float(stock.get("revenue_growth") or 18) * 850, 1))
        enriched.append({
            "date": row.get("date"),
            "ts": int(row["ts"]),
            "price": round(price, 2),
            "volume": int(row.get("volume") or stock.get("volume") or 0),
            "dma50": dma50[index],
            "dma200": dma200[index],
            "pe": round(pe, 2),
            "eps": round(eps, 2),
            "medianPe": None,
            "ps": round(ps, 2),
            "marketCap": round(market_cap, 2),
        })
    sorted_pe = sorted(pe_values)
    median_pe = sorted_pe[len(sorted_pe) // 2] if len(sorted_pe) % 2 else (sorted_pe[len(sorted_pe) // 2 - 1] + sorted_pe[len(sorted_pe) // 2]) / 2
    for row in enriched:
        row["medianPe"] = round(median_pe, 2)
    return enriched


def fetch_yahoo_history(symbol, range_key):
    ranges = {
        "1M": ("1mo", "1d"),
        "6M": ("6mo", "1d"),
        "1Y": ("1y", "1d"),
        "3Y": ("3y", "1wk"),
        "5Y": ("5y", "1wk"),
        "10Y": ("10y", "1mo"),
        "MAX": ("max", "1mo"),
    }
    yahoo_range, interval = ranges.get(range_key, ("5y", "1wk"))
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
    try:
        response = requests.get(url, params={"range": yahoo_range, "interval": interval}, timeout=6)
        result = (response.json().get("chart", {}).get("result") or [None])[0]
        if not result:
            return []
        timestamps = result.get("timestamp") or []
        quote = ((result.get("indicators") or {}).get("quote") or [{}])[0]
        closes = quote.get("close") or []
        volumes = quote.get("volume") or []
        rows = []
        for ts_value, close, volume in zip(timestamps, closes, volumes):
            if close is None:
                continue
            rows.append({
                "date": datetime.fromtimestamp(int(ts_value)).strftime("%Y-%m-%d"),
                "ts": int(ts_value),
                "price": round(float(close), 2),
                "volume": int(volume or 0),
            })
        return rows
    except Exception:
        return []


def synthetic_history(stock, range_key):
    days_by_range = {"1M": 31, "6M": 183, "1Y": 365, "3Y": 365 * 3, "5Y": 365 * 5, "10Y": 365 * 10, "MAX": 365 * 12}
    days = days_by_range.get(range_key, 365 * 5)
    step = 1 if days <= 365 else 7 if days <= 365 * 5 else 30
    count = max(30, days // step)
    latest_price = float(stock.get("price") or 100)
    base_volume = int(stock.get("volume") or 1000000)
    seed = sum(ord(ch) for ch in stock.get("symbol", "")) + count
    rng = random.Random(seed)
    start_price = max(1, latest_price * rng.uniform(0.62, 1.18))
    rows = []
    current = start_price
    start_date = datetime.now() - timedelta(days=count * step)
    for index in range(count):
        wave = 0.012 * (((index * 7 + seed) % 19) - 9) / 9
        drift = (latest_price - current) / max(1, count - index) / max(current, 1)
        current = max(1, current * (1 + drift + wave + rng.uniform(-0.018, 0.018)))
        date_value = start_date + timedelta(days=index * step)
        rows.append({
            "date": date_value.strftime("%Y-%m-%d"),
            "ts": int(date_value.timestamp()),
            "price": round(current, 2),
            "volume": max(1000, int(base_volume * rng.uniform(0.52, 1.55))),
        })
    rows[-1]["price"] = round(latest_price, 2)
    rows[-1]["volume"] = base_volume
    return rows


def evaluate_alerts(symbol=None, price=None):
    conn = db()
    alerts = conn.execute("SELECT * FROM alerts WHERE triggered=0 AND enabled=1 AND (? IS NULL OR symbol=?)", (symbol, symbol)).fetchall()
    fired = []
    for a in alerts:
        stock = conn.execute("SELECT * FROM stocks WHERE symbol=?", (a["symbol"],)).fetchone()
        if not stock:
            continue
        metric = a["metric"] or "price"
        if metric == "pe":
            current = float(stock["pe"] or 0)
        elif metric == "rsi":
            current = float(stock["rsi"] or 0)
        elif metric == "volume_multiple":
            current = float(stock["volume"] or 0) / max(1, float(stock["volume"] or 1) * 0.8)
        elif metric == "change":
            current = abs(float(stock["day_change"] or 0))
        else:
            current = float(price if symbol == a["symbol"] and price else stock["price"])
        condition = a["condition"]
        target = float(a["target"])
        if condition == ">":
            ok = current > target
            condition_label = f"{metric.replace('_', ' ')} above {target:.2f}"
        elif condition == "<":
            ok = current < target
            condition_label = f"{metric.replace('_', ' ')} below {target:.2f}"
        elif condition == "pct>":
            ok = current > target
            condition_label = f"change exceeds {target:.2f}%"
        elif condition == "vol>":
            ok = current > target
            condition_label = f"volume exceeds {target:.2f} times average"
        else:
            ok = False
            condition_label = condition
        if ok:
            msg = f"{stock['name']} ({a['symbol']}) is Rs {current:.2f}; {condition_label} triggered."
            conn.execute("UPDATE alerts SET triggered=1 WHERE id=?", (a["id"],))
            conn.execute("INSERT INTO notifications(user_id,alert_id,symbol,message,channel,price,created_at) VALUES(?,?,?,?,?,?,?)",
                         (a["user_id"], a["id"], a["symbol"], msg, a["channel"], current, now()))
            payload = {"symbol": a["symbol"], "name": stock["name"], "price": current, "condition": condition_label, "message": msg, "time": now()}
            fired.append(payload)
            if socketio:
                socketio.emit(f"alert_{a['user_id']}", payload)
    conn.commit()
    conn.close()
    return fired


@app.route("/")
def home():
    return redirect(url_for("dashboard") if session.get("user_id") else url_for("login"))


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        conn = db()
        u = conn.execute("SELECT * FROM users WHERE email=? AND role='user'", (email,)).fetchone()
        conn.close()
        if u and check_password_hash(u["password_hash"], password):
            session.permanent = bool(request.form.get("remember"))
            session.update(user_id=u["id"], user_name=u["name"], role=u["role"])
            return redirect(url_for("dashboard"))
        return render_template("login.html", error="Invalid user login.")
    return render_template("login.html")


@app.route("/signup", methods=["POST"])
def signup():
    name_ = request.form.get("name", "").strip()
    email = request.form.get("email", "").strip().lower()
    mobile = request.form.get("mobile", "").strip()
    password = request.form.get("password", "")
    if not name_ or not re.match(r"[^@]+@[^@]+\.[^@]+", email) or not re.match(r"^[0-9]{10}$", mobile) or len(password) < 6:
        return render_template("login.html", error="Enter valid name, email, 10 digit mobile, and 6+ char password.")
    try:
        conn = db()
        cur = conn.execute("INSERT INTO users(name,email,mobile,password_hash,created_at) VALUES(?,?,?,?,?)",
                           (name_, email, mobile, generate_password_hash(password), now()))
        wid = cur.lastrowid
        conn.execute("INSERT INTO watchlists(user_id,name,created_at) VALUES(?,?,?)", (wid, "Default Watchlist", now()))
        conn.commit()
        conn.close()
    except sqlite3.IntegrityError:
        return render_template("login.html", error="Email already exists.")
    return redirect(url_for("login"))


@app.route("/admin-login", methods=["GET", "POST"])
def admin_login():
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        conn = db()
        u = conn.execute("SELECT * FROM users WHERE email=? AND role='admin'", (email,)).fetchone()
        conn.close()
        if u and check_password_hash(u["password_hash"], request.form.get("password", "")):
            session.permanent = bool(request.form.get("remember"))
            session.update(user_id=u["id"], user_name=u["name"], role="admin")
            log_activity("Login", f"Admin login: {email}", u["id"])
            return redirect(url_for("admin_dashboard"))
        log_activity("Failed Login", f"Failed admin login: {email}")
        return render_template("admin_login.html", error="Invalid admin login.")
    return render_template("admin_login.html")


@app.post("/admin-signup")
def admin_signup():
    name_ = request.form.get("name", "").strip()
    email = request.form.get("email", "").strip().lower()
    mobile = request.form.get("mobile", "").strip()
    password = request.form.get("password", "")
    admin_code = request.form.get("admin_code", "").strip()
    expected_code = os.getenv("ADMIN_SIGNUP_CODE", "admin123")
    if admin_code != expected_code:
        return render_template("admin_login.html", signup_error="Enter the correct admin creation code.")
    if not name_ or not re.match(r"[^@]+@[^@]+\.[^@]+", email) or not re.match(r"^[0-9]{10}$", mobile) or len(password) < 6:
        return render_template("admin_login.html", signup_error="Enter valid name, email, 10 digit mobile, and 6+ character password.")
    try:
        conn = db()
        cur = conn.execute("INSERT INTO users(name,email,mobile,password_hash,role,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
                           (name_, email, mobile, generate_password_hash(password), "admin", "Active", now(), now()))
        conn.commit()
        conn.close()
        log_activity("Signup", f"Admin account created: {email}", cur.lastrowid)
        return render_template("admin_login.html", success="Admin account created. You can sign in now.")
    except sqlite3.IntegrityError:
        return render_template("admin_login.html", signup_error="Email already exists.")


@app.post("/admin-reset-password")
def admin_reset_password():
    email = request.form.get("email", "").strip().lower()
    admin_code = request.form.get("admin_code", "").strip()
    password = request.form.get("password", "")
    expected_code = os.getenv("ADMIN_SIGNUP_CODE", "admin123")
    if admin_code != expected_code or len(password) < 6:
        return render_template("admin_login.html", reset_error="Enter the correct admin code and a 6+ character password.")
    conn = db()
    row = conn.execute("SELECT id FROM users WHERE email=? AND role='admin'", (email,)).fetchone()
    if not row:
        conn.close()
        return render_template("admin_login.html", reset_error="Admin account not found.")
    conn.execute("UPDATE users SET password_hash=?,updated_at=? WHERE id=?", (generate_password_hash(password), now(), row["id"]))
    conn.commit()
    conn.close()
    log_activity("Admin Action", f"Admin password reset: {email}", row["id"])
    return render_template("admin_login.html", success="Admin password updated. You can sign in now.")


@app.route("/logout")
def logout():
    log_activity("Logout", "User logged out")
    session.clear()
    return redirect(url_for("login"))


@app.route("/dashboard")
@login_required
def dashboard():
    return render_template("dashboard.html", status=market_status(), user_id=user_id())


@app.route("/profile")
@login_required
def profile_page():
    return render_template("profile.html", user_id=user_id())


@app.route("/admin")
@admin_required
def admin():
    return redirect(url_for("admin_dashboard"))


@app.route("/admin/dashboard")
@admin_required
def admin_dashboard():
    conn = db()
    stats = {
        "Total Users": conn.execute("SELECT COUNT(*) c FROM users WHERE role='user'").fetchone()["c"],
        "Active Today": conn.execute("SELECT COUNT(DISTINCT user_id) c FROM activity_logs WHERE date(created_at)=date('now')").fetchone()["c"],
        "Total Alerts": conn.execute("SELECT COUNT(*) c FROM alerts").fetchone()["c"],
        "SMS Sent Today": conn.execute("SELECT COUNT(*) c FROM notifications WHERE channel IN ('sms','whatsapp') AND date(created_at)=date('now')").fetchone()["c"],
    }
    settings = dict(conn.execute("SELECT * FROM api_settings ORDER BY id DESC LIMIT 1").fetchone())
    notifications = [dict(x) for x in conn.execute("SELECT * FROM admin_notifications ORDER BY id DESC LIMIT 6").fetchall()]
    user_growth = [dict(x) for x in conn.execute("SELECT date(created_at) label, COUNT(*) value FROM users GROUP BY date(created_at) ORDER BY label DESC LIMIT 7").fetchall()]
    alert_activity = [dict(x) for x in conn.execute("SELECT date(created_at) label, COUNT(*) created, SUM(triggered) triggered FROM alerts GROUP BY date(created_at) ORDER BY label DESC LIMIT 7").fetchall()]
    conn.close()
    return render_template("admin.html", page="dashboard", stats=stats, settings=settings, notifications=notifications,
                           user_growth=list(reversed(user_growth)), alert_activity=list(reversed(alert_activity)))


@app.route("/admin/users")
@admin_required
def admin_users():
    q = request.args.get("q", "").strip()
    status = request.args.get("status", "").strip()
    page_no = max(1, int(request.args.get("page", 1)))
    per_page = 12
    where = []
    params = []
    if q:
        where.append("(name LIKE ? OR email LIKE ? OR mobile LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%", f"%{q}%"])
    if status:
        where.append("status=?")
        params.append(status)
    clause = "WHERE " + " AND ".join(where) if where else ""
    conn = db()
    total = conn.execute(f"SELECT COUNT(*) c FROM users {clause}", params).fetchone()["c"]
    users = [dict(x) for x in conn.execute(f"SELECT * FROM users {clause} ORDER BY id DESC LIMIT ? OFFSET ?",
                                           params + [per_page, (page_no - 1) * per_page]).fetchall()]
    conn.close()
    return render_template("admin.html", page="users", users=users, q=q, status=status, page_no=page_no,
                           total_pages=max(1, (total + per_page - 1) // per_page))


@app.route("/admin/users/<int:uid>/<action>", methods=["POST"])
@admin_required
def admin_user_action(uid, action):
    allowed = {"activate", "deactivate", "suspend", "make-admin", "remove-admin", "delete"}
    if action not in allowed:
        return redirect(url_for("admin_users"))
    conn = db()
    if action == "delete":
        if uid != session.get("user_id"):
            conn.execute("DELETE FROM users WHERE id=?", (uid,))
    elif action == "activate":
        conn.execute("UPDATE users SET status=?,updated_at=? WHERE id=?", ("Active", now(), uid))
    elif action == "deactivate":
        conn.execute("UPDATE users SET status=?,updated_at=? WHERE id=?", ("Inactive", now(), uid))
    elif action == "suspend":
        conn.execute("UPDATE users SET status=?,updated_at=? WHERE id=?", ("Suspended", now(), uid))
    elif action == "make-admin":
        conn.execute("UPDATE users SET role=?,updated_at=? WHERE id=?", ("admin", now(), uid))
    elif action == "remove-admin" and uid != session.get("user_id"):
        conn.execute("UPDATE users SET role=?,updated_at=? WHERE id=?", ("user", now(), uid))
    conn.commit()
    conn.close()
    log_activity("Admin Action", f"{action} user {uid}")
    return redirect(url_for("admin_users"))


@app.route("/admin/alerts")
@admin_required
def admin_alerts():
    conn = db()
    alerts = [dict(x) for x in conn.execute("""
        SELECT a.*, u.name user_name, u.email user_email
        FROM alerts a LEFT JOIN users u ON u.id=a.user_id
        ORDER BY a.id DESC
    """).fetchall()]
    conn.close()
    return render_template("admin.html", page="alerts", alerts=alerts)


@app.route("/admin/alerts/<int:alert_id>/<action>", methods=["POST"])
@admin_required
def admin_alert_action(alert_id, action):
    conn = db()
    if action == "delete":
        conn.execute("DELETE FROM alerts WHERE id=?", (alert_id,))
    elif action == "enable":
        conn.execute("UPDATE alerts SET enabled=1, triggered=0 WHERE id=?", (alert_id,))
    elif action == "disable":
        conn.execute("UPDATE alerts SET enabled=0 WHERE id=?", (alert_id,))
    conn.commit()
    conn.close()
    log_activity("Admin Action", f"{action} alert {alert_id}")
    return redirect(url_for("admin_alerts"))


@app.route("/admin/api-settings", methods=["GET", "POST"])
@admin_required
def admin_api_settings():
    conn = db()
    if request.method == "POST":
        status = "Connected" if request.form.get("stock_api_key") or request.form.get("stock_provider") == "Yahoo Finance" else "Fallback Ready"
        conn.execute("""INSERT INTO api_settings(stock_provider,stock_api_key,stock_secret_key,sms_provider,sms_api_key,sender_id,sms_secret,status,updated_at)
                        VALUES(?,?,?,?,?,?,?,?,?)""",
                     (request.form.get("stock_provider"), request.form.get("stock_api_key"), request.form.get("stock_secret_key"),
                      request.form.get("sms_provider"), request.form.get("sms_api_key"), request.form.get("sender_id"),
                      request.form.get("sms_secret"), status, now()))
        conn.commit()
        log_activity("API Update", "Admin updated API settings")
    settings = dict(conn.execute("SELECT * FROM api_settings ORDER BY id DESC LIMIT 1").fetchone())
    conn.close()
    return render_template("admin.html", page="api-settings", settings=settings)


@app.route("/admin/logs")
@admin_required
def admin_logs():
    action = request.args.get("action", "")
    start = request.args.get("start", "")
    end = request.args.get("end", "")
    where = []
    params = []
    if action:
        where.append("l.action=?")
        params.append(action)
    if start:
        where.append("date(l.created_at)>=date(?)")
        params.append(start)
    if end:
        where.append("date(l.created_at)<=date(?)")
        params.append(end)
    clause = "WHERE " + " AND ".join(where) if where else ""
    conn = db()
    logs = [dict(x) for x in conn.execute(f"""
        SELECT l.*, u.name user_name, u.email user_email
        FROM activity_logs l LEFT JOIN users u ON u.id=l.user_id
        {clause}
        ORDER BY l.id DESC LIMIT 100
    """, params).fetchall()]
    conn.close()
    return render_template("admin.html", page="logs", logs=logs, action=action, start=start, end=end)


@app.route("/stock/<symbol>")
@login_required
def stock_detail(symbol):
    stock = fetch_or_create_stock(symbol)
    if not stock:
        return redirect(url_for("dashboard"))
    conn = db()
    conn.execute("INSERT INTO search_history(user_id,symbol,searched_at) VALUES(?,?,?)", (user_id(), stock["symbol"], now()))
    conn.commit()
    conn.close()
    ohlc = stock_ohlc(stock["symbol"])
    return render_template("stock.html", stock=stock, ohlc=ohlc, user_id=user_id())


@app.get("/api/dashboard")
@login_required
def api_dashboard():
    conn = db()
    rows = [dict(x) for x in conn.execute("SELECT * FROM stocks ORDER BY price DESC").fetchall()]
    w = conn.execute("""SELECT wl.name watchlist_name,s.symbol,s.name stock_name,s.price FROM watchlists wl
      JOIN watchlist_stocks ws ON wl.id=ws.watchlist_id JOIN stocks s ON ws.symbol=s.symbol
      WHERE wl.user_id=? LIMIT 5""", (user_id(),)).fetchall()
    conn.close()
    gainers = sorted(rows, key=lambda x: x["profit_growth"], reverse=True)[:5]
    losers = sorted(rows, key=lambda x: x["profit_growth"])[:5]
    return jsonify({"status": market_status(), "count": len(rows), "gainers": gainers, "losers": losers, "watchlist": [dict(x) for x in w]})


@app.get("/api/search")
@login_required
def api_search():
    q = request.args.get("q", "").strip().upper()
    if not q:
        return jsonify([])
    conn = db()
    rows = [dict(x) for x in conn.execute("""
        SELECT s.*,
               EXISTS(
                 SELECT 1 FROM watchlist_stocks ws
                 JOIN watchlists wl ON wl.id=ws.watchlist_id
                 WHERE ws.symbol=s.symbol AND wl.user_id=?
               ) AS in_watchlist
        FROM stocks s
        WHERE upper(s.symbol) LIKE ? OR upper(s.name) LIKE ? OR upper(COALESCE(s.sector,'')) LIKE ?
        ORDER BY
          CASE
            WHEN upper(s.symbol) LIKE ? THEN 0
            WHEN upper(s.name) LIKE ? THEN 1
            ELSE 2
          END,
          s.market_cap DESC
        LIMIT 18
    """, (user_id(), f"%{q}%", f"%{q}%", f"%{q}%", f"{q}%", f"{q}%")).fetchall()]
    conn.close()
    if not rows and valid_symbol(q):
        rows = [fetch_or_create_stock(q)]
    for row in rows:
        latest = touch_price(row["symbol"])
        if latest is not None:
            conn = db()
            fresh = conn.execute("SELECT price,day_change,updated_at FROM stocks WHERE symbol=?", (row["symbol"],)).fetchone()
            conn.close()
            if fresh:
                row.update(dict(fresh))
    return jsonify(rows)


@app.get("/api/watchlists")
@login_required
def api_watchlists():
    conn = db()
    lists = [dict(x) for x in conn.execute("SELECT * FROM watchlists WHERE user_id=? ORDER BY id", (user_id(),)).fetchall()]
    for w in lists:
        w["stocks"] = [dict(x) for x in conn.execute("""SELECT s.* FROM watchlist_stocks ws JOIN stocks s ON s.symbol=ws.symbol WHERE ws.watchlist_id=?""", (w["id"],)).fetchall()]
    conn.close()
    return jsonify(lists)


@app.post("/api/watchlists")
@login_required
def create_watchlist():
    name_ = request.json.get("name", "").strip()
    if not name_:
        return jsonify(error="Name required"), 400
    try:
        conn = db()
        cur = conn.execute("INSERT INTO watchlists(user_id,name,created_at) VALUES(?,?,?)", (user_id(), name_, now()))
        conn.commit()
        conn.close()
        return jsonify(id=cur.lastrowid, name=name_)
    except sqlite3.IntegrityError:
        return jsonify(error="Duplicate watchlist name"), 409


@app.patch("/api/watchlists/<int:wid>")
@login_required
def rename_watchlist(wid):
    name_ = request.json.get("name", "").strip()
    try:
        conn = db()
        conn.execute("UPDATE watchlists SET name=? WHERE id=? AND user_id=?", (name_, wid, user_id()))
        conn.commit()
        conn.close()
        return jsonify(ok=True)
    except sqlite3.IntegrityError:
        return jsonify(error="Duplicate watchlist name"), 409


@app.delete("/api/watchlists/<int:wid>")
@login_required
def delete_watchlist(wid):
    conn = db()
    conn.execute("DELETE FROM watchlists WHERE id=? AND user_id=?", (wid, user_id()))
    conn.commit()
    conn.close()
    return jsonify(ok=True)


@app.post("/api/watchlists/<int:wid>/stocks")
@login_required
def add_watch_stock(wid):
    stock = fetch_or_create_stock(request.json.get("symbol"))
    if not stock:
        return jsonify(error="Only NSE/BSE symbols ending .NS or .BO are allowed"), 400
    try:
        conn = db()
        conn.execute("INSERT INTO watchlist_stocks(watchlist_id,symbol,added_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM watchlists WHERE id=? AND user_id=?)",
                     (wid, stock["symbol"], now(), wid, user_id()))
        conn.commit()
        conn.close()
        return jsonify(stock)
    except sqlite3.IntegrityError:
        return jsonify(error="Stock already exists in this watchlist"), 409


@app.delete("/api/watchlists/<int:wid>/stocks/<symbol>")
@login_required
def remove_watch_stock(wid, symbol):
    conn = db()
    conn.execute("DELETE FROM watchlist_stocks WHERE watchlist_id=? AND symbol=?", (wid, symbol.upper()))
    conn.commit()
    conn.close()
    return jsonify(ok=True)


@app.post("/api/screen")
@login_required
def screen():
    filters = request.json.get("filters", [])
    conn = db()
    rows = [dict(x) for x in conn.execute("SELECT * FROM stocks").fetchall()]
    conn.close()
    cols = {"market_cap", "price", "pe", "volume", "high52", "low52", "profit_growth", "revenue_growth", "dividend_yield", "rsi"}
    for f in filters:
        col, op = f.get("field"), f.get("op")
        if col not in cols:
            continue
        a, b = float(f.get("a") or 0), float(f.get("b") or 0)
        if op == ">": rows = [r for r in rows if float(r[col] or 0) > a]
        elif op == "<": rows = [r for r in rows if float(r[col] or 0) < a]
        elif op == "=": rows = [r for r in rows if float(r[col] or 0) == a]
        elif op == "between": rows = [r for r in rows if a <= float(r[col] or 0) <= b]
    return jsonify(rows)


@app.get("/api/stock/<symbol>/history")
@login_required
def history(symbol):
    symbol = symbol.upper()
    conn = db()
    stock_row = conn.execute("SELECT * FROM stocks WHERE symbol=?", (symbol,)).fetchone()
    conn.close()
    if not stock_row:
        return jsonify(error="Unknown stock"), 404
    stock = dict(stock_row)
    range_key = request.args.get("range", "5Y").upper()
    rows = fetch_yahoo_history(symbol, range_key)
    source = "live"
    if not rows:
        rows = synthetic_history(stock, range_key)
        source = "local"
    payload = enrich_history_rows(rows, stock)
    return jsonify({
        "symbol": symbol,
        "range": range_key,
        "source": source,
        "updatedAt": now(),
        "points": payload,
    })


@app.get("/api/quote/<symbol>")
@login_required
def quote(symbol):
    price = touch_price(symbol.upper())
    if price is None:
        return jsonify(error="Unknown stock"), 404
    conn = db()
    stock = dict(conn.execute("SELECT * FROM stocks WHERE symbol=?", (symbol.upper(),)).fetchone())
    conn.close()
    stock.update(stock_ohlc(symbol.upper()))
    return jsonify(stock)


@app.get("/api/profile")
@login_required
def profile():
    conn = db()
    u = dict(conn.execute("SELECT name,email,mobile,created_at,profile_photo,two_factor_enabled FROM users WHERE id=?", (user_id(),)).fetchone())
    hist = [dict(x) for x in conn.execute("SELECT symbol,searched_at FROM search_history WHERE user_id=? ORDER BY id DESC LIMIT 8", (user_id(),)).fetchall()]
    conn.close()
    return jsonify(user=u, history=hist)


@app.patch("/api/profile")
@login_required
def update_profile():
    data = request.json or {}
    name_ = data.get("name", "").strip()
    email = data.get("email", "").strip().lower()
    photo = data.get("profile_photo")
    if not name_ or not re.match(r"[^@]+@[^@]+\.[^@]+", email):
        return jsonify(error="Enter a valid name and email"), 400
    try:
        conn = db()
        if photo is not None:
            conn.execute("UPDATE users SET name=?, email=?, profile_photo=? WHERE id=?", (name_, email, photo, user_id()))
        else:
            conn.execute("UPDATE users SET name=?, email=? WHERE id=?", (name_, email, user_id()))
        conn.commit()
        conn.close()
        session["user_name"] = name_
        return jsonify(ok=True)
    except sqlite3.IntegrityError:
        return jsonify(error="Email already exists"), 409


@app.patch("/api/profile/password")
@login_required
def update_password():
    data = request.json or {}
    current = data.get("current_password", "")
    new = data.get("new_password", "")
    if len(new) < 6:
        return jsonify(error="New password must be at least 6 characters"), 400
    conn = db()
    u = conn.execute("SELECT password_hash FROM users WHERE id=?", (user_id(),)).fetchone()
    if not u or not check_password_hash(u["password_hash"], current):
        conn.close()
        return jsonify(error="Current password is incorrect"), 400
    conn.execute("UPDATE users SET password_hash=? WHERE id=?", (generate_password_hash(new), user_id()))
    conn.commit()
    conn.close()
    return jsonify(ok=True)


@app.patch("/api/profile/security")
@login_required
def update_security():
    enabled = 1 if (request.json or {}).get("two_factor_enabled") else 0
    conn = db()
    conn.execute("UPDATE users SET two_factor_enabled=? WHERE id=?", (enabled, user_id()))
    conn.commit()
    conn.close()
    return jsonify(ok=True, two_factor_enabled=enabled)


@app.get("/api/alerts")
@login_required
def get_alerts():
    conn = db()
    rows = [dict(x) for x in conn.execute("SELECT * FROM alerts WHERE user_id=? ORDER BY id DESC", (user_id(),)).fetchall()]
    conn.close()
    return jsonify(rows)


@app.get("/api/alerts/check")
@login_required
def check_alerts():
    conn = db()
    symbols = [row["symbol"] for row in conn.execute(
        "SELECT DISTINCT symbol FROM alerts WHERE user_id=? AND enabled=1 AND triggered=0", (user_id(),)
    ).fetchall()]
    conn.close()
    fired = []
    for symbol in symbols:
        price = touch_price(symbol)
        fired.extend(evaluate_alerts(symbol, price))
    return jsonify({"checked": len(symbols), "fired": fired})


@app.post("/api/alerts")
@login_required
def create_alert():
    data = request.json
    stock = fetch_or_create_stock(data.get("symbol"))
    channel = data.get("channel")
    condition = data.get("condition")
    metric = data.get("metric") or ("change" if condition == "pct>" else "price")
    if not stock or condition not in [">", "<", "pct>", "vol>"] or channel not in ["in-app", "email", "sms", "whatsapp"]:
        return jsonify(error="Use valid stock, condition, and channel"), 400
    try:
        conn = db()
        conn.execute("INSERT INTO alerts(user_id,symbol,condition,target,channel,created_at,metric) VALUES(?,?,?,?,?,?,?)",
                     (user_id(), stock["symbol"], condition, float(data["target"]), channel, now(), metric))
        conn.commit()
        conn.close()
        return jsonify(ok=True)
    except sqlite3.IntegrityError:
        return jsonify(error="Duplicate alert for same stock condition"), 409


@app.patch("/api/alerts/<int:alert_id>")
@login_required
def update_alert(alert_id):
    data = request.json or {}
    fields = []
    params = []
    if "enabled" in data:
        fields.append("enabled=?")
        params.append(1 if data.get("enabled") else 0)
    if any(k in data for k in ["symbol", "condition", "target", "channel"]):
        stock = fetch_or_create_stock(data.get("symbol"))
        channel = data.get("channel")
        condition = data.get("condition")
        metric = data.get("metric") or ("change" if condition == "pct>" else "price")
        if not stock or condition not in [">", "<", "pct>", "vol>"] or channel not in ["in-app", "email", "sms", "whatsapp"]:
            return jsonify(error="Use valid stock, condition, and channel"), 400
        fields.extend(["symbol=?", "condition=?", "target=?", "channel=?", "metric=?", "triggered=0"])
        params.extend([stock["symbol"], condition, float(data["target"]), channel, metric])
    if not fields:
        return jsonify(error="No alert changes supplied"), 400
    try:
        conn = db()
        params.extend([alert_id, user_id()])
        conn.execute(f"UPDATE alerts SET {', '.join(fields)} WHERE id=? AND user_id=?", params)
        conn.commit()
        conn.close()
        return jsonify(ok=True)
    except sqlite3.IntegrityError:
        return jsonify(error="Duplicate alert for same stock condition"), 409


@app.delete("/api/alerts/<int:alert_id>")
@login_required
def delete_alert(alert_id):
    conn = db()
    conn.execute("DELETE FROM alerts WHERE id=? AND user_id=?", (alert_id, user_id()))
    conn.commit()
    conn.close()
    return jsonify(ok=True)


@app.get("/api/notifications")
@login_required
def notifications():
    conn = db()
    rows = [dict(x) for x in conn.execute("""
        SELECT n.*, s.name stock_name, a.condition, a.target, a.metric
        FROM notifications n
        LEFT JOIN stocks s ON s.symbol=n.symbol
        LEFT JOIN alerts a ON a.id=n.alert_id
        WHERE n.user_id=?
        ORDER BY n.id DESC LIMIT 30
    """, (user_id(),)).fetchall()]
    conn.close()
    return jsonify(rows)


init_db()

if __name__ == "__main__":
    if socketio:
        socketio.run(app, debug=True, port=5000, allow_unsafe_werkzeug=True)
    else:
        app.run(debug=True, port=5000)
