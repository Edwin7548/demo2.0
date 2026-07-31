from datetime import datetime, timedelta
from flask import Blueprint, jsonify, request, session
from models import db, User, Alert, AlertHistory
from services.stock_lookup import lookup_stock_details
from services.market_data import get_quote

alerts_bp=Blueprint("alerts",__name__,url_prefix="/api/alerts")
def uid(data=None):
    x=(data or {}).get("user_id") or session.get('user_id') or request.args.get("user_id")
    if x:return int(x)
    u=User.query.first()
    if not u:u=User(username="demo",email="demo@marketbuddy.com",password_hash="demo");db.session.add(u);db.session.commit()
    return u.id
def value(a):
    q=get_quote(a.symbol); d=lookup_stock_details(a.symbol); k=a.alert_type or "PRICE"
    if k=="VOLUME":return float(str(q.get("volume",0)).replace(",",""))
    if k=="MARKET_CAP":return float(str(d.get("market_cap","0")).replace("Rs","").replace("Cr.","").replace(",","").strip() or 0)
    if k=="PE":return float(d.get("pe") or 0)
    if k=="PERCENT_CHANGE":return float(q.get("change_pct") or 0)
    return float(q.get("price") or 0)
def met(a,v):return (a.condition in ("ABOVE","PRICE_ABOVE","PERCENT_CHANGE_ABOVE") and v>=a.target_price) or (a.condition in ("BELOW","PRICE_BELOW","PERCENT_CHANGE_BELOW") and v<=a.target_price)
def evaluate(user_id):
    now=datetime.utcnow(); out=[]
    for a in (Alert.query.filter_by(user_id=user_id,is_active=True).all() if user_id is not None else Alert.query.filter_by(is_active=True).all()):
        if a.frequency=="ONCE" and a.last_triggered_at:continue
        if a.frequency=="DAILY" and a.last_triggered_at and now-a.last_triggered_at<timedelta(days=1):continue
        try:v=value(a)
        except Exception:continue
        condition_met=met(a,v)
        if not condition_met:
            a.last_condition_met=False
            continue
        if a.frequency=="CONTINUOUS" and a.last_condition_met:
            continue
        a.last_condition_met=True
        db.session.add(AlertHistory(alert_id=a.id,user_id=a.user_id,symbol=a.symbol,company_name=a.company_name,condition=a.condition,target_value=a.target_price,actual_value=v,status="TRIGGERED"));a.last_triggered_at=now
        if a.frequency=="ONCE":a.is_active=False;a.status="TRIGGERED"
        out.append(a)
    db.session.commit()
def ser(a):return {"id":a.id,"symbol":a.symbol,"company_name":a.company_name or a.symbol,"alert_type":a.alert_type or "PRICE","condition":a.condition,"target_value":a.target_price,"frequency":a.frequency,"status":a.status if a.is_active else ("TRIGGERED" if a.last_triggered_at else "INACTIVE"),"is_active":bool(a.is_active),"created_at":a.created_at.isoformat()}
@alerts_bp.route("",methods=["GET","POST"])
def alerts():
    if request.method=="POST":
        d=request.get_json() or {};symbol=str(d.get("symbol") or "").strip().upper()
        if not symbol or d.get("target_value") in (None,"") or not d.get("condition"):return jsonify(status="error",message="Company, condition and target value are required"),400
        owner_id=uid(d)
        info=lookup_stock_details(symbol);a=Alert(user_id=owner_id,symbol=symbol,company_name=d.get("company_name") or info.get("name"),alert_type=str(d.get("alert_type") or "PRICE").upper(),condition=str(d["condition"]).upper(),target_price=float(d["target_value"]),frequency=str(d.get("frequency") or "ONCE").upper(),status="ACTIVE" if d.get("is_active",True) else "INACTIVE",is_active=bool(d.get("is_active",True)));db.session.add(a);db.session.commit()
        from routes.profile import _record_activity, _settings
        owner=User.query.get(owner_id)
        if owner:
            _record_activity(_settings(owner), 'alert', 'Alert created', symbol); db.session.commit()
        evaluate(a.user_id);return jsonify(status="success",alert=ser(a)),201
    u=uid();evaluate(u);hs=AlertHistory.query.filter_by(user_id=u).order_by(AlertHistory.triggered_at.desc()).all();return jsonify(status="success",alerts=[ser(a) for a in Alert.query.filter_by(user_id=u).order_by(Alert.created_at.desc()).all()],history=[{"id":h.id,"company_name":h.company_name or h.symbol,"condition":h.condition,"target_value":h.target_value,"actual_value":h.actual_value,"status":h.status,"triggered_at":h.triggered_at.isoformat()} for h in hs])
@alerts_bp.route("/<int:alert_id>",methods=["PATCH","DELETE"])
def detail(alert_id):
    a=Alert.query.get_or_404(alert_id)
    if request.method=="DELETE":
        owner=User.query.get(a.user_id)
        if owner:
            from routes.profile import _record_activity, _settings
            _record_activity(_settings(owner), 'alert', 'Alert deleted', a.symbol)
        db.session.delete(a);db.session.commit();return jsonify(status="success")
    d=request.get_json() or {}
    if "is_active" in d:a.is_active=bool(d["is_active"]);a.status="ACTIVE" if a.is_active else "INACTIVE"
    if "target_value" in d:a.target_price=float(d["target_value"])
    for k in ("frequency","condition","alert_type"):
        if k in d:setattr(a,k,str(d[k]).upper())
    db.session.commit()
    owner=User.query.get(a.user_id)
    if owner:
        from routes.profile import _record_activity, _settings
        _record_activity(_settings(owner), 'alert', 'Alert updated', a.symbol); db.session.commit()
    return jsonify(status="success",alert=ser(a))
