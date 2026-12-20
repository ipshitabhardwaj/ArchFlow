"""Service-to-service API for the collaboration service. Never exposed to browsers."""

import base64
import binascii
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session as Db

from .. import audit, timeutil
from ..config import Settings, get_settings
from ..db import get_db
from ..deps import internal_only, session_state
from ..models import AuditEvent, AuthSession, CollabTicket, Project, ProjectMember, ProjectVersion, User, YSnapshot, YUpdate
from ..schemas import B64, AuditIn, CheckIn, CompactIn, RedeemIn
from ..security import token_hash

router = APIRouter(prefix="/internal/v1", tags=["internal"], dependencies=[Depends(internal_only)])


def _decode(data: str, limit: int) -> bytes:
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "Invalid base64")
    if len(raw) > limit:
        raise HTTPException(413, "Update too large")
    return raw


def _live_project(db: Db, pid: uuid.UUID) -> Project:
    p = db.get(Project, pid)
    if p is None or p.deleted_at is not None:
        raise HTTPException(404, "Project not found")
    return p


@router.post("/collab/redeem")
def redeem(body: RedeemIn, db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    now = timeutil.now()
    row = db.execute(
        update(CollabTicket).where(CollabTicket.ticket_hash == token_hash(body.ticket), CollabTicket.used_at.is_(None),
                                   CollabTicket.expires_at > now).values(used_at=now)
        .returning(CollabTicket.user_id, CollabTicket.session_id, CollabTicket.project_id)
    ).first()
    db.commit()
    if row is None:
        raise HTTPException(401, "Invalid or expired ticket")
    user_id, session_id, project_id = row
    s = db.get(AuthSession, session_id)
    user = session_state(db, s, cfg, idle=False) if s else None
    m = db.get(ProjectMember, (project_id, user_id))
    project = db.get(Project, project_id)
    if user is None or m is None or project is None or project.deleted_at is not None:
        audit.record(db, "collab.redeem", "denied", actor=user_id, project=project_id, commit=True)
        raise HTTPException(403, "Access revoked")
    audit.record(db, "collab.redeem", actor=user_id, workspace=project.workspace_id, project=project_id, commit=True)
    return {"user_id": user_id, "display_name": user.display_name, "session_id": session_id, "project_id": project_id,
            "workspace_id": project.workspace_id, "role": m.role, "session_expires_at": s.expires_at}


@router.post("/collab/check")
def check(body: CheckIn, db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    s = db.get(AuthSession, body.session_id)
    user = session_state(db, s, cfg, idle=False) if s and s.user_id == body.user_id else None
    m = db.get(ProjectMember, (body.project_id, body.user_id))
    project = db.get(Project, body.project_id)
    ok = user is not None and m is not None and project is not None and project.deleted_at is None
    return {"active": ok, "role": m.role if ok else None}


@router.get("/projects/{project_id}/ydoc")
def load(project_id: uuid.UUID, db: Db = Depends(get_db)):
    _live_project(db, project_id)
    snap = db.get(YSnapshot, project_id)
    through = snap.through_seq if snap else 0
    updates = db.scalars(select(YUpdate).where(YUpdate.project_id == project_id, YUpdate.seq > through).order_by(YUpdate.seq)).all()
    return {"snapshot": base64.b64encode(snap.data).decode() if snap else None, "through_seq": through,
            "updates": [{"seq": u.seq, "data": base64.b64encode(u.data).decode()} for u in updates]}


@router.post("/projects/{project_id}/ydoc/updates", status_code=201)
def append(project_id: uuid.UUID, body: B64, db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    _live_project(db, project_id)
    raw = _decode(body.data, cfg.max_ydoc_bytes)
    u = YUpdate(project_id=project_id, data=raw, created_at=timeutil.now())
    db.add(u)
    db.commit()
    return {"seq": u.seq}


@router.post("/projects/{project_id}/ydoc/compact")
def compact(project_id: uuid.UUID, body: CompactIn, db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    _live_project(db, project_id)
    raw = _decode(body.data, cfg.max_ydoc_bytes)
    snap = db.get(YSnapshot, project_id)
    if snap and body.through_seq < snap.through_seq:
        raise HTTPException(409, "Snapshot would move backwards")
    if snap:
        snap.data, snap.through_seq, snap.updated_at = raw, body.through_seq, timeutil.now()
    else:
        db.add(YSnapshot(project_id=project_id, data=raw, through_seq=body.through_seq, updated_at=timeutil.now()))
    db.execute(delete(YUpdate).where(YUpdate.project_id == project_id, YUpdate.seq <= body.through_seq))
    db.commit()
    return {"through_seq": body.through_seq}


@router.get("/projects/{project_id}/head")
def head(project_id: uuid.UUID, db: Db = Depends(get_db)):
    """Head version used to seed a project's live document the first time it is opened."""
    p = _live_project(db, project_id)
    v = db.get(ProjectVersion, p.head_version_id) if p.head_version_id else None
    if v is None:
        return None
    return {"version_id": v.id, "kind": v.kind, "document": v.document, "editor": v.editor, "name": p.name}


@router.post("/audit", status_code=201)
def audit_event(body: AuditIn, db: Db = Depends(get_db)):
    p = db.get(Project, body.project_id)
    audit.record(db, body.action, body.outcome, actor=body.user_id, workspace=p.workspace_id if p else None,
                 project=body.project_id, subject=body.subject[:80], commit=True)
    return {}
