import base64
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete as sql_delete, func, select
from sqlalchemy.orm import Session as Db

from .. import audit, timeutil
from ..config import Settings, get_settings
from ..db import get_db
from ..deps import Access, project_access
from ..models import ExperimentArchive, Project, ProjectMember, ProjectVersion, User, WorkspaceMember, CollabTicket, AuditEvent
from ..schemas import ArchiveIn, MemberIn, NameIn, RoleIn, VersionIn
from ..security import content_hash, limiter, new_token, token_hash
from ..validation import bounded_json, validate_model
from datetime import timedelta

router = APIRouter(prefix="/v1/workspaces/{workspace_id}/projects/{project_id}", tags=["projects"])
viewer, editor, owner = project_access("viewer"), project_access("editor"), project_access("owner")


def _version_summary(v: ProjectVersion, head: uuid.UUID | None):
    return {"id": v.id, "number": v.number, "kind": v.kind, "message": v.message, "content_hash": v.content_hash,
            "created_by": v.created_by, "created_at": v.created_at, "is_head": v.id == head}


@router.get("")
def detail(a: Access = Depends(viewer), db: Db = Depends(get_db)):
    return {"id": a.project.id, "workspace_id": a.project.workspace_id, "name": a.project.name, "role": a.role,
            "head_version_id": a.project.head_version_id}


@router.patch("")
def rename(body: NameIn, a: Access = Depends(owner), db: Db = Depends(get_db)):
    a.project.name = body.name
    audit.record(db, "project.rename", actor=a.principal.user.id, workspace=a.project.workspace_id, project=a.project.id)
    db.commit()
    return {"id": a.project.id, "name": a.project.name}


@router.delete("", status_code=204)
def delete(a: Access = Depends(owner), db: Db = Depends(get_db)):
    a.project.deleted_at = timeutil.now()
    audit.record(db, "project.delete", actor=a.principal.user.id, workspace=a.project.workspace_id, project=a.project.id)
    db.commit()


# ---- members -------------------------------------------------------------------------------

def _owner_count(db: Db, pid: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(ProjectMember).where(
        ProjectMember.project_id == pid, ProjectMember.role == "owner"))


@router.get("/members")
def members(a: Access = Depends(viewer), db: Db = Depends(get_db)):
    rows = db.execute(select(ProjectMember, User).join(User, User.id == ProjectMember.user_id)
                      .where(ProjectMember.project_id == a.project.id).order_by(ProjectMember.added_at)).all()
    return [{"user_id": m.user_id, "email": u.email, "display_name": u.display_name, "role": m.role} for m, u in rows]


@router.post("/members", status_code=201)
def add_member(body: MemberIn, a: Access = Depends(owner), db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    target = db.scalar(select(User).where(User.email == body.email, User.disabled.is_(False)))
    if target is None:
        raise HTTPException(404, "No account with that email")
    if db.get(ProjectMember, (a.project.id, target.id)):
        raise HTTPException(409, "Already a member")
    count = db.scalar(select(func.count()).select_from(ProjectMember).where(ProjectMember.project_id == a.project.id))
    if count >= cfg.max_members_per_project:
        raise HTTPException(409, "Member quota reached")
    if db.get(WorkspaceMember, (a.project.workspace_id, target.id)) is None:
        db.add(WorkspaceMember(workspace_id=a.project.workspace_id, user_id=target.id, role="guest"))
    db.add(ProjectMember(project_id=a.project.id, user_id=target.id, role=body.role,
                         added_by=a.principal.user.id, added_at=timeutil.now()))
    audit.record(db, "member.add", actor=a.principal.user.id, workspace=a.project.workspace_id, project=a.project.id,
                 subject=str(target.id), detail={"role": body.role})
    db.commit()
    return {"user_id": target.id, "role": body.role}


@router.patch("/members/{user_id}")
def set_role(user_id: uuid.UUID, body: RoleIn, a: Access = Depends(owner), db: Db = Depends(get_db)):
    m = db.get(ProjectMember, (a.project.id, user_id))
    if m is None:
        raise HTTPException(404, "Member not found")
    if m.role == "owner" and body.role != "owner" and _owner_count(db, a.project.id) <= 1:
        raise HTTPException(409, "A project needs at least one owner")
    m.role = body.role
    audit.record(db, "member.role", actor=a.principal.user.id, workspace=a.project.workspace_id, project=a.project.id,
                 subject=str(user_id), detail={"role": body.role})
    db.commit()
    return {"user_id": user_id, "role": body.role}


@router.delete("/members/{user_id}", status_code=204)
def remove_member(user_id: uuid.UUID, a: Access = Depends(owner), db: Db = Depends(get_db)):
    m = db.get(ProjectMember, (a.project.id, user_id))
    if m is None:
        raise HTTPException(404, "Member not found")
    if m.role == "owner" and _owner_count(db, a.project.id) <= 1:
        raise HTTPException(409, "A project needs at least one owner")
    db.delete(m)
    audit.record(db, "member.remove", actor=a.principal.user.id, workspace=a.project.workspace_id,
                 project=a.project.id, subject=str(user_id))
    db.commit()


# ---- versions ------------------------------------------------------------------------------

@router.get("/versions")
def versions(a: Access = Depends(viewer), db: Db = Depends(get_db)):
    rows = db.scalars(select(ProjectVersion).where(ProjectVersion.project_id == a.project.id,
                      ProjectVersion.workspace_id == a.project.workspace_id).order_by(ProjectVersion.number.desc())).all()
    return [_version_summary(v, a.project.head_version_id) for v in rows]


@router.get("/versions/{version_id}")
def version(version_id: uuid.UUID, a: Access = Depends(viewer), db: Db = Depends(get_db)):
    v = db.scalar(select(ProjectVersion).where(ProjectVersion.id == version_id, ProjectVersion.project_id == a.project.id,
                                               ProjectVersion.workspace_id == a.project.workspace_id))
    if v is None:
        raise HTTPException(404, "Version not found")
    return {**_version_summary(v, a.project.head_version_id), "document": v.document, "editor": v.editor}


@router.post("/versions", status_code=201)
def create_version(body: VersionIn, a: Access = Depends(editor), db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    kind = validate_model(body.document)
    bounded_json(body.editor, 32768, "Editor metadata")
    project = db.scalar(select(Project).where(Project.id == a.project.id).with_for_update())  # serialize numbering
    count = db.scalar(select(func.count()).select_from(ProjectVersion).where(ProjectVersion.project_id == project.id))
    if count >= cfg.max_versions_per_project:
        audit.record(db, "version.create", "denied", actor=a.principal.user.id, project=project.id, subject="quota", commit=True)
        raise HTTPException(409, "Version quota reached")
    v = ProjectVersion(project_id=project.id, workspace_id=project.workspace_id, number=count + 1, kind=kind,
                       document=body.document, editor=body.editor, content_hash=content_hash(body.document),
                       message=body.message, created_by=a.principal.user.id, created_at=timeutil.now())
    db.add(v)
    db.flush()
    project.head_version_id = v.id
    audit.record(db, "version.create", actor=a.principal.user.id, workspace=project.workspace_id, project=project.id,
                 subject=str(v.id), detail={"number": v.number})
    db.commit()
    return _version_summary(v, v.id)


# ---- archives ------------------------------------------------------------------------------

def _archive_summary(r: ExperimentArchive, version: ProjectVersion, head: uuid.UUID | None):
    return {"id": r.id, "title": r.title, "kind": r.kind, "engine": r.engine, "seeds": r.seeds,
            "version_id": r.version_id, "version_number": version.number, "version_hash": version.content_hash,
            "revision_status": "current" if r.version_id == head else "superseded",
            "payload_bytes": r.payload_bytes, "content_hash": r.content_hash,
            "trust": r.trust, "manifest_bound": r.manifest_bound,
            "created_by": r.created_by, "created_at": r.created_at}


@router.get("/archives")
def archives(a: Access = Depends(viewer), db: Db = Depends(get_db)):
    rows = db.execute(select(ExperimentArchive, ProjectVersion).join(ProjectVersion, ProjectVersion.id == ExperimentArchive.version_id)
                      .where(ExperimentArchive.project_id == a.project.id, ExperimentArchive.workspace_id == a.project.workspace_id)
                      .order_by(ExperimentArchive.created_at.desc())).all()
    return [_archive_summary(r, v, a.project.head_version_id) for r, v in rows]


@router.get("/archives/{archive_id}")
def archive(archive_id: uuid.UUID, a: Access = Depends(viewer), db: Db = Depends(get_db)):
    row = db.execute(select(ExperimentArchive, ProjectVersion).join(ProjectVersion, ProjectVersion.id == ExperimentArchive.version_id)
                     .where(ExperimentArchive.id == archive_id, ExperimentArchive.project_id == a.project.id,
                            ExperimentArchive.workspace_id == a.project.workspace_id)).first()
    if row is None:
        raise HTTPException(404, "Archive not found")
    r, v = row
    return {**_archive_summary(r, v, a.project.head_version_id), "payload": r.payload}


@router.post("/archives", status_code=201)
def create_archive(body: ArchiveIn, a: Access = Depends(editor), db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    v = db.scalar(select(ProjectVersion).where(ProjectVersion.id == body.version_id, ProjectVersion.project_id == a.project.id,
                                               ProjectVersion.workspace_id == a.project.workspace_id))
    if v is None:
        raise HTTPException(404, "Version not found")
    size = bounded_json(body.payload, cfg.max_archive_bytes, "Archive payload")
    count = db.scalar(select(func.count()).select_from(ExperimentArchive).where(ExperimentArchive.project_id == a.project.id))
    if count >= cfg.max_archives_per_project:
        audit.record(db, "archive.create", "denied", actor=a.principal.user.id, project=a.project.id, subject="quota", commit=True)
        raise HTTPException(409, "Archive quota reached")
    manifest = body.payload.get("manifest")
    bound = isinstance(manifest, dict) and manifest == v.document
    r = ExperimentArchive(project_id=a.project.id, workspace_id=a.project.workspace_id, version_id=v.id, title=body.title,
                          kind=body.kind, engine=body.engine, seeds=body.seeds, payload=body.payload, payload_bytes=size,
                          trust="client-submitted", manifest_bound=bound,
                          content_hash=content_hash(body.payload), created_by=a.principal.user.id, created_at=timeutil.now())
    db.add(r)
    db.flush()
    audit.record(db, "archive.create", actor=a.principal.user.id, workspace=a.project.workspace_id, project=a.project.id,
                 subject=str(r.id), detail={"bytes": size})
    db.commit()
    return _archive_summary(r, v, a.project.head_version_id)


# ---- collaboration ticket and audit --------------------------------------------------------

@router.post("/collab-ticket", status_code=201)
def ticket(a: Access = Depends(viewer), db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    if not limiter.allow("ticket:" + str(a.principal.user.id), cfg.ticket_per_minute):
        audit.record(db, "collab.ticket", "denied", actor=a.principal.user.id, project=a.project.id, subject="rate limited", commit=True)
        raise HTTPException(429, "Too many connection attempts, slow down")
    # Tickets live 60 s; keep the table from growing without bound by purging long-expired rows.
    db.execute(sql_delete(CollabTicket).where(CollabTicket.expires_at < timeutil.now() - timedelta(hours=1)))
    raw = new_token()
    db.add(CollabTicket(ticket_hash=token_hash(raw), user_id=a.principal.user.id, session_id=a.principal.session.id,
                        project_id=a.project.id, expires_at=timeutil.now() + timedelta(seconds=cfg.ticket_ttl_s)))
    audit.record(db, "collab.ticket", actor=a.principal.user.id, workspace=a.project.workspace_id, project=a.project.id)
    db.commit()
    return {"ticket": raw, "expires_in": cfg.ticket_ttl_s, "role": a.role}


@router.get("/audit")
def audit_log(a: Access = Depends(owner), db: Db = Depends(get_db)):
    rows = db.scalars(select(AuditEvent).where(AuditEvent.project_id == a.project.id).order_by(AuditEvent.id.desc()).limit(200)).all()
    return [{"at": r.at, "actor_id": r.actor_id, "action": r.action, "outcome": r.outcome, "subject": r.subject, "detail": r.detail} for r in rows]
