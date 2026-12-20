# Authentication and authorization

- Passwords: Argon2id. Sessions: opaque random token, stored hashed, delivered in an HttpOnly SameSite=Lax cookie. The
  token never appears in a response body.
- CSRF: every unsafe request must carry `X-Requested-With: archflow` (missing -> 403). CORS never allows `*`.
- Roles `owner`, `editor`, `viewer` are enforced server-side on every route. A non-member gets 404 (no existence leak),
  including for forged project ids and archives of another workspace.
- WebSocket: a single-use 60 s ticket (per-user rate limit, expired tickets purged) is sent in the first frame, never in
  the URL. Origin is checked; a missing Origin is allowed because the ticket is the credential.
- Live enforcement: the collab service re-checks authorization every 5 s. Revocation closes with 4440, role downgrades
  close with 4403; the client then clears its local replica and remounts so unauthorized offline edits are discarded
  and reconnect cannot restore access. Viewer writes are dropped server-side; disabled buttons are not the boundary.
- Production guard: both the API and the collab service refuse to start with weak/placeholder secrets, insecure cookies,
  `*` origins, non-https origins, or 0.0.0.0 without a trusted proxy flag.
- Rate limits are **process-local** (Compose pins one uvicorn worker). They are not distributed limits.
