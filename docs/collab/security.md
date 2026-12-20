# Security review

Covered by tests: auth bypass and BOLA/cross-workspace (404), session handling, ticket single-use/replay/expiry/rate
limit/purge, WS origin, CSRF header, CORS, credential exposure (no token in bodies), oversized/malformed updates,
presence sanitization (server-asserted identity), concurrent permission changes, crash recovery, internal API hidden.

Defects found and fixed this phase: forged result accepted by `verifyArchive`; `nodeOrder`/`edgeOrder` growth on delete;
unlimited, never-purged tickets; dev config could run insecurely in production; internal API reachable via the public
proxy; unauthorized offline edits after downgrade.

Residual risks (accepted, documented): account enumeration via register 409 and owner add-member 404 (rate limited);
missing WS Origin allowed; whole-document clone per update (CPU cost); process-local rate limits; no distributed limiter;
no TLS termination in Compose (put a proxy in front); local dev defaults are not secure.
