import uuid
from datetime import timedelta

from sqlalchemy import func, select

from archflow_api import timeutil
from archflow_api.db import engine
from archflow_api.models import CollabTicket
from sqlalchemy.orm import Session
from tests.conftest import make_project, make_user


def test_ticket_issuance_is_rate_limited_per_user(app, monkeypatch):
    from archflow_api import config

    monkeypatch.setenv("ARCHFLOW_TICKET_PER_MINUTE", "5")
    config.get_settings.cache_clear()
    try:
        u = make_user(app)
        make_project(u)
        codes = [u.post(f"{u.base}/collab-ticket", {}).status_code for _ in range(7)]
        assert codes == [201] * 5 + [429] * 2
    finally:
        monkeypatch.delenv("ARCHFLOW_TICKET_PER_MINUTE")
        config.get_settings.cache_clear()


def test_long_expired_tickets_are_purged(app):
    u = make_user(app)
    make_project(u)
    ids = []
    with Session(engine()) as s:
        for n in range(3):
            row = CollabTicket(ticket_hash=f"old-{uuid.uuid4().hex}", user_id=u.id, session_id=_session(s, u),
                               project_id=u.project, expires_at=timeutil.now() - timedelta(hours=3))
            s.add(row)
        s.commit()
        old = s.scalar(select(func.count()).select_from(CollabTicket).where(CollabTicket.ticket_hash.like("old-%")))
    assert old >= 3
    assert u.post(f"{u.base}/collab-ticket", {}).status_code == 201
    with Session(engine()) as s:
        assert s.scalar(select(func.count()).select_from(CollabTicket).where(CollabTicket.ticket_hash.like("old-%"))) == 0


def _session(s, u):
    from archflow_api.models import AuthSession

    return s.scalar(select(AuthSession.id).where(AuthSession.user_id == u.id))
