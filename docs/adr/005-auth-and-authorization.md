# ADR 005 · Authentication, sessions and authorization

Status: accepted for Phase 6.

## Authentication

- Email and password. Passwords hashed with Argon2id (`argon2-cffi` defaults); 10 to 128 characters; no composition rules, the hash cost is the control. Emails are lowercased and unique.
- Login creates a 256-bit random opaque session token. Only its SHA-256 is stored. The token is returned in an `HttpOnly`, `SameSite=Lax`, `Secure` (configurable for local HTTP) cookie, and also accepted as `Authorization: Bearer` for tests and tooling.
- Sessions have an absolute expiry (default 12 h) and an idle expiry (default 2 h) refreshed at most once per minute. Logout and password change revoke sessions. Expiry is evaluated by the database clock path in code that tests can inject.
- Login failures use one generic message and a constant-work path (a dummy hash is verified for unknown emails). Per-IP and per-email rate limits, and per-email lockout backoff, apply to login and registration.
- State-changing cookie requests require a matching `X-Requested-With: archflow` header, a CSRF defence suitable for a JSON-only API.

## Authorization

Roles per project: `owner`, `editor`, `viewer`. Workspace membership grants nothing by itself beyond listing the workspace; project access requires a `project_members` row.

| Action                                          | viewer | editor | owner |
| ----------------------------------------------- | :----: | :----: | :---: |
| Read project, versions, archives, live document |   ✓    |   ✓    |   ✓   |
| Edit live document, create versions, archive    |        |   ✓    |   ✓   |
| Manage members, rename, delete                  |        |        |   ✓   |

Rules: a project always keeps at least one owner. Non-members receive 404 (not 403) so identifiers are not enumerable. Authorization is a single function `require_role(project_id, min_role)` used by every route; it checks membership at request time with no cached role.

## WebSocket

The browser first calls `POST /v1/projects/{id}/collab-ticket` (needs an editor or viewer role). The ticket is random, single use, 60 s, stored hashed, and bound to user, project and session. The WebSocket connects with the ticket in the first message (not in the URL, so it stays out of logs). The collab service redeems it through the internal API, receives the role and session expiry, and enforces: viewers' document updates are rejected and the socket is closed with a policy code; the service re-checks every open connection against the API on a short interval (default 5 s), so a revoked membership, role downgrade or expired session ends or downgrades the connection within that bound. Reconnection needs a new ticket, so it always re-authorizes.

## Audit

`audit_events` records register, login success and failure, logout, membership changes, project and version creation, archive creation, ticket redemption, denied actions and quota rejections, with actor, subject, outcome and request metadata but no secrets.
