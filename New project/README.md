# MarketBuddy

Flask stock watchlist and screener application.

## Run

```powershell
pip install -r requirements.txt
python -B app.py
```

Open:

```text
http://127.0.0.1:5000/login
```

Default admin login:

```text
admin@marketbuddy.local
admin123
```

The app uses an in-memory SQLite database by default in this environment. To use a persistent database, set `MARKETBUDDY_DB` to a writable `.db` path before running.
