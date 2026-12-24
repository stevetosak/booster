/**
 * The life of the map: a light is something that goes from one to another, and
 * a box answers when it comes. Work goes out from an Agent to its sessions, a
 * letter goes along a thread, a question goes up to the bead that counts it,
 * and finished work goes home. Beside what happens, each Agent sends out its
 * work again now and then, and each thread says whose turn it is.
 */

import type { TreeThread } from "./core";
import type { Box } from "./islandPlace";
import { beat, even, flyLight, goesAfter, lengthOf, placesOn, soft } from "./mapLights";
import { atWork, type MapNode, type MapScene } from "./mapNodes";
import { isCalm } from "./motion";
import type { Point } from "./popup";

/** The map as its lights need it. */
export interface MapNet {
  scene: MapScene;
  boxes: ReadonlyMap<string, Box>;
  /** The line to each box that hangs from another one. */
  branches: ReadonlyMap<string, string>;
  /** The line of each thread, by its box. */
  threads: ReadonlyMap<string, string>;
}

const light = { working: "var(--color-working)", waiting: "var(--color-waiting)", done: "var(--color-ok)", rest: "var(--map-rest)", word: "var(--map-word)" };
const lights: Record<string, string> = { working: light.working, background: light.working, waiting: light.waiting, finished: light.done, idle: light.rest };
const lightOf = (n: MapNode) => lights[n.state] ?? light.word;

/** What a message is, as its letter shows it. A question and an answer go back to the one that asked first. */
export type Letter = "request" | "question" | "answer";
const letterLights: Record<Letter, string> = { request: light.word, question: light.waiting, answer: light.done };

/** The letter that says whose turn a thread is. */
export const letterOf = ({ status }: Pick<TreeThread, "status">): Letter => (status === "question" ? "question" : status === "answered" ? "answer" : "request");

/** How long the Operator is still at the window after they last moved or typed, in ms. */
const staysFor = 120_000;

/** When each of them is next, from the first time on, in ms: at first one after the other, then each in its own time. */
const paces = { agents: { first: 3400, apart: 730, every: 5200, more: 1400 }, threads: { first: 9000, apart: 3100, every: 9000, more: 3000 } };
/** With nobody at the window all go together, and seldom: WebKitGTK draws the whole window for each step of a light. */
const seldom = 20_000;

export class Rounds {
  private readonly due = new Map<string, number>();
  private together: number | null = null;

  constructor(private readonly random: () => number = Math.random) {}

  /** The ones whose turn it is now. */
  next(now: number, who: Record<keyof typeof paces, readonly string[]>, attended: boolean): string[] {
    if (!attended) {
      const isDue = this.together !== null && now >= this.together;
      if (this.together === null || isDue) this.together = now + seldom;
      return isDue ? [...who.agents, ...who.threads] : [];
    }
    this.together = null;
    return (["agents", "threads"] as const).flatMap((kind) => {
      const { first, apart, every, more } = paces[kind];
      return who[kind].filter((id, i) => {
        const at = this.due.get(id) ?? now + first + i * apart;
        this.due.set(id, now < at ? at : now + every + more * this.random());
        return now >= at;
      });
    });
  }

  /** The next letter of these comes a little later, since the boxes move now. */
  delay(ids: Iterable<string>, now: number): void {
    for (const id of ids) this.due.set(id, now + 4000 + 3000 * this.random());
  }
}

/** The curve of what comes to rest, and of what swells and goes. */
const comes = "cubic-bezier(0.2, 0.7, 0.2, 1)";
const swells = ["cubic-bezier(0.2, 0.6, 0.3, 1)", "cubic-bezier(0.4, 0, 0.3, 1)"];
const swell = (to: number): Keyframe[] => [{ transform: "none", easing: swells[0] }, { transform: `scale(${to})`, offset: 0.35, easing: swells[1] }, { transform: "none" }];

export class MapLife {
  private net: MapNet | null = null;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly over = new AbortController();
  private readonly rounds = new Rounds();
  /** The boxes that are not open yet: no light falls on them. */
  private readonly coming = new Set<string>();
  private touched = performance.now();

  /** root is the map, with its boxes, their names and words, and the places of its lights. */
  constructor(private readonly root: HTMLElement) {
    const clock = setInterval(() => this.goRound(), 200);
    this.over.signal.addEventListener("abort", () => clearInterval(clock));
    const touch = () => (this.touched = performance.now());
    for (const kind of ["pointermove", "pointerdown", "keydown", "wheel", "focus"]) addEventListener(kind, touch, { signal: this.over.signal, passive: true, capture: true });
  }

  take(net: MapNet): void {
    this.net = net;
  }

  /** The first lights, once the boxes stand: one along every branch, and then a letter on every thread. */
  begin(delay: number): void {
    this.after(delay, () => this.net?.scene.trees.forEach((t) => t.kids.forEach((k) => this.goOut(k.id, () => true))));
    this.net?.scene.threads.forEach((t, i) => this.after(delay + 1540 + i * 420, () => this.sayTurn(t.id)));
  }

  end(): void {
    this.over.abort();
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    for (const place of this.places()) place.replaceChildren();
  }

  /** The boxes move now: what is on its way goes out. */
  makeRoom(): void {
    for (const el of this.places().flatMap((p) => [...p.children])) goesAfter(el, el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 140, fill: "both" }));
    this.rounds.delay(this.net?.threads.keys() ?? [], performance.now());
  }

  /** A session began: the light goes out to its place, and its box opens there; before that the others make room. */
  begins(id: string, delay: number): void {
    const way = this.net?.branches.get(id);
    const time = way ? this.timeOf(way) : 0;
    this.coming.add(id);
    this.after(delay + time * 0.9, () => this.coming.delete(id));
    for (const el of [this.partOf("box", id), this.partOf("now", id), this.partOf("name", id)]) {
      el?.animate([{ transform: "scale(0.72)", opacity: 0, easing: comes }, { transform: "none", opacity: 1 }], { duration: isCalm() ? 0 : 380, delay: isCalm() ? 0 : delay + time * 0.9, fill: "backwards" });
    }
    if (!way) return;
    this.after(delay, () => this.fly(way, { colour: light.working, size: 24, time, tail: 5 }));
    this.after(delay + time * 0.95, () => this.comesTo(id, light.working));
  }

  /** It goes on with something else, which happens so often that it lights up only for somebody. */
  worksOn(id: string): void {
    if (!this.isAttended()) return;
    this.flare(id, light.working);
    this.blink(id);
  }

  /** It asks: its light goes up to the bead that counts the ones that wait. It resolves when the light is there. */
  asks(id: string): Promise<void> {
    const [bead, sky, box] = [document.querySelector<HTMLElement>(".bead"), this.place("sky"), this.partOf("box", id)];
    if (isCalm() || !bead || !sky || !box) return Promise.resolve();
    this.halo(id, light.waiting, 1500);
    this.flare(id, light.waiting);
    const [o, from, to] = [sky.getBoundingClientRect(), box.getBoundingClientRect(), middleOf(bead)];
    const [x1, y1, x2, y2] = [from.x + from.width / 2 - o.x, from.y - o.y, to.x - o.x, to.y - o.y];
    flyLight(sky, `M${x1} ${y1}C${x1} ${y1 - 90} ${x2} ${y2 + 190} ${x2} ${y2}`, { colour: light.waiting, size: 26, time: 1150, tail: 7 });
    return new Promise((there) =>
      this.after(1120, () => {
        bead.animate(swell(1.28), { duration: 560 });
        there();
      }, there),
    );
  }

  /** Its work is done: a light goes home, where the Agent glows. It resolves when the light is there. */
  finishes(id: string): Promise<void> {
    const [way, home] = [this.net?.branches.get(id), this.net?.scene.over.get(id)];
    if (isCalm() || !way || home === undefined) return Promise.resolve();
    this.halo(id, light.done, 1400);
    const time = this.timeOf(way);
    this.fly(way, { colour: light.done, time, size: 24, tail: 5, back: true });
    return new Promise((there) =>
      this.after(time * 0.92, () => {
        this.halo(home, light.done);
        this.sheen(home);
        there();
      }, there),
    );
  }

  /** A message goes along a thread: a letter leaves the box of the one that speaks, and the other box takes it in. */
  send(id: string, letter: Letter): void {
    const [way, thread, letters] = [this.net?.threads.get(id), this.net?.scene.threads.find((t) => t.id === id), this.place("letters")];
    const picture = this.root.querySelector(`[data-letter="${letter}"]`)?.cloneNode(true) as HTMLElement | undefined;
    if (isCalm() || !way || !thread || !letters || !picture || letters.querySelector(`[data-of="${CSS.escape(id)}"]`)) return; // one at a time on a thread
    const back = letter !== "request";
    const [from, to] = back ? [thread.to, thread.from] : [thread.from, thread.to];
    const colour = letterLights[letter];
    const time = Math.min(2500, Math.max(1100, lengthOf(way) * 3.6));
    const places = placesOn(way, time, soft, back);
    const [grows, goesIn] = [14, 8];
    const at = (p: Point, size: number) => `translate(${(p.x - 14).toFixed(1)}px, ${(p.y - 14).toFixed(1)}px) scale(${size.toFixed(3)})`;
    const steps = [
      ...Array.from({ length: grows }, (_, i) => ({ transform: at(places[0], 0.3 + 0.7 * soft(Math.min(1, i / 9))), opacity: Math.min(1, i / 5) })),
      ...places.map((p) => ({ transform: at(p, 1), opacity: 1 })),
      ...Array.from({ length: goesIn }, (_, i) => ({ transform: at(places[places.length - 1], 1 - (0.6 * (i + 1)) / goesIn), opacity: 1 - (i + 1) / goesIn })),
    ];
    picture.dataset.of = id;
    picture.style.setProperty("--light", colour);
    letters.append(picture);
    goesAfter(picture, picture.animate(steps, { duration: steps.length * beat, fill: "both" }));
    this.halo(from, colour, 800);
    this.fly(way, { colour, size: 26, time, delay: grows * beat + 40, tail: 5, gap: 44, back });
    this.after((grows + places.length) * beat - 40, () => {
      this.halo(to, colour, 1300);
      this.sheen(to);
      const words = this.partOf("now", to);
      if (!words) return;
      words.dataset.heard = "";
      this.after(1500, () => delete words.dataset.heard);
    });
  }

  sendLater(id: string, letter: Letter, delay: number): void {
    this.after(delay, () => this.send(id, letter));
  }

  private sayTurn(id: string): void {
    const thread = this.net?.scene.threads.find((t) => t.id === id)?.thread;
    if (thread) this.send(id, letterOf(thread));
  }

  /** The Operator is at the window. */
  private isAttended = (): boolean => document.hasFocus() && performance.now() - this.touched < staysFor;

  private goRound(): void {
    const scene = this.net?.scene;
    if (!scene || isCalm() || document.hidden) return;
    for (const id of this.rounds.next(performance.now(), { agents: scene.trees.map((t) => t.id), threads: scene.threads.map((t) => t.id) }, this.isAttended())) {
      const node = scene.nodes.get(id)!;
      if (node.kind === "thread") this.sayTurn(id);
      else node.kids.filter((k) => atWork(k) || k.kids.some(atWork)).forEach((k, i) => this.after(i * 130, () => this.goOut(k.id)));
    }
  }

  /** Work goes out along a branch, around the box at its end, and on to those of what hangs from that one that take it. */
  private goOut(id: string, takes: (n: MapNode) => boolean = atWork): void {
    const [way, node] = [this.net?.branches.get(id), this.net?.scene.nodes.get(id)];
    if (isCalm() || !way || !node) return;
    const [colour, time] = [lightOf(node), this.timeOf(way)];
    this.fly(way, { colour, time });
    this.after(time * 0.9, () => {
      this.comesTo(id, colour);
      this.blink(id);
    });
    this.after(time * 0.9 + 700, () => node.kids.filter(takes).forEach((k) => this.goOut(k.id, takes)));
  }

  private comesTo(id: string, colour: string): void {
    this.flare(id, colour);
    this.goAround(id, colour);
  }

  /** The light goes on around the box, on both sides, to where its own branches begin. */
  private goAround(id: string, colour: string): void {
    const [place, box] = [this.place("flares"), this.net?.boxes.get(id)];
    if (isCalm() || !place || !box) return;
    const [left, top, right, foot] = [box.x, box.y, box.x + box.width, box.y + box.height];
    const [r, middle] = [Math.min(15, box.height / 2), box.y + box.height / 2];
    const over = `M${left} ${middle}V${top + r}Q${left} ${top} ${left + r} ${top}H${right - r}Q${right} ${top} ${right} ${top + r}V${middle}`;
    const under = `M${left} ${middle}V${foot - r}Q${left} ${foot} ${left + r} ${foot}H${right - r}Q${right} ${foot} ${right} ${foot - r}V${middle}`;
    for (const d of [over, under]) flyLight(place, d, { colour, size: 13, time: 760, gap: 26, ease: even });
  }

  /** Lays something over the glass of a box. */
  private layOver(id: string, className: string): HTMLElement | undefined {
    const [place, box] = [this.place("flares"), this.net?.boxes.get(id)];
    if (isCalm() || !place || !box || this.coming.has(id)) return undefined;
    const el = document.createElement("i");
    el.className = className;
    el.style.cssText = `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px`;
    return place.appendChild(el);
  }
  private pass(id: string, className: string, colour: string, steps: Keyframe[], duration: number): void {
    const el = this.layOver(id, className);
    el?.style.setProperty("--light", colour);
    if (el) goesAfter(el, el.animate(steps, { duration, fill: "both" }));
  }
  private flare(id: string, colour: string): void {
    this.pass(id, "map-flare", colour, [{ opacity: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 0 }], 900);
  }
  private halo(id: string, colour: string, duration = 1100): void {
    this.pass(id, "map-halo", colour, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], duration);
  }
  /** A band of light that crosses the glass, which holds it in. */
  private sheen(id: string): void {
    const glass = this.layOver(id, "map-sheen");
    if (!glass) return;
    const band = glass.appendChild(document.createElement("b"));
    goesAfter(glass, band.animate([{ transform: "translateX(-90px) skewX(-18deg)", easing: "cubic-bezier(0.3, 0, 0.4, 1)" }, { transform: `translateX(${glass.offsetWidth + 40}px) skewX(-18deg)` }], { duration: 760, fill: "both" }));
  }
  private blink(id: string): void {
    if (!isCalm()) this.partOf("name", id)?.querySelector(".state")?.animate(swell(1.75), { duration: 520 });
  }

  private fly(way: string, flight: Parameters<typeof flyLight>[2]): void {
    const place = this.place("lights");
    if (place && !isCalm()) flyLight(place, way, flight);
  }
  private timeOf = (way: string) => Math.min(1000, Math.max(520, lengthOf(way) * 4.2));

  private place = (name: "flares" | "lights" | "letters" | "sky") => this.root.querySelector<HTMLElement>(`.map-${name}`);
  private places = () => [this.place("flares"), this.place("lights"), this.place("letters")].filter((p) => p !== null);
  private partOf = (part: "box" | "now" | "name", id: string) => this.root.querySelector<HTMLElement>(`.map-${part}[data-id="${CSS.escape(id)}"]`);

  /** Does something some ms from now, or lets its waiter go when the map ends before. */
  private after(delay: number, act: () => void, ended?: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      act();
    }, delay);
    this.timers.add(timer);
    if (ended) this.over.signal.addEventListener("abort", ended);
  }
}

/** The middle of the bead at rest, also while it comes. */
function middleOf(bead: HTMLElement): Point {
  const box = bead.getBoundingClientRect();
  if (bead.getAnimations().length === 0 || !bead.offsetParent) return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const place = bead.offsetParent.getBoundingClientRect();
  return { x: place.x + bead.offsetLeft + bead.offsetWidth / 2, y: place.y + bead.offsetTop + bead.offsetHeight / 2 };
}
