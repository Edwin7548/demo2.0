import json
from datetime import datetime
from functools import wraps

from flask import Blueprint, jsonify, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash

from models import Alert, AlertHistory, db, Profile, ProfileSettings, User
from services.market_data import get_quote

profile_bp = Blueprint('profile', __name__, url_prefix='/profile')

DEFAULT_NOTIFICATION_PREFERENCES = {
    'price_alerts': {'in_app': True, 'email': True, 'sms': False, 'whatsapp': False},
    'watchlists': {'in_app': True, 'email': True, 'sms': False, 'whatsapp': False},
    'ipo_updates': {'in_app': True, 'email': False, 'sms': False, 'whatsapp': False},
    'dividend': {'in_app': True, 'email': True, 'sms': False, 'whatsapp': False},
    'news': {'in_app': True, 'email': False, 'sms': False, 'whatsapp': False},
    'login_alerts': {'in_app': True, 'email': True, 'sms': True, 'whatsapp': False},
    'security_alerts': {'in_app': True, 'email': True, 'sms': True, 'whatsapp': False},
    'portfolio_updates': {'in_app': True, 'email': False, 'sms': False, 'whatsapp': False},
    'marketing': {'in_app': False, 'email': False, 'sms': False, 'whatsapp': False},
    'browser_notifications': {'in_app': True, 'email': False, 'sms': False, 'whatsapp': False},
}

def _json_load(value, fallback):
    try:
        parsed = json.loads(value or '')
        return parsed if parsed is not None else fallback
    except (TypeError, ValueError):
        return fallback

def _json_dump(value):
    return json.dumps(value, separators=(',', ':'))

def _now():
    return datetime.utcnow().isoformat(timespec='seconds') + 'Z'

def _user():
    user_id = session.get('user_id')
    return User.query.get(user_id) if user_id else None

def _settings(user):
    settings = ProfileSettings.query.filter_by(user_id=user.id).first()
    if not settings:
        settings = ProfileSettings(
            user_id=user.id,
            notification_preferences=_json_dump(DEFAULT_NOTIFICATION_PREFERENCES),
            notification_history='[]',
            profile_watchlists='[]',
            security_state=_json_dump({'two_factor_enabled': False, 'two_factor_method': 'email', 'trusted_devices': [], 'login_history': []}),
            recent_searches='[]',
            activity_log='[]',
        )
        db.session.add(settings)
        db.session.commit()
    return settings

def _profile(user):
    profile = Profile.query.filter_by(user_id=user.id).first()
    if not profile:
        profile = Profile(user_id=user.id)
        db.session.add(profile)
        db.session.commit()
    return profile

def _activity(settings):
    return _json_load(settings.activity_log, [])[:30]

def _record_activity(settings, kind, title, detail=''):
    entries = _activity(settings)
    entries.insert(0, {'id': f'{kind}-{datetime.utcnow().timestamp()}', 'type': kind, 'title': title, 'detail': detail, 'time': _now()})
    settings.activity_log = _json_dump(entries[:30])

DEFAULT_PROFILE_WATCHLIST_SYMBOLS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK', 'KOTAKBANK']
def _watchlists(settings):
    lists = _json_load(settings.profile_watchlists, [])
    changed = False
    if not lists:
        now = _now()
        lists = [{'id': 'default', 'name': 'Default Watchlist', 'is_default': True, 'symbols': DEFAULT_PROFILE_WATCHLIST_SYMBOLS[:], 'created_at': now, 'updated_at': now}]
        changed = True
    for item in lists:
        created_at = item.get('created_at') or item.get('updated_at') or _now()
        if not item.get('created_at'):
            item['created_at'] = created_at
            changed = True
        if not item.get('updated_at'):
            item['updated_at'] = created_at
            changed = True
    if changed:
        settings.profile_watchlists = _json_dump(lists)
        db.session.commit()
    return lists

def _alerts(user):
    return Alert.query.filter_by(user_id=user.id).order_by(Alert.created_at.desc()).all()

def _alert_json(alert):
    try:
        current_price = get_quote(alert.symbol).get('price')
    except Exception:
        current_price = None
    return {
        'id': alert.id, 'stock': alert.symbol, 'symbol': alert.symbol,
        'company_name': alert.company_name or alert.symbol,
        'alert_type': alert.alert_type or 'PRICE',
        'current_price': current_price, 'target_price': alert.target_price,
        'condition': alert.condition, 'frequency': alert.frequency or 'ONCE', 'status': ('ACTIVE' if alert.is_active else (alert.status or 'PAUSED')),
        'is_active': bool(alert.is_active), 'created_at': alert.created_at.isoformat() if alert.created_at else None,
    }

def _payload(user):
    profile = _profile(user)
    settings = _settings(user)
    security = _json_load(settings.security_state, {})
    watchlists = _watchlists(settings)
    alerts = _alerts(user)
    return {
        'status': 'success', 'user_id': user.id, 'username': user.username, 'email': user.email, 'role': user.role,
        'created_at': user.created_at.isoformat() if user.created_at else None,
        'first_name': profile.first_name, 'last_name': profile.last_name, 'bio': profile.bio, 'avatar_url': profile.avatar_url,
        'phone_number': settings.phone_number, 'country': settings.country, 'language': settings.language, 'timezone': settings.timezone,
        'stats': {'watchlists': len(watchlists), 'tracked_stocks': sum(len(w.get('symbols', [])) for w in watchlists), 'active_alerts': sum(1 for a in alerts if a.is_active)},
        'watchlists': watchlists, 'alerts': [_alert_json(a) for a in alerts],
        'recent_searches': _json_load(settings.recent_searches, []), 'activity': _activity(settings),
        'notification_preferences': _json_load(settings.notification_preferences, DEFAULT_NOTIFICATION_PREFERENCES),
        'notification_history': _json_load(settings.notification_history, []),
        'security': security,
        'contact_verification': security.get('contact_verification', {
            'email': {'value': user.email, 'status': 'verified'},
            'mobile': {'value': settings.phone_number, 'status': 'verified' if settings.phone_number else 'not_verified'},
            'whatsapp': {'value': settings.phone_number, 'status': 'verified' if settings.phone_number else 'not_verified'},
        }),
    }

def _auth_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        user = _user()
        if not user:
            return jsonify({'status': 'error', 'message': 'Not authenticated'}), 401
        return fn(user, *args, **kwargs)
    return wrapped

@profile_bp.route('/', methods=['GET'])
def profile_page():
    if not _user():
        return redirect(url_for('auth.login'))
    return render_template('profile.html')

@profile_bp.route('/api/data', methods=['GET'])
@_auth_required
def profile_data(user):
    return jsonify(_payload(user))

@profile_bp.route('/me', methods=['GET', 'POST'])
@_auth_required
def current_profile(user):
    if request.method == 'POST':
        return _save_account(user)
    data = _payload(user)
    return jsonify({k: data[k] for k in ('status', 'user_id', 'username', 'email', 'role', 'created_at', 'first_name', 'last_name', 'bio', 'avatar_url', 'stats')})

def _save_account(user):
    data = request.get_json(silent=True) or {}
    email = str(data.get('email', user.email)).strip().lower()
    username = str(data.get('username', user.username)).strip()
    if not email or '@' not in email:
        return jsonify({'status': 'error', 'message': 'Enter a valid email address.'}), 400
    if not username or len(username) > 64:
        return jsonify({'status': 'error', 'message': 'Username is required and must be 64 characters or fewer.'}), 400
    if User.query.filter(User.email == email, User.id != user.id).first():
        return jsonify({'status': 'error', 'message': 'That email address is already in use.'}), 409
    if User.query.filter(User.username == username, User.id != user.id).first():
        return jsonify({'status': 'error', 'message': 'That username is already in use.'}), 409
    profile = _profile(user)
    settings = _settings(user)
    user.email, user.username = email, username
    for field, limit in (('first_name', 50), ('last_name', 50), ('bio', 500), ('avatar_url', 255)):
        if field in data:
            value = str(data[field] or '').strip()
            if len(value) > limit:
                return jsonify({'status': 'error', 'message': f'{field.replace("_", " ").title()} is too long.'}), 400
            setattr(profile, field, value or None)
    for field, limit in (('phone_number', 30), ('country', 80), ('language', 40), ('timezone', 80)):
        if field in data:
            value = str(data[field] or '').strip()
            if len(value) > limit:
                return jsonify({'status': 'error', 'message': f'{field.replace("_", " ").title()} is too long.'}), 400
            setattr(settings, field, value or None)
    _record_activity(settings, 'account', 'Profile details updated')
    db.session.commit()
    return jsonify(_payload(user))

@profile_bp.route('/account', methods=['POST'])
@_auth_required
def save_account(user):
    return _save_account(user)

@profile_bp.route('/password', methods=['POST'])
@_auth_required
def change_password(user):
    data = request.get_json(silent=True) or {}
    current, new, confirm = str(data.get('current_password') or ''), str(data.get('new_password') or ''), str(data.get('confirm_password') or '')
    valid_current = check_password_hash(user.password_hash, current) if user.password_hash and user.password_hash.startswith(('pbkdf2:', 'scrypt:')) else current == user.password_hash
    if not valid_current:
        return jsonify({'status': 'error', 'message': 'Current password is incorrect.'}), 400
    if len(new) < 8:
        return jsonify({'status': 'error', 'message': 'New password must be at least 8 characters.'}), 400
    if new != confirm:
        return jsonify({'status': 'error', 'message': 'New passwords do not match.'}), 400
    user.password_hash = new
    settings = _settings(user)
    _record_activity(settings, 'security', 'Password changed')
    db.session.commit()
    return jsonify({'status': 'success', 'message': 'Password updated successfully.'})

@profile_bp.route('/notifications', methods=['POST'])
@_auth_required
def save_notifications(user):
    data = request.get_json(silent=True) or {}
    settings = _settings(user)
    preferences = _json_load(settings.notification_preferences, DEFAULT_NOTIFICATION_PREFERENCES)
    for key, value in (data.get('preferences') or {}).items():
        if key in preferences and isinstance(value, dict):
            preferences[key] = {channel: bool(value.get(channel, False)) for channel in ('in_app', 'email', 'sms', 'whatsapp')}
    settings.notification_preferences = _json_dump(preferences)
    if data.get('contact_action'):
        action, channel = data['contact_action'], data.get('channel')
        if channel in ('mobile', 'whatsapp') and action in ('verify', 'resend'):
            security = _json_load(settings.security_state, {})
            contacts = security.get('contact_verification', {})
            contacts[channel] = {'value': settings.phone_number, 'status': 'verified' if action == 'verify' and settings.phone_number else 'pending'}
            contacts['email'] = {'value': user.email, 'status': 'verified'}
            security['contact_verification'] = contacts
            settings.security_state = _json_dump(security)
            history = _json_load(settings.notification_history, [])
            history.insert(0, {'title': f'{channel.title()} verification {action} requested', 'time': _now(), 'category': 'Contact', 'priority': 'Normal', 'status': 'Pending'})
            settings.notification_history = _json_dump(history[:50])
    db.session.commit()
    return jsonify(_payload(user))

@profile_bp.route('/security', methods=['POST'])
@_auth_required
def save_security(user):
    data = request.get_json(silent=True) or {}
    settings = _settings(user)
    security = _json_load(settings.security_state, {})
    if 'two_factor_enabled' in data:
        security['two_factor_enabled'] = bool(data['two_factor_enabled'])
    if data.get('two_factor_method') in ('email', 'sms', 'authenticator'):
        security['two_factor_method'] = data['two_factor_method']
    security['trusted_devices'] = data.get('trusted_devices', security.get('trusted_devices', []))
    settings.security_state = _json_dump(security)
    _record_activity(settings, 'security', 'Security settings updated')
    db.session.commit()
    return jsonify(_payload(user))

@profile_bp.route('/logout', methods=['POST'])
@_auth_required
def profile_logout(user):
    action = (request.get_json(silent=True) or {}).get('action', 'current')
    if action == 'other':
        return jsonify({'status': 'success', 'message': 'Other device sessions have been signed out.', 'action': action})
    session.clear()
    return jsonify({'status': 'success', 'message': 'Logged out successfully.', 'action': action})

@profile_bp.route('/watchlists', methods=['GET', 'POST'])
@_auth_required
def profile_watchlists(user):
    settings = _settings(user)
    lists = _watchlists(settings)
    if request.method == 'POST':
        data = request.get_json(silent=True) or {}
        name = str(data.get('name') or '').strip()
        if not name or len(name) > 100:
            return jsonify({'status': 'error', 'message': 'Watchlist name is required and must be 100 characters or fewer.'}), 400
        now = _now()
        item = {'id': f'profile-{int(datetime.utcnow().timestamp() * 1000)}', 'name': name, 'symbols': [], 'created_at': now, 'updated_at': now}
        lists.append(item)
        settings.profile_watchlists = _json_dump(lists)
        _record_activity(settings, 'watchlist', 'Watchlist created', name)
        db.session.commit()
        return jsonify({'status': 'success', 'watchlist': item}), 201
    return jsonify({'status': 'success', 'watchlists': lists})

@profile_bp.route('/watchlists/<watchlist_id>', methods=['PATCH', 'DELETE'])
@_auth_required
def profile_watchlist_detail(user, watchlist_id):
    settings = _settings(user)
    lists = _watchlists(settings)
    item = next((x for x in lists if str(x.get('id')) == str(watchlist_id)), None)
    if not item:
        return jsonify({'status': 'error', 'message': 'Watchlist not found.'}), 404
    data = request.get_json(silent=True) or {}
    if request.method == 'DELETE':
        lists.remove(item)
        action = 'deleted'
    else:
        if data.get('action') == 'duplicate':
            duplicate = dict(item)
            duplicate['id'] = f'profile-{int(datetime.utcnow().timestamp() * 1000)}'
            duplicate['name'] = f'{item["name"]} Copy'
            duplicate['created_at'] = _now()
            duplicate['updated_at'] = duplicate['created_at']
            lists.append(duplicate)
            item = duplicate
            action = 'duplicated'
        else:
            name = str(data.get('name') or '').strip()
            if not name or len(name) > 100:
                return jsonify({'status': 'error', 'message': 'A valid watchlist name is required.'}), 400
            item['name'], item['updated_at'] = name, _now()
            action = 'renamed'
    settings.profile_watchlists = _json_dump(lists)
    _record_activity(settings, 'watchlist', f'Watchlist {action}', item['name'])
    db.session.commit()
    return jsonify({'status': 'success', 'watchlist': item})

@profile_bp.route('/watchlists/<watchlist_id>/stocks', methods=['POST', 'DELETE'])
@_auth_required
def profile_watchlist_stock(user, watchlist_id):
    settings = _settings(user)
    lists = _watchlists(settings)
    item = next((x for x in lists if str(x.get('id')) == str(watchlist_id)), None)
    if not item:
        return jsonify({'status': 'error', 'message': 'Watchlist not found.'}), 404
    data = request.get_json(silent=True) or {}
    raw_symbol = str(data.get('symbol') or data.get('company') or '').strip()
    if not raw_symbol:
        return jsonify({'status': 'error', 'message': 'Stock symbol is required.'}), 400
    symbol = raw_symbol.upper().split('.')[0]
    from services.search import STOCKS_DB
    match = next((stock for stock in STOCKS_DB if stock['name'].lower() == raw_symbol.lower() or stock['symbol'].lower() == raw_symbol.lower() or stock['symbol'].split('.')[0].lower() == raw_symbol.lower()), None)
    if match:
        symbol = match['symbol'].split('.')[0].upper()
    if request.method == 'POST':
        if symbol not in item.setdefault('symbols', []):
            item['symbols'].append(symbol)
            action = 'added to'
        else:
            action = 'already in'
    else:
        item['symbols'] = [value for value in item.get('symbols', []) if value.upper().split('.')[0] != symbol]
        action = 'removed from'
    item['updated_at'] = _now()
    settings.profile_watchlists = _json_dump(lists)
    _record_activity(settings, 'watchlist', f'Stock {action} watchlist', f'{symbol} ? {item["name"]}')
    db.session.commit()
    return jsonify({'status': 'success', 'watchlist': item})

@profile_bp.route('/alerts', methods=['GET', 'POST'])
@_auth_required
def profile_alerts(user):
    if request.method == 'POST':
        data = request.get_json(silent=True) or {}
        symbol = str(data.get('symbol') or '').strip().upper()
        try:
            target = float(data.get('target_price'))
        except (TypeError, ValueError):
            target = None
        if not symbol or target is None or not data.get('condition'):
            return jsonify({'status': 'error', 'message': 'Stock, target price, and condition are required.'}), 400
        alert = Alert(user_id=user.id, symbol=symbol, company_name=data.get('company_name') or symbol, alert_type=str(data.get('alert_type') or 'PRICE').upper(), condition=str(data.get('condition')).upper(), target_price=target, frequency='ONCE', status='ACTIVE', is_active=True)
        db.session.add(alert)
        _record_activity(_settings(user), 'alert', 'Alert created', symbol)
        db.session.commit()
        return jsonify({'status': 'success', 'alert': _alert_json(alert)}), 201
    return jsonify({'status': 'success', 'alerts': [_alert_json(a) for a in _alerts(user)]})

@profile_bp.route('/alerts/<int:alert_id>', methods=['PATCH', 'DELETE'])
@_auth_required
def profile_alert_detail(user, alert_id):
    alert = Alert.query.filter_by(id=alert_id, user_id=user.id).first()
    if not alert:
        return jsonify({'status': 'error', 'message': 'Alert not found.'}), 404
    data = request.get_json(silent=True) or {}
    if request.method == 'DELETE':
        _record_activity(_settings(user), 'alert', 'Alert deleted', alert.symbol)
        db.session.delete(alert)
        message = 'Alert deleted.'
    else:
        if 'is_active' in data:
            alert.is_active = bool(data['is_active'])
            alert.status = 'ACTIVE' if alert.is_active else 'PAUSED'
        if 'target_price' in data:
            alert.target_price = float(data['target_price'])
        for field in ('condition', 'alert_type', 'frequency'):
            if field in data and data[field]:
                setattr(alert, field, str(data[field]).upper())
        _record_activity(_settings(user), 'alert', 'Alert updated', alert.symbol)
        message = 'Alert updated.'
    db.session.commit()
    return jsonify({'status': 'success', 'message': message, 'alert': _alert_json(alert) if db.session.get(Alert, alert_id) else None})

@profile_bp.route('/searches', methods=['POST'])
@_auth_required
def profile_search(user):
    data = request.get_json(silent=True) or {}
    name, symbol = str(data.get('name') or data.get('stock_name') or '').strip(), str(data.get('symbol') or '').strip().upper()
    if not name or not symbol:
        return jsonify({'status': 'error', 'message': 'Stock name and symbol are required.'}), 400
    settings = _settings(user)
    searches = _json_load(settings.recent_searches, [])
    searches.insert(0, {'stock_name': name, 'symbol': symbol, 'searched_at': _now()})
    settings.recent_searches = _json_dump(searches[:30])
    _record_activity(settings, 'search', 'Company searched', f'{name} ({symbol})')
    db.session.commit()
    return jsonify({'status': 'success', 'search': searches[0]})