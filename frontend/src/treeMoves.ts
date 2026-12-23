/** What changed in the Agents tree from one drawing to the next, for the motion that tells it. No DOM, no React. */

import type { Session } from "./core";
import { sessionState } from "./model";
import { rowsOf, type TreeRow, type TreeView } from "./tree";

/** A session as the tree shows it: its state, and the session over it, which started it or, once it finished, got its result. */
export interface Station {
  state: string;
  over?: string;
}

export type Stations = ReadonlyMap<string, Station>;

/** A session that started, one that finished its work, or one that changed its state. */
export interface Move extends Station {
  kind: "start" | "end" | "turn";
  id: string;
}

/** Of a session that finished its work and ended: only its row is left. */
const finished = "finished";

/** More starts than this at once are no news: the tree was read again after a fault. */
const mostStarts = 6;

const stationOf = (s: Session): Station => ({ state: sessionState(s), over: s.startedBy });

/** Every session that has a place in the tree, by its id, also one in a folded group. */
export function stationsOf(view: TreeView): Stations {
  const ofRow = (r: TreeRow): [string, Station] => [r.session.id, r.finished ? { state: finished, over: r.finished.for } : stationOf(r.session)];
  const ofGroups = view.groups.flatMap((g) => [
    ...(g.main ? [ofRow(g.main)] : []),
    ...g.line.map(ofRow),
    ...g.branches.flatMap((b) => [...rowsOf(b).map(ofRow), ...(b.session ? [[b.session.id, stationOf(b.session)] as [string, Station]] : [])]),
  ]);
  return new Map([...ofGroups, ...[...view.projects.flatMap((p) => p.rows), ...view.folders.rows].map(ofRow)]);
}

/** What happened between two drawings; one that is gone tells nothing here. */
export function movesOf(was: Stations, now: Stations): Move[] {
  const moves = [...now].flatMap(([id, s]): Move[] => {
    const before = was.get(id);
    if (!before) return s.state === finished ? [] : [{ kind: "start", id, ...s }];
    if (before.state === s.state) return [];
    return [{ kind: s.state === finished ? "end" : "turn", id, ...s }];
  });
  const starts = moves.filter((m) => m.kind === "start").length;
  return starts > mostStarts ? moves.filter((m) => m.kind !== "start") : moves;
}
