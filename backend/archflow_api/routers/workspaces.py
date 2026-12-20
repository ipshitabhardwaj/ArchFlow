import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session as Db

from .. import audit, timeutil
from ..config import Settings, get_settings
from ..db import get_db
from ..deps import Principal, principal
from ..models import Project, ProjectMember, Workspace, WorkspaceMember
from ..schemas import NameIn, WorkspaceOut

router = APIRouter(prefix="/v1/workspaces", tags=["workspaces"])


@router.get("", response_model=list[WorkspaceOut])
def mine(p: Principal = Depends(principal), db: Db = Depends(get_db)):
    return db.scalars(
        select(Workspace).join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where(WorkspaceMember.user_id == p.user.id).order_by(Workspace.created_at)
    ).all()


@router.post("", status_code=201, response_model=WorkspaceOut)
def create(body: NameIn, p: Principal = Depends(principal), db: Db = Depends(get_db), cfg: Settings = Depends(get_settings)):
    owned = db.scalar(select(func.count()).select_from(WorkspaceMember).where(
        WorkspaceMember.user_id == p.user.id, WorkspaceMember.role == "owner"))
    if owned >= cfg.max_workspaces_per_user:
        audit.record(db, "workspace.create", "denied", actor=p.user.id, subject="quota", commit=True)
        raise HTTPException(409, "Workspace quota reached")
    ws = Workspace(name=body.name, created_by=p.user.id, created_at=timeutil.now())
    db.add(ws)
    db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user_id=p.user.id, role="owner"))
    audit.record(db, "workspace.create", actor=p.user.id, workspace=ws.id)
    db.commit()
    return ws


def _workspace_role(db: Db, wid: uuid.UUID, user_id: uuid.UUID) -> str:
    m = db.get(WorkspaceMember, (wid, user_id))
    if m is None:
        raise HTTPException(404, "Workspace not found")
    return m.role


@router.get("/{workspace_id}/projects")
def projects(workspace_id: uuid.UUID, p: Principal = Depends(principal), db: Db = Depends(get_db)):
    _workspace_role(db, workspace_id, p.user.id)
    rows = db.execute(
        select(Project, ProjectMember.role).join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(Project.workspace_id == workspace_id, Project.deleted_at.is_(None), ProjectMember.user_id == p.user.id)
        .order_by(Project.created_at)
    ).all()
    return [{"id": pr.id, "name": pr.name, "role": role, "head_version_id": pr.head_version_id,
             "created_at": pr.created_at} for pr, role in rows]


@router.post("/{workspace_id}/projects", status_code=201)
def create_project(workspace_id: uuid.UUID, body: NameIn, p: Principal = Depends(principal), db: Db = Depends(get_db),
                   cfg: Settings = Depends(get_settings)):
    if _workspace_role(db, workspace_id, p.user.id) != "owner":
        audit.record(db, "project.create", "denied", actor=p.user.id, workspace=workspace_id, commit=True)
        raise HTTPException(403, "Only workspace owners create projects")
    count = db.scalar(select(func.count()).select_from(Project).where(
        Project.workspace_id == workspace_id, Project.deleted_at.is_(None)))
    if count >= cfg.max_projects_per_workspace:
        audit.record(db, "project.create", "denied", actor=p.user.id, workspace=workspace_id, subject="quota", commit=True)
        raise HTTPException(409, "Project quota reached")
    now = timeutil.now()
    pr = Project(workspace_id=workspace_id, name=body.name, created_by=p.user.id, created_at=now)
    db.add(pr)
    db.flush()
    db.add(ProjectMember(project_id=pr.id, user_id=p.user.id, role="owner", added_by=p.user.id, added_at=now))
    audit.record(db, "project.create", actor=p.user.id, workspace=workspace_id, project=pr.id)
    db.commit()
    return {"id": pr.id, "name": pr.name, "role": "owner", "head_version_id": None, "created_at": pr.created_at}
