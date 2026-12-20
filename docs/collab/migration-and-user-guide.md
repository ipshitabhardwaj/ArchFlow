# Local to collaborative migration and user guide

Local projects stay in the browser (`archflow.graph.v2`). Collaboration is explicit and opt-in.

1. Open `/?collab`, register or sign in (session is restored on reload).
2. Pick or create a workspace, then create a project: from the example, or **from a local project** - this uploads a
   _copy_; the local original is never modified or deleted, and nothing is uploaded without that click.
3. Share (owner only): invite by email with role editor or viewer, change roles, remove members.
4. Status chip: `synced`, `offline` (edits kept locally, merged on reconnect), `unsynced changes`. Revision line:
   "Unsaved changes since vN" vs "At vN". **Save version** records a revision; History lists them.
5. **Archive result** stores a client-submitted experiment; Archives lists them with trust labels and Replay and verify.
6. Viewers are read-only. Losing access shows an access-lost screen.
   Distinctions: local project = browser only; collaborative project = server; unsynchronized = in your replica only;
   saved revision = version row; archive = immutable but client-submitted.
