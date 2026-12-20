import uuid

from sqlalchemy import text

from archflow_api import db, timeutil
from tests.conftest import PASSWORD, Api, make_user


def test_register_login_me_and_hashed_storage(app):
    u = make_user(app)
    me = u.get("/v1/auth/me")
    assert me.status_code == 200 and me.json()["email"] == u.email
    with db.engine().connect() as c:
        h = c.execute(text("select password_hash from users where email=:e"), {"e": u.email}).scalar()
        assert h.startswith("$argon2id$") and PASSWORD not in h
        stored = c.execute(text("select token_hash from sessions where user_id=:i"), {"i": u.id}).scalars().all()
        assert u.token not in stored and all(len(t) == 64 for t in stored)


def test_cookie_attributes(app):
    api = Api(app)
    email = f"c-{uuid.uuid4().hex[:8]}@example.com"
    api.post("/v1/auth/register", {"email": email, "password": PASSWORD, "display_name": "c"})
    r = api.post("/v1/auth/login", {"email": email, "password": PASSWORD})
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    assert "x-session-token" not in r.headers  # token is not exposed to scripts by default


def test_generic_login_failure_and_duplicate_email(app):
    u = make_user(app)
    anon = Api(app)
    bad = anon.post("/v1/auth/login", {"email": u.email, "password": "wrong password!!"})
    unknown = anon.post("/v1/auth/login", {"email": "nobody@example.com", "password": "wrong password!!"})
    assert bad.status_code == unknown.status_code == 401 and bad.json() == unknown.json()
    dup = anon.post("/v1/auth/register", {"email": u.email, "password": PASSWORD, "display_name": "x"})
    assert dup.status_code == 409


def test_input_validation(app):
    a = Api(app)
    assert a.post("/v1/auth/register", {"email": "not-an-email", "password": PASSWORD, "display_name": "x"}).status_code == 422
    assert a.post("/v1/auth/register", {"email": "a@example.com", "password": "short", "display_name": "x"}).status_code == 422
    assert a.post("/v1/auth/register", {"email": "a@example.com", "password": PASSWORD, "display_name": "x", "admin": True}).status_code == 422


def test_logout_revokes_session(app):
    u = make_user(app)
    assert u.post("/v1/auth/logout").status_code == 204
    assert u.get("/v1/auth/me").status_code == 401
    bearer = Api(app, csrf=False)
    assert bearer.get("/v1/auth/me", headers={"authorization": f"Bearer {u.token}"}).status_code == 401


def test_absolute_expiry(app):
    u = make_user(app)
    timeutil.advance(12 * 3600 + 5)
    assert u.get("/v1/auth/me").status_code == 401


def test_idle_expiry_and_activity_extends(app):
    u = make_user(app)
    timeutil.advance(3600)
    assert u.get("/v1/auth/me").status_code == 200  # touches last_seen
    timeutil.advance(3600)
    assert u.get("/v1/auth/me").status_code == 200  # 1 h since last activity
    timeutil.advance(2 * 3600 + 10)
    assert u.get("/v1/auth/me").status_code == 401


def test_password_change_revokes_other_sessions(app):
    u = make_user(app)
    other = Api(app)
    other.post("/v1/auth/login", {"email": u.email, "password": PASSWORD})
    assert other.get("/v1/auth/me").status_code == 200
    r = u.post("/v1/auth/password", {"current": PASSWORD, "new": "another long passphrase"})
    assert r.status_code == 204
    assert other.get("/v1/auth/me").status_code == 401
    assert u.get("/v1/auth/me").status_code == 200
    assert u.post("/v1/auth/password", {"current": "wrong wrong wrong", "new": "yet another long one"}).status_code == 403


def test_login_rate_limit(app):
    u = make_user(app)
    anon = Api(app)
    # The limit is 10 attempts per email per minute; make_user already used one on its own login.
    codes = [anon.post("/v1/auth/login", {"email": u.email, "password": "nope nope nope"}).status_code for _ in range(12)]
    assert codes[:9] == [401] * 9 and set(codes[9:]) == {429}
    # even the correct password is refused while limited
    assert anon.post("/v1/auth/login", {"email": u.email, "password": PASSWORD}).status_code == 429


def test_cookie_requests_need_csrf_header_but_bearer_does_not(app):
    u = make_user(app)
    no_header = Api(app, csrf=False)
    no_header.c.cookies.update(u.c.cookies)
    r = no_header.post(f"/v1/workspaces", {"name": "x"})
    assert r.status_code == 403
    bearer = Api(app, csrf=False)
    r = bearer.post("/v1/workspaces", {"name": "x"}, headers={"authorization": f"Bearer {u.token}"})
    assert r.status_code == 201


def test_unauthenticated_requests_rejected(app):
    a = Api(app)
    for url in ("/v1/workspaces", "/v1/auth/me"):
        assert a.get(url).status_code == 401
    assert a.get("/v1/auth/me", headers={"authorization": "Bearer garbage"}).status_code == 401
