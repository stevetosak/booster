/**
 * The parts of the window that come in with the opening's second stroke
 * (styles/opening.css keeps them out of sight until then). A part that this
 * window does not show is left out. Times are in ms from the stroke's start.
 */

import type { Box } from "../islandPlace";
import type { Point } from "../popup";
import type { Play } from "./play";

const soft = "cubic-bezier(0.45, 0, 0.15, 1)";
const out = "cubic-bezier(0.16, 0.84, 0.3, 1)";

const one = (selector: string) => document.querySelector<HTMLElement>(selector);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const middle = (el: Element): Point => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
};

/** Where the jellyfish and its lights go. */
export interface Ends {
  /** booster's mark, which it becomes. */
  mark: Box;
  /** The bead of the agents that wait, for the amber light; the island when none waits. */
  waits: Point;
  /** The first two Agents of the tree, for the two others; without a tree, buttons of the dock. */
  agents: [Point, Point];
}

const tiles = () => all(".atree .gh .tile").filter((tile) => tile.getBoundingClientRect().bottom < innerHeight - 60);

export function endsOf(): Ends {
  const strip = { x: innerWidth / 2, y: 27 };
  const island = one(".island-place .bead") ?? one(".island-place .island");
  const [first, second = first] = [...tiles(), ...all(".dock .glass-key")].map(middle);
  const corner = { x: 30, y: innerHeight - 30 };
  return {
    mark: one(".window-strip .home .mark")?.getBoundingClientRect() ?? { x: 22, y: 13.5, width: 17, height: 27 },
    waits: island ? middle(island) : strip,
    agents: [first ?? corner, second ?? corner],
  };
}

/** Brings all parts in; the mark is there when the jellyfish has come to it. */
export function bringIn(play: Play, becomesMark: number): void {
  const comes = (el: HTMLElement | null, delay: number, duration: number, from: string) =>
    play.run(el, [{ opacity: 0, transform: from, easing: out }, { opacity: 1, transform: "none" }], { delay, duration });

  play.run(one(".window-strip .home .mark"), [{ opacity: 0 }, { opacity: 1 }], { delay: becomesMark, duration: 110 });
  comes(one(".window-strip .home .name"), 570, 320, "translateX(-8px)");
  openIsland(play);
  comes(one(".window-strip > .end"), 330, 340, "translateX(10px)");
  comes(one(".well"), 110, 560, "translateY(26px) scale(0.975)");
  for (const part of all(".glass-side.right > *")) comes(part, 260, 420, "translateX(16px)");
  for (const dock of all(".dock")) comes(dock, 480, 320, "none");
  for (const line of all(".glass-side.left .split")) comes(line, 430, 300, "none");
  for (const view of all(".glass-side.left .slot-box")) {
    if (view.querySelector(".atree")) growTree(play, view, comes);
    else comes(view, 430, 300, "translateX(-10px)");
  }
}

/** The pill opens from its middle, its words come after it, and then the bead beside it. */
function openIsland(play: Play): void {
  const pill = one(".island-place .island");
  if (pill) {
    const half = pill.getBoundingClientRect().width / 2 - 12;
    play.run(pill, [{ opacity: 0, clipPath: `inset(6px ${half}px round 18px)`, easing: soft }, { opacity: 1, offset: 0.12 }, { opacity: 1, clipPath: "inset(0px 0px round 18px)" }], { delay: 400, duration: 380 });
    for (const part of all(".island-place .island > *")) play.run(part, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { delay: 400, duration: 500 });
  }
  play.run(one(".island-place .bead"), [{ opacity: 0, transform: "scale(0.7)" }, { opacity: 1, transform: "scale(1.12)", offset: 0.45 }, { opacity: 1, transform: "none" }], { delay: 490, duration: 340 });
}

/** The Agents tree comes row by row, outwards from the two Agents that the lights go to, whose tiles take them with a small leap. */
function growTree(play: Play, view: HTMLElement, comes: (el: HTMLElement | null, delay: number, duration: number, from: string) => void): void {
  play.run(view, [{ opacity: 0 }, { opacity: 1 }], { delay: 425, duration: 1 }); // its scroll bar waits for the rows
  comes(view.querySelector("header"), 430, 300, "none");
  const rows = [...view.querySelectorAll<HTMLElement>(".atree :is(.row, .gh, .gr, .gsub, .gsent)")].filter((row) => row.getBoundingClientRect().top < innerHeight);
  const lit = tiles().slice(0, 2);
  const first = lit.map((tile) => rows.indexOf(tile.closest(".gh")!));
  rows.forEach((row, i) => {
    const away = first.length > 0 ? Math.min(...first.map((at) => Math.abs(i - at))) : i;
    const delay = 430 + 17 * Math.min(away, 18);
    comes(row, delay, 300, i < first[0] ? "translateY(6px)" : "translateY(-7px)");
    const branch = row.parentElement;
    if (!branch?.matches(".gbranch") || branch.firstElementChild !== row) return;
    const line = getComputedStyle(branch, "::after").backgroundColor; // the one past all its rows
    play.run(branch, [{ backgroundColor: "transparent" }, { backgroundColor: line }], { pseudoElement: "::after", delay, duration: 400 });
  });
  lit.forEach((tile, i) => play.run(tile, [{ transform: "scale(0.5)" }, { transform: "scale(1.16)", offset: 0.5 }, { transform: "none" }], { delay: 450 + 45 * i, duration: 360 }));
}
