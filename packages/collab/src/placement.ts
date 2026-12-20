/**
 * Placement of new components on the shared canvas.
 *
 * Found by the Windows browser run: two editors who each add a component to the same shared document compute the same
 * default position from the same state, so the components coincide and one intercepts pointer events meant for the other
 * (evidence: docs/collab/phase-6-report.md). Two rules fix this without any coordination between clients:
 *
 *  1. `placeNew` is collision-aware: a new component never lands on an occupied slot of the replica that creates it.
 *  2. `separateCoincident` is a pure function of the converged layout. Components whose stored positions are identical are
 *     given distinct display slots, ordered by id, so every replica shows the same result. It never moves a component that
 *     has a position of its own, and it is idempotent. A user who later drags a component stores an explicit position.
 *
 * Concurrent writes still converge by the ordinary CRDT rules; this module only decides what positions to write and show.
 */
import type { Pos } from "./bind.js";

export const STEP_X = 276;
export const STEP_Y = 204;
/** Approximate rendered size of a component, used only to decide whether two slots overlap. */
export const BOX_W = 240;
export const BOX_H = 180;

type P = { x: number; y: number };
const hits = (a: P, b: P) =>
  Math.abs(a.x - b.x) < BOX_W && Math.abs(a.y - b.y) < BOX_H;
const free = (at: P, others: readonly P[]) => !others.some((o) => hits(at, o));

/** Default position for a new component: right of everything, first free row of that column (0, +1, -1, +2, -2, ...). */
export function placeNew(layout: readonly P[]): P {
  const x0 = Math.max(-STEP_X, ...layout.map((p) => p.x)) + STEP_X;
  for (let col = 0; col < 10_000; col++) {
    const x = x0 + col * STEP_X;
    for (let k = 0; k < 2 * layout.length + 3; k++) {
      const row = k === 0 ? 0 : k % 2 ? (k + 1) / 2 : -k / 2;
      const at = { x, y: row * STEP_Y };
      if (free(at, layout)) return at;
    }
  }
  return { x: x0, y: 0 };
}

const ring = (r: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let cy = -r; cy <= r; cy++)
    for (let cx = -r; cx <= r; cx++)
      if (Math.max(Math.abs(cx), Math.abs(cy)) === r) out.push([cx, cy]);
  return out;
};

/** Distinct display slots for components stored at the same coordinates. Pure, deterministic, idempotent. */
export function separateCoincident(layout: readonly Pos[]): Pos[] {
  const groups = new Map<string, Pos[]>();
  for (const p of layout) {
    const k = Math.round(p.x) + "," + Math.round(p.y);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const movers = new Set<string>();
  for (const g of groups.values())
    if (g.length > 1)
      [...g]
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(1)
        .forEach((p) => movers.add(p.id));
  if (!movers.size) return layout.map((p) => ({ ...p }));
  const settled: Pos[] = layout.filter((p) => !movers.has(p.id));
  const moved = new Map<string, Pos>();
  for (const m of [...layout]
    .filter((p) => movers.has(p.id))
    .sort((a, b) => (a.id < b.id ? -1 : 1))) {
    let at: P | undefined;
    for (let r = 1; r < 200 && !at; r++)
      for (const [cx, cy] of ring(r)) {
        const c = { x: m.x + cx * STEP_X, y: m.y + cy * STEP_Y };
        if (free(c, settled)) {
          at = c;
          break;
        }
      }
    const p = { id: m.id, x: at?.x ?? m.x, y: at?.y ?? m.y };
    moved.set(m.id, p);
    settled.push(p);
  }
  return layout.map((p) => moved.get(p.id) ?? { ...p });
}
