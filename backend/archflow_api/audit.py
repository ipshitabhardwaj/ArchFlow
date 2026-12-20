import uuid

from sqlalchemy.orm import Session as Db

from . import timeutil
from .models import AuditEvent


def record(
    db: Db,
    action: str,
    outcome: str = "ok",
    *,
    actor: uuid.UUID | None = None,
    workspace: uuid.UUID | None = None,
    project: uuid.UUID | None = None,
    subject: str = "",
    detail: dict | None = None,
    commit: bool = False,
) -> None:
    db.add(
        AuditEvent(
            at=timeutil.now(), actor_id=actor, action=action, outcome=outcome,
            workspace_id=workspace, project_id=project, subject=subject[:80], detail=detail or {},
        )
    )
    if commit:
        db.commit()
