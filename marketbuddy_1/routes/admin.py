from flask import Blueprint, jsonify
from models import User

admin_bp = Blueprint('admin', __name__, url_prefix='/admin')

@admin_bp.route('/users')
def list_users():
    users = User.query.all()
    return jsonify({
        "status": "success",
        "users": [{"id": u.id, "email": u.email, "role": u.role} for u in users]
    })

@admin_bp.route('/stats')
def stats():
    user_count = User.query.count()
    return jsonify({
        "status": "success",
        "total_users": user_count
    })
