/**
 * How the Agents tree becomes the map and the map the tree again. The names
 * are what goes the way: each one leaves its row and comes to its box, the
 * ones with the longest way first. The boxes and the lines come when the names
 * are nearly there, and the rest of the window goes and comes by its styles
 * (styles/map.css). WebKit moves the names without the page, which it does
 * only for a transform along a cubic-bezier that stands on the keyframe.
 */

import type { Box } from "./islandPlace";
import type { MapNode, MapScene } from "./mapNodes";
import { isCalm } from "./motion";
import type { Point } from "./popup";
import { foldersGroup, projectGroup } from "./tree";

const curve = "cubic-bezier(0.4, 0.1, 0.3, 1)";
/** How long a name is on its way, and how much later the last one leaves, in ms. */
const out = { time: 640, later: 90 };
const back = { time: 500, wait: 30, later: 50 };
/** How long a box takes to its new place, when the others make room for one or close up, in ms. */
export const moveTime = 460;
/** How long a name lies over its row before it goes, in ms: WebKit draws the words of the row one or two pictures later. */
const lies = 60;
/** Where a name comes from that has no row on the screen, from its place on the map, in px. */
const beside = -24;

/** Where a box stands in the tree: the middle of its mark on the screen, and the parts of its row that the name on its way stands for. */
interface Row extends Point {
  /** It is in sight there. */
  seen: boolean;
  parts: HTMLElement[];
}

const headOf = (list: Element, n: MapNode) => {
  if (n.kind !== "head") return null;
  const group = n.group ? n.name : n.project ? projectGroup(n.name) : foldersGroup;
  return list.querySelector(`.to-main[data-group="${CSS.escape(group)}"]`);
};

function rowOf(list: Element, scene: MapScene, n: MapNode): Row | null {
  const row =
    n.kind === "head" ? headOf(list, n) : n.kind === "thread" ? list.querySelector(`[data-card="t:${CSS.escape(n.line.thread.id)}"]`) : list.querySelector(`.gr[data-session="${CSS.escape(n.row.session.id)}"]`);
  const mark = row?.querySelector(".tile, .state, .gdone, .sign");
  if (!row || !mark) {
    // A row in a folded group is behind the mark of its Agent.
    const above = scene.over.get(n.id);
    const head = above === undefined ? null : rowOf(list, scene, scene.nodes.get(above)!);
    return head && { ...head, seen: false, parts: [] };
  }
  const [view, box] = [list.getBoundingClientRect(), mark.getBoundingClientRect()];
  const y = box.y + box.height / 2;
  const seen = y > view.y - 6 && y < view.bottom + 6;
  const parts = seen ? [...row.querySelectorAll<HTMLElement>(":is(.tile, .gname, .gtopic), :scope > :is(.state, .sign, .gdone, .name, .name-first, .t)")] : [];
  return { x: box.x + box.width / 2, y: Math.max(view.y - 40, Math.min(view.bottom + 40, y)), seen, parts };
}

/** How far to the right each tree of the map stands, from 0 to 1. */
function sharesOf(scene: MapScene, boxes: ReadonlyMap<string, Box>): (id: string) => number {
  const xs = scene.trees.filter((t) => !t.quiet).map((t) => boxes.get(t.id)?.x ?? 0);
  const [least, most] = [Math.min(...xs), Math.max(...xs)];
  return (id) => {
    let head = id;
    for (let above = scene.over.get(head); above !== undefined; above = scene.over.get(head)) head = above;
    return most > least ? Math.min(1, Math.max(0, ((boxes.get(head)?.x ?? least) - least) / (most - least))) : 0;
  };
}

/** One name of the map: what is moved, and the middle of its mark where it stands. */
interface Name {
  el: HTMLElement;
  node: MapNode;
  middle: Point;
}

function namesOf(ground: HTMLElement, scene: MapScene): Name[] {
  return [...ground.querySelectorAll<HTMLElement>(".map-name")].flatMap((el): Name[] => {
    const [node, mark] = [scene.nodes.get(el.dataset.id!), el.querySelector<HTMLElement>(".map-mark")];
    return node && mark ? [{ el, node, middle: { x: el.offsetLeft + mark.offsetLeft, y: el.offsetTop + mark.offsetTop } }] : [];
  });
}

/** The flights between the tree and the map, over the ground that the names of the map stand on. */
export class Unfolding {
  /** The parts of rows whose names are on their way: they are not drawn twice. */
  private hidden: HTMLElement[] = [];
  private flights: Animation[] = [];

  constructor(private readonly ground: HTMLElement) {}

  /** Lets the names come out of the tree, also from where they are on their way back. It resolves when all of them are there. */
  async out(scene: MapScene, boxes: ReadonlyMap<string, Box>): Promise<void> {
    if (isCalm()) return;
    const [share, now] = [sharesOf(scene, boxes), this.onTheirWay()];
    await landed(this.fly(this.ways(scene), (id) => (now ? 0 : out.later * (1 - share(id))), out.time, (way, el) => [{ ...(now?.get(el) ?? way), easing: curve }, there], "backwards"));
  }

  /** Lets the names go back into the tree, also from where they are on their way out. They stay over their rows until stop, so that no picture shows them on the map again. */
  async back(scene: MapScene, boxes: ReadonlyMap<string, Box>): Promise<void> {
    if (isCalm()) return;
    const [share, now] = [sharesOf(scene, boxes), this.onTheirWay()];
    const flights = this.fly(this.ways(scene), (id) => back.wait + back.later * share(id), back.time, (way, el) => [{ ...(now?.get(el) ?? there), easing: curve }, way], "both");
    await landed(flights);
    if (flights !== this.flights) return; // they turned round, and the rows are theirs again
    this.showRows();
    await new Promise((go) => setTimeout(go, lies));
  }

  /** Where each name is while they fly, before they set out for the other end. */
  private onTheirWay(): Map<Element, Keyframe> | null {
    const isOn = this.flights.some((f) => f.playState === "running");
    const now = isOn ? new Map([...this.ground.querySelectorAll(".map-name")].map((el) => [el, placeNow(el)])) : null;
    this.stop();
    return now;
  }

  /** Ends all of it, and gives the rows their words back. */
  stop(): void {
    this.flights.forEach((f) => f.cancel());
    this.flights = [];
    this.showRows();
  }

  private showRows(): void {
    for (const el of this.hidden) el.style.visibility = "";
    this.hidden = [];
  }

  private ways(scene: MapScene): (Name & { way: Keyframe })[] {
    const list = document.querySelector(".atree");
    const o = this.ground.getBoundingClientRect();
    const names = namesOf(this.ground, scene).map((n) => ({ ...n, row: list && rowOf(list, scene, n.node) }));
    this.hidden = names.flatMap(({ row }) => row?.parts ?? []);
    for (const el of this.hidden) el.style.visibility = "hidden";
    return names.map(({ row, ...n }) => {
      const [dx, dy] = row ? [row.x - o.x - n.middle.x, row.y - o.y - n.middle.y] : [beside, 0];
      return { ...n, way: { transform: `translate(${dx}px, ${dy}px)`, opacity: row?.seen ? 1 : 0 } };
    });
  }

  private fly(names: (Name & { way: Keyframe })[], delay: (id: string) => number, duration: number, steps: (way: Keyframe, el: HTMLElement) => Keyframe[], fill: FillMode): Animation[] {
    return (this.flights = names.map(({ el, node, way }) => el.animate(steps(way, el), { duration, delay: delay(node.id), fill })));
  }
}

/** Also when they are broken off. */
const landed = (flights: readonly Animation[]) => Promise.allSettled(flights.map((f) => f.finished));

const there: Keyframe = { transform: "none", opacity: 1 };

function placeNow(el: Element): Keyframe {
  const { transform, opacity } = getComputedStyle(el);
  return { transform, opacity };
}

/** Moves the boxes with their names and words that stood elsewhere from there to their new places. */
export function moveFrom(ground: HTMLElement, was: ReadonlyMap<string, Box>, now: ReadonlyMap<string, Box>): void {
  if (isCalm()) return;
  for (const el of ground.querySelectorAll<HTMLElement>("[data-id]:is(.map-box, .map-name, .map-now)")) {
    const [from, to] = [was.get(el.dataset.id!), now.get(el.dataset.id!)];
    if (!from || !to || (from.x === to.x && from.y === to.y)) continue;
    const down = from.y - to.y + (from.height - to.height) / 2;
    el.animate([{ transform: `translate(${from.x - to.x}px, ${down}px)`, easing: curve }, { transform: "none" }], { duration: moveTime });
  }
}
