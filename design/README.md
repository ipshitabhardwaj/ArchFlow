# ArchFlow design exploration (isolated prototypes)

Three standalone HTML prototypes. They are **not** part of the production build (`design/` is not imported by any package, the
Vite app or Docker) and change nothing in the application. Open each `index.html` in a browser (double-click works; no server).

| Direction | Idea | Default | Accent |
| --- | --- | --- | --- |
| A, `directions/a-drafting-table` | Technical drawing: hairline schematic symbols, ruled canvas, spec-sheet inspector | light paper (dark available) | cobalt ink |
| B, `directions/b-instrument` | Hardware instrument: rack modules, segmented meters, transport bar, DAW-style tracks | light warm grey (dark available) | signal orange |
| C, `directions/c-ledger` | Observability-first: compact chips, semantic zoom, architecture diff, coordinated charts | dark graphite (light available) | verdigris |

Each has a Light/Dark toggle, three run scenes, click-to-select components with a keyboard-accessible inspector, and honours
`prefers-reduced-motion` (A's sampled flow marks are not drawn then; B and C have no motion).

## Data honesty
`shared/data.json` is produced by running the real distributed engine on `scenario(12)` (seed 42, 5 s virtual): 100 req/s,
400 req/s, and 100 req/s with the `send` worker pool changed from 2 to 4 slots. Every number on screen comes from that file
(interval rates are differences of real counters sampled every 250 ms). **Single seed: no confidence intervals**, which the
prototypes say. Per-component figures are end-of-run values; the engine does not give per-component time series here, so none
are drawn. Presence avatars, the "draft since v3" state, the sync chip and the file tree are representative interface states,
not live collaboration. A's marks on links are labelled as sampled and are not requests.

`previews/` holds rasterized renders of the architecture canvas (SVG to PNG), not browser screenshots; the full pages have not
been viewed in a real browser by the author of this change.
