# ArchFlow design exploration (isolated prototypes)

Four standalone HTML prototypes (A–C, then D after review feedback). They are **not** part of the production build (`design/` is not imported by any package, the
Vite app or Docker) and change nothing in the application. Open each `index.html` in a browser (double-click works; no server).

| Direction | Idea | Default | Accent |
| --- | --- | --- | --- |
| A, `directions/a-drafting-table` | Technical drawing: hairline schematic symbols, ruled canvas, spec-sheet inspector | light paper (dark available) | cobalt ink |
| B, `directions/b-instrument` | Hardware instrument: rack modules, segmented meters, transport bar, DAW-style tracks | light warm grey (dark available) | signal orange |
| C, `directions/c-ledger` | Observability-first: compact chips, semantic zoom, architecture diff, coordinated charts | dark graphite (light available) | verdigris |
| D, `directions/d-workstation` | Modern engineering workstation: C's workspace organisation with B's infrastructure visualisation. Custom glyphs (no letters), capacity indicators inside nodes, resizable/collapsible dock and inspector, app shell fits the viewport (explicit grid tracks, `minmax(0,1fr)`, no page scroll) | dark graphite, `?theme=light` or toggle | mint |

Each has a Light/Dark toggle, three run scenes, click-to-select components with a keyboard-accessible inspector, and honours
`prefers-reduced-motion` (A's sampled flow marks are not drawn then; B and C have no motion).

## Data honesty
`shared/data.json` is produced by running the real distributed engine on `scenario(12)` (seed 42, 5 s virtual): 100 req/s,
400 req/s, and 100 req/s with the `send` worker pool changed from 2 to 4 slots. Every number on screen comes from that file
(interval rates are differences of real counters sampled every 250 ms). **Single seed: no confidence intervals**, which the
prototypes say. Per-component figures are end-of-run values; the engine does not give per-component time series here, so none
are drawn. Presence avatars, the "draft since v3" state, the sync chip and the file tree are representative interface states,
not live collaboration. A's marks on links are labelled as sampled and are not requests.

D keys: `F` fit canvas, `]` toggle inspector, `\` toggle dock; drag the grips (or use arrow keys on them) to resize. Wheel/drag pans and zooms; compact nodes below ~0.6 zoom.

`previews/` holds rasterized renders of the architecture canvas (SVG to PNG), not browser screenshots; the full pages have not
been viewed in a real browser by the author of this change. That includes D, whose viewport-fit layout is therefore
unverified until you open it; it was only exercised in a DOM simulator (no script errors, no NaN/undefined text).

## Opening Direction D locally (Windows)
No server and no build are needed. From the repository root in CMD:
```
start "" "design\directions\d-workstation\index.html"
start "" "design\directions\d-workstation\index.html?theme=light"
```
The first opens the default dark theme, the second the light theme (`?theme=dark` also works; the toggle in the header
switches at any time). Use a normal-size desktop window, ideally 1440x900 and also 1280x720, then resize it and try the
checks below. The data comes from `design/shared/data.js` (loaded relatively), so open the file in place; copying
`index.html` elsewhere breaks the data link.

## Direction D review status
Reviewed by reading the code and by static checks only. **Not verified in a real browser by the author.**
- Checked statically: explicit grid tracks with `minmax(0,1fr)`, `height:100dvh`, `overflow:hidden` on `html,body`, minimum
  app size 640x420, narrow-window rules (avatars hidden under 1180 px, breadcrumb under 980 px), default panel sizes derived
  from the window height and width, resizable/collapsible dock and inspector with keyboard handles (arrow keys on the
  separators), tab arrow-key navigation, `role=tab`/`tabpanel`, visible `:focus-visible` outline, `prefers-reduced-motion`.
- Contrast computed from the theme variables (WCAG): body text 15 to 18:1 in both themes; muted text 5.5 to 7.6:1. The
  review found secondary text (`--dim`) at 2.7 to 4.1:1 and the light-theme accent and warning at 3.3 to 4.3:1, below 4.5:1.
  Fixed: `--dim` is now 4.3 to 5.8:1 across the three surfaces (the lowest is light-theme `--dim` on the sunken surface),
  the light accent 4.6 to 5.3:1 and the light warning 4.6 to 5.2:1.
- Exercised in a DOM simulator (jsdom): no script errors; tabs, panels, zoom, scene and theme switching, selecting all nodes;
  no NaN or undefined text. jsdom has no layout engine, so **overflow, clipping, panel sizing and real text widths are
  unverified**.
- Rendered the architecture canvas to PNG (cairosvg) in both themes: nodes do not overlap or clip in the three scenes.
  Those are canvas renders, not browser screenshots.

Please look for: any page scrollbar at 1280x720 and 1920x1080; the dock and inspector grips dragging smoothly and the
canvas never collapsing; node text not clipping at 100% zoom; compact nodes below about 60% zoom; light and dark parity;
Tab order reaching the grips, tabs and nodes.
