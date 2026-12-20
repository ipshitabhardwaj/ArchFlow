# UI migration plan (Phase 7.5, Direction D)

Checkpoint before any redesign work: tag `checkpoint/pre-ui-redesign` (commit `1ce96c0`). Roll back with `git checkout checkpoint/pre-ui-redesign`.

## Principles

- Reskin in place in `apps/web`; no engine, contract, collab or backend changes. Every workflow and every browser-suite selector keeps working.
- One token system (`tokens.css`, dark and light, same token set, tested). No hex colours outside it (tested).
- Visual states come only from real engine data (utilization, slots, hit ratio, queue depth, breaker state, routes). Nothing is shown before a run exists.
- Legacy CSS that conflicted with the new styles was deleted rather than overridden, because lazy chunks load CSS after the entry CSS.

## Status by surface

| Surface | Status |
| --- | --- |
| Tokens, themes, focus ring, wordmark, nav | done |
| Shared workspace shell (`workspace.tsx`): header, toolbar, explorer, stage, inspector, results dock, status bar on explicit grid tracks; resizable (pointer and arrow keys, double-click resets), collapsible, sizes persisted | done for Serial, Distributed and Experiments Lab |
| Root causes fixed: forced `!important` minimap size in `studio.css`; global `button` padding stretching zoom controls; Lab nav `overflow:auto`; per-studio flex layouts | done |
| Compact nodes with real-data gauges (pips, meters, split, breaker state) | done |
| Inspector: aligned label/value rows, group headers, inline validation (already present), separated danger zone | done (CSS-driven; no capability removed) |
| Results dock: dense summary strip, tab bar | restyled; coordinated throughput/latency charts and a trace explorer redesign are NOT done |
| Serial studio dock keeps its own resize logic (`dockSelf`) | pending unification |
| Experiments Lab: explorer, tab toolbar, dense layout | restructured shell; per-tab content (comparison, sweeps, capacity, SLO, cost, resilience) not yet re-laid out |
| Sign-in (intro + form), projects (side panel + table, empty state), loading, error states | done |
| Version history, archives, share dialogs, offline/reconnect banner | not yet redesigned |

## Verification

Executed here: unit tests (252), typechecks, production build. Not executed here: any real-browser view (none is available in this sandbox), responsive and keyboard checks, the browser suite and Docker persistence. These run on Windows; see the final report for the commands.

Phase 6 closure criteria in `docs/ROADMAP.md` are unchanged.
