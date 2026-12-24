/** Movement that the page's styles cannot say: of what comes and goes in a list, of what is gone already, and along a line. Each is one that ends. */

import type { Box } from "./islandPlace";

/** The system asks for no movement. */
export const isCalm = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Lets a picture of an element that goes now fade in a place of its own. */
export function fadeOut(el: HTMLElement, place: HTMLElement | null): void {
  if (!place || isCalm()) return;
  const picture = el.cloneNode(true) as HTMLElement;
  // A clone has the words that a text box began with.
  const typed = el.querySelectorAll("textarea");
  picture.querySelectorAll("textarea").forEach((t, i) => (t.value = typed[i].value));
  place.append(picture);
  const end = () => picture.remove();
  picture.animate([{ opacity: 1 }, { opacity: 0, filter: "blur(7px)" }], { duration: 140, easing: "ease-out", fill: "forwards" }).finished.then(end, end);
}

/** An easing of the styles (theme/tokens.css), for a movement that is played from here. */
const easing = (token: "--ease-spring" | "--ease-glide"): string => getComputedStyle(document.documentElement).getPropertyValue(token).trim();

/** The room that an element takes in a list. */
function roomOf(el: HTMLElement): Keyframe {
  const height = `${el.offsetHeight}px`;
  const { paddingBlock, marginBlock } = getComputedStyle(el);
  return { height, minHeight: height, paddingBlock, marginBlock, opacity: 1 };
}
/** None of it, nor of the gap that the list has beside each element. */
function noRoom({ parentElement: list }: HTMLElement): Keyframe {
  const gap = (list && parseFloat(getComputedStyle(list).rowGap)) || 0;
  return { height: 0, minHeight: 0, paddingBlock: 0, marginBlock: `0px ${-gap}px`, opacity: 0 };
}

/** The way of what goes a longer way: a soft start and a soft end. It stands in the keyframe: beside the duration, WebKit leaves out a cubic-bezier of what the graphics card moves. */
const glideCurve = "cubic-bezier(0.5, 0, 0.1, 1)";

/** How long a place takes to open, in ms. */
const opens = 460;

/** Opens the place of what is new in a list. */
export function growIn(el: HTMLElement): void {
  if (isCalm()) return;
  el.animate([noRoom(el), roomOf(el)], { duration: opens, easing: easing("--ease-glide") });
}

/**
 * Lets what stands in a list now come from where it stood before: its place
 * opens, and a picture of it, which .glides, goes there over all else. It is
 * itself there again before the picture fades, so nobody sees the change. A
 * picture that the hand let go was there all the time, so it does not come in.
 */
export function glideIn(el: HTMLElement, from: Box, over: HTMLElement, fromHand: boolean): void {
  if (isCalm()) return;
  const to = el.getBoundingClientRect();
  const picture = pictureOf(el);
  picture.classList.add("glides");
  Object.assign(picture.style, { left: `${to.x}px`, top: `${to.y}px`, width: `${to.width}px`, height: `${to.height}px` });
  over.append(picture);
  const [none, room] = [noRoom(el), roomOf(el)];
  el.animate([{ ...none, easing: easing("--ease-glide") }, { ...room, opacity: 0, offset: opens / glides }, { ...room, opacity: 0, offset: 0.999 }, room], { duration: glides });
  picture.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)`, easing: glideCurve }, { transform: "none" }], { duration: glides });
  const all = glides + clears;
  const end = () => picture.remove();
  picture.animate([{ opacity: fromHand ? 1 : 0 }, { opacity: 1, offset: 90 / all }, { opacity: 1, offset: (glides + 60) / all }, { opacity: 0 }], { duration: all, fill: "forwards" }).finished.then(end, end);
}
/** How long such a way takes, in ms, and then the end of the picture that went it. */
const glides = 620;
const clears = 220;

/** A picture of an element of a list, which nothing takes for the element. */
function pictureOf(el: HTMLElement): HTMLElement {
  const picture = el.cloneNode(true) as HTMLElement;
  picture.inert = true;
  for (const name of Object.keys(picture.dataset)) delete picture.dataset[name];
  return picture;
}

/** Closes the place of what goes from a list, with a picture of it; it still stands there when this is called. */
export function shrinkAway(el: HTMLElement): void {
  if (isCalm()) return;
  const picture = pictureOf(el);
  const [room, none] = [roomOf(el), noRoom(el)];
  el.before(picture);
  const end = () => picture.remove();
  picture.animate([room, none], { duration: 280, easing: "ease-in-out", fill: "forwards" }).finished.then(end, end);
}

/** Lets a bar of light, which its place cuts off, run in from the left end of the place to where it stands. */
export function runIn(bar: Element): void {
  if (isCalm()) return;
  const { transform } = getComputedStyle(bar);
  bar.animate([{ transform: "translateX(-100%)", easing: glideCurve }, { transform }], { duration: glides });
}

/** Lets a mark spring in. The caller can hold it, which keeps the mark out of sight. */
export function springIn(mark: Element): Animation {
  return mark.animate([{ transform: "scale(0.2)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 560, easing: easing("--ease-spring") });
}

/** The lines that a light is drawn with, from its wide and soft glow to its core. */
const lines = [
  { width: 10, opacity: 0.05 },
  { width: 6.5, opacity: 0.08 },
  { width: 4, opacity: 0.16 },
  { width: 2, opacity: 1 },
];
/** In how many parts its tail fades. */
const fades = 6;

/** How a light looks and how long it runs, in ms. Its tail is so many px long; with no colour it has the one of its place. */
interface Light {
  duration?: number;
  tail?: number;
  colour?: string;
}

const svg = <K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, String(v));
  return el;
};

let lights = 0;

/**
 * Runs a light along a path once: a bright head, and a tail that fades with no
 * step in it, since every line takes its light from a gradient that goes along
 * with the head. It resolves when the head is at the end; the tail goes in
 * after it.
 */
export function runLight(place: SVGSVGElement, d: string, { duration = 900, tail = 200, colour }: Light = {}): Promise<void> {
  if (isCalm()) return Promise.resolve();
  const id = `light-${++lights}`;
  const glow = svg("radialGradient", { id, gradientUnits: "userSpaceOnUse", r: tail });
  for (let i = 0; i <= fades; i++) glow.append(svg("stop", { offset: i / fades, "stop-opacity": (1 - i / fades) ** 2 }));
  const way = svg("path", { d });
  const length = way.getTotalLength();
  const all = svg("g", { stroke: `url(#${id})`, "stroke-dasharray": `${tail} ${length + tail}` });
  if (colour) all.style.color = colour;
  all.append(glow, ...lines.map((l) => svg("path", { d, "stroke-width": l.width, opacity: l.opacity })));
  place.append(all);
  // After the end of its way the head goes on in the same direction, so what is left of the tail still fades.
  const end = way.getPointAtLength(length);
  const before = way.getPointAtLength(length - 1);
  const headAt = (at: number) => (at < length ? way.getPointAtLength(at) : { x: end.x + (end.x - before.x) * (at - length), y: end.y + (end.y - before.y) * (at - length) });
  const run = all.animate([], { duration, easing: "cubic-bezier(0.45, 0.05, 0.35, 1)" });
  return new Promise((come) => {
    const follow = () => {
      if (!all.isConnected) return;
      const at = (run.effect?.getComputedTiming().progress ?? 1) * (length + tail);
      const head = headAt(at);
      glow.setAttribute("cx", String(head.x));
      glow.setAttribute("cy", String(head.y));
      all.setAttribute("stroke-dashoffset", String(tail - at));
      if (at >= length) come();
      requestAnimationFrame(follow);
    };
    follow();
    const over = () => {
      all.remove();
      come();
    };
    run.finished.then(over, over);
  });
}

/** Sends a ring out from a mark, whose box is measured in the place of the lights. */
export function ringOut(place: SVGSVGElement, mark: Box & { radius: number }, colour: string): void {
  if (isCalm()) return;
  const { x, y, width, height, radius } = mark;
  const ring = svg("rect", { x, y, width, height, rx: radius, class: "ring" });
  ring.style.color = colour;
  place.append(ring);
  const wide = (width + ringReach) / width;
  const end = () => ring.remove();
  ring.animate([{ transform: "scale(1)", opacity: 1 }, { transform: `scale(${wide})`, opacity: 0 }], { duration: 680, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }).finished.then(end, end);
}
/** How much wider than its mark a ring gets, in px: it ends before the name beside the mark. */
const ringReach = 16;
