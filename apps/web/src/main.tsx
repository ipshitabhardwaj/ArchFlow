import { createRoot } from "react-dom/client";
import { lazy, Suspense } from "react";
import "./studio.css";
import "./redesign.css";
import { applyTheme, initialTheme } from "./theme";

applyTheme(initialTheme(), false);
const Serial = lazy(() => import("./Studio"));
const Graph = lazy(() =>
  import("./GraphStudio").then((m) => ({ default: m.GraphStudio })),
);
const Collab = lazy(() =>
  import("./collab/Shell").then((m) => ({ default: m.CollabApp })),
);
const Lab = lazy(() => import("./lab/Lab"));
const Flow = lazy(() =>
  import("@xyflow/react").then((m) => ({ default: m.ReactFlowProvider })),
);
createRoot(document.getElementById("root")!).render(
  <Suspense fallback="Opening ArchFlow…">
    {new URLSearchParams(location.search).has("collab") ? (
      <Collab />
    ) : new URLSearchParams(location.search).has("lab") ? (
      <Lab />
    ) : (
      <Flow>{location.search === "?distributed" ? <Graph /> : <Serial />}</Flow>
    )}
  </Suspense>,
);
