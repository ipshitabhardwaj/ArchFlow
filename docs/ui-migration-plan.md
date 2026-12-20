# UI migration plan (Phase 7.5, Direction D)

Checkpoint before any redesign work: tag `checkpoint/pre-ui-redesign` (commit `1ce96c0`). Roll back with `git checkout checkpoint/pre-ui-redesign`.

## Principles

- Reskin in place in `apps/web`; no engine, contract, collab or backend changes. Every workflow and every browser-suite selector keeps working.
- One token system (`tokens.css`, dark and light, same token set, tested). No hex colours outside it (tested).
- Visual states come only from real engine data (utilization, slots, hit ratio, queue depth, breaker state, routes). Nothing is shown before a run exists.
- Legacy CSS that conflicted with the new styles was deleted rather than overridden, because lazy chunks load CSS after the entry CSS.

## Status by surface

| Surface                                                                                                                                                                | Status                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Tokens, themes (persisted, follows system), focus ring, wordmark, nav tabs                                                                                             | done                                                 |
| Distributed studio: node glyphs, meters, pips, routing split, port treatments, categorized library with filter, collapsible non-obstructing minimap, status in toolbar | done (static checks only)                            |
| Serial studio nodes, canvas colours, dock                                                                                                                              | restyled; structural polish pending                  |
| Experiments, designer, views, chaos, capacity (`lab/*`)                                                                                                                | recoloured through tokens; structural polish pending |
| Collab shell: login, projects, share, versions, archives                                                                                                               | shared header, brand, theme; page layouts pending    |
| Loading, empty, error, offline states                                                                                                                                  | inherit tokens; dedicated treatment pending          |

## Verification

Executed here: unit tests (252), typechecks, production build. Not executed here: any real-browser view (none is available in this sandbox), responsive and keyboard checks, the browser suite and Docker persistence. These run on Windows; see the final report for the commands.

Phase 6 closure criteria in `docs/ROADMAP.md` are unchanged.
