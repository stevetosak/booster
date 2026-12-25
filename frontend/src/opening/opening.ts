import type { Theme } from "../core";
import type { Point } from "../popup";
import { Jellyfish } from "./jellyfish";
import { moments, wayOf } from "./movement";
import { bringIn, endsOf } from "./parts";
import { Play } from "./play";
import { arrival, departure, firstTakes, secondTakes, unitIn } from "./strokes";

/** How long it takes from the second stroke's start until the last part of the window is in its place, in ms. */
const windowTakes = 1240;

/** How a light goes to its end: the handles of its way, its size there, and its time in ms. */
interface Flight {
  leaves: Point;
  comes(height: number): Point;
  size: number;
  delay: number;
  duration: number;
}
const flights: Flight[] = [
  { leaves: { x: -60, y: 70 }, comes: () => ({ x: 210, y: 90 }), size: 0.55, delay: 40, duration: 440 },
  { leaves: { x: 110, y: 60 }, comes: (height) => ({ x: 70, y: 0.22 * height }), size: 0.8, delay: 60, duration: 460 },
  { leaves: { x: -30, y: 110 }, comes: () => ({ x: 260, y: 70 }), size: 0.55, delay: 90, duration: 460 },
];

/**
 * booster's opening, with the jellyfish of its logo. One stroke of its bell
 * carries it up to the middle of the window while the page is made. A second
 * one, once the page is there, carries it to the start of the window's strip,
 * where it is booster's mark. Its lights go to those they are for, amber to the
 * agents that wait and the others to the Agents, and the window's parts come.
 *
 * WebKitGTK does nothing else while it makes the page, so all that moves is a
 * transform or an opacity, worked out before in small steps, which the graphics
 * card plays alone. The first stroke is at rest when the second one begins: the
 * page's clock can lag behind the card's until then.
 */
export class Opening {
  /** The first stroke is over, or the whole opening is. */
  readonly rested: Promise<void>;
  private readonly over = new AbortController();
  private readonly stage = document.createElement("div");
  private readonly play = new Play();
  private readonly window = { width: innerWidth, height: innerHeight };
  private readonly arrives = arrival(this.window);
  private readonly jellyfish: Jellyfish;

  constructor(ground: Theme["ground"]) {
    this.stage.id = "opening";
    document.body.append(this.stage);
    this.jellyfish = new Jellyfish(this.stage, this.play, unitIn(this.window), ground);
    const times = [...moments(840, 14), ...moments(2400, 80).slice(1).map((t) => t + 840)];
    this.jellyfish.swim(this.arrives, times);
    this.jellyfish.carryLights(this.arrives, times);
    this.jellyfish.comes(firstTakes);
    const { signal } = this.over;
    this.rested = new Promise((done) => {
      setTimeout(done, firstTakes);
      signal.addEventListener("abort", () => done());
    });
    // The Operator is at work already, or the window has another size than the one that all of it was worked out for.
    for (const event of ["keydown", "pointerdown", "resize"]) window.addEventListener(event, () => this.end(), { capture: true, signal });
  }

  /** The second stroke, and the window's parts with it. */
  leave(): void {
    if (this.over.signal.aborted) return;
    setTimeout(() => this.end(), windowTakes);
    const { mark, waits, agents } = endsOf();
    const from = this.arrives(Math.max(firstTakes, this.play.time));
    const becomesMark = 0.72 * secondTakes;
    this.play.next(() => {
      this.jellyfish.swim(departure(from, mark, this.window), moments(secondTakes, 14));
      this.jellyfish.goes(secondTakes, { delay: becomesMark, duration: 110 });
      [agents[0], waits, agents[1]].forEach((end, i) => {
        const { leaves, comes, size, ...timing } = flights[i];
        const [start, last] = [this.jellyfish.endOf(i, from), comes(this.window.height)];
        const way = wayOf(start, { x: start.x + leaves.x, y: start.y + leaves.y }, { x: end.x + last.x, y: end.y + last.y }, end);
        this.jellyfish.sendLight(i, way, size, timing);
      });
      bringIn(this.play, becomesMark + 20);
    });
  }

  /** Ends it at once, with the window as the page has it. */
  end(): void {
    this.over.abort();
    this.play.end();
    this.stage.remove();
  }
}
