from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as Db

from .. import audit, timeutil
from ..config import Settings, get_settings
from ..db import get_db
from ..deps import COOKIE, Principal, principal
from ..models import AuthSession, User, Workspace, WorkspaceMember
from ..schemas import LoginIn, PasswordIn, RegisterIn, UserOut
from ..security import hash_password, limiter, new_token, token_hash, verify_password
from datetime import timedelta

router = APIRouter(prefix="/v1/auth", tags=["auth"])


def _ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.post("/register", status_code=201, response_model=UserOut)
def register(body: RegisterIn, request: Request, db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    if not limiter.allow("reg:" + _ip(request), cfg.register_per_minute):
        raise HTTPException(429, "Too many registrations")
    now = timeutil.now()
    user = User(email=body.email, display_name=body.display_name, password_hash=hash_password(body.password), created_at=now)
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Email already registered")
    ws = Workspace(name=f"{body.display_name}'s workspace", created_by=user.id, created_at=now)
    db.add(ws)
    db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="owner"))
    audit.record(db, "auth.register", actor=user.id, workspace=ws.id)
    db.commit()
    return user


@router.post("/login", response_model=UserOut)
def login(body: LoginIn, request: Request, response: Response, db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    if not (limiter.allow("login-ip:" + _ip(request), cfg.login_attempts_per_minute * 3)
            and limiter.allow("login:" + body.email, cfg.login_attempts_per_minute)):
        audit.record(db, "auth.login", "denied", subject="rate limited", commit=True)
        raise HTTPException(429, "Too many attempts, try again later")
    user = db.scalar(select(User).where(User.email == body.email))
    ok = verify_password(user.password_hash if user else None, body.password)
    if not ok or user is None or user.disabled:
        audit.record(db, "auth.login", "failed", actor=user.id if user else None, commit=True)
        raise HTTPException(401, "Invalid email or password")
    token = new_token()
    now = timeutil.now()
    db.add(AuthSession(user_id=user.id, token_hash=token_hash(token), created_at=now, last_seen_at=now,
                       expires_at=now + timedelta(seconds=cfg.session_ttl_s)))
    audit.record(db, "auth.login", actor=user.id)
    db.commit()
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=cfg.secure_cookies,
                        max_age=cfg.session_ttl_s, path="/")
    if request.headers.get("x-return-token") == "1":  # opt-in for tools and tests; browsers use the cookie only
        response.headers["X-Session-Token"] = token
    return user


@router.post("/logout", status_code=204)
def logout(response: Response, p: Principal = Depends(principal), db: Db = Depends(get_db)):
    p.session.revoked_at = timeutil.now()
    audit.record(db, "auth.logout", actor=p.user.id)
    db.commit()
    response.delete_cookie(COOKIE, path="/")


@router.get("/me", response_model=UserOut)
def me(p: Principal = Depends(principal)):
    return p.user


@router.post("/password", status_code=204)
def change_password(body: PasswordIn, p: Principal = Depends(principal), db: Db = Depends(get_db)):
    if not verify_password(p.user.password_hash, body.current):
        audit.record(db, "auth.password", "failed", actor=p.user.id, commit=True)
        raise HTTPException(403, "Current password is incorrect")
    p.user.password_hash = hash_password(body.new)
    now = timeutil.now()
    for s in db.scalars(select(AuthSession).where(AuthSession.user_id == p.user.id, AuthSession.revoked_at.is_(None),
                                                  AuthSession.id != p.session.id)):
        s.revoked_at = now
    audit.record(db, "auth.password", actor=p.user.id)
    db.commit()
