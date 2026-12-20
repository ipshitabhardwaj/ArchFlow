import hmac
import uuid
from dataclasses import dataclass
from datetime import timedelta

from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session as Db

from . import audit, timeutil
from .config import Settings, get_settings
from .db import get_db
from .models import ROLES, AuthSession, Project, ProjectMember, User
from .security import token_hash

COOKIE = "archflow_session"
SAFE = {"GET", "HEAD", "OPTIONS"}


@dataclass
class Principal:
    user: User
    session: AuthSession
    via_cookie: bool


def session_state(db: Db, s: AuthSession, cfg: Settings, *, idle: bool = True) -> User | None:
    """Returns the user when the session is usable, else None. `idle=False` for long-lived sockets."""
    now = timeutil.now()
    if s.revoked_at is not None or s.expires_at <= now:
        return None
    if idle and s.last_seen_at + timedelta(seconds=cfg.session_idle_s) <= now:
        return None
    user = db.get(User, s.user_id)
    return None if user is None or user.disabled else user


def principal(request: Request, db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)) -> Principal:
    cookie = request.cookies.get(COOKIE)
    header = request.headers.get("authorization", "")
    bearer = header[7:] if header.lower().startswith("bearer ") else None
    token = bearer or cookie
    if not token:
        raise HTTPException(401, "Authentication required")
    s = db.scalar(select(AuthSession).where(AuthSession.token_hash == token_hash(token)))
    user = session_state(db, s, cfg) if s else None
    if s is None or user is None:
        raise HTTPException(401, "Authentication required")
    via_cookie = bearer is None
    if via_cookie and request.method not in SAFE and request.headers.get("x-requested-with") != "archflow":
        raise HTTPException(403, "Missing X-Requested-With header")
    now = timeutil.now()
    if now - s.last_seen_at > timedelta(seconds=60):
        s.last_seen_at = now
        db.commit()
    return Principal(user, s, via_cookie)


@dataclass
class Access:
    principal: Principal
    project: Project
    role: str


def _rank(role: str) -> int:
    return ROLES.index(role)


def project_access(min_role: str):
    def dep(
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        p: Principal = Depends(principal),
        db: Db = Depends(get_db),
    ) -> Access:
        project = db.get(Project, project_id)
        member = db.get(ProjectMember, (project_id, p.user.id)) if project else None
        # Mismatched workspace, deleted project and non-membership all look identical.
        if project is None or project.deleted_at is not None or project.workspace_id != workspace_id or member is None:
            audit.record(db, "project.access", "denied", actor=p.user.id, subject=str(project_id), commit=True)
            raise HTTPException(404, "Project not found")
        if _rank(member.role) < _rank(min_role):
            audit.record(
                db, "project.access", "denied", actor=p.user.id, workspace=workspace_id,
                project=project_id, subject=f"needs {min_role}", commit=True,
            )
            raise HTTPException(403, f"Requires {min_role} role")
        return Access(p, project, member.role)

    return dep


def internal_only(
    x_internal_secret: str = Header(default=""), cfg: Settings = Depends(get_settings)
) -> None:
    if not cfg.internal_secret:
        raise HTTPException(503, "Internal API disabled")
    if not hmac.compare_digest(x_internal_secret.encode(), cfg.internal_secret.encode()):
        raise HTTPException(403, "Forbidden")
