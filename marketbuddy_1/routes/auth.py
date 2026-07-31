from flask import Blueprint, render_template, request, jsonify, session
from models import db, User, Profile

auth_bp = Blueprint('auth', __name__, url_prefix='/auth')

@auth_bp.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        data = request.form or request.get_json() or {}
        email = data.get('email')
        password = data.get('password')
        user = User.query.filter_by(email=email).first()
        if user:
            session["user_id"] = user.id
            return jsonify({"status": "success", "message": "Logged in successfully", "user_id": user.id, "email": user.email, "username": user.username})
        return jsonify({"status": "error", "message": "Invalid email or password"}), 401
    return render_template('index.html')

@auth_bp.route('/register', methods=['GET', 'POST'])
def register():
    if request.method == 'POST':
        data = request.form or request.get_json() or {}
        email = data.get('email')
        username = data.get('username', email.split('@')[0] if email else 'user')
        password = data.get('password')
        
        if User.query.filter_by(email=email).first():
            return jsonify({"status": "error", "message": "Email already exists"}), 400
            
        new_user = User(email=email, username=username, password_hash=password)
        db.session.add(new_user)
        db.session.commit()
        session["user_id"] = new_user.id
        return jsonify({"status": "success", "message": "Account created successfully", "user_id": new_user.id, "email": new_user.email, "username": new_user.username})
    return render_template('index.html')

@auth_bp.route('/logout')
def logout():
    session.pop("user_id", None)
    return jsonify({"status": "success", "message": "Logged out"})



