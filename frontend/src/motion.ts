/** Movement that the page's styles cannot say: of what is gone already, and along a line. Each is one that ends. */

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

/** The lines that a light is drawn with, from its wide and soft glow to its core. */
const lines = [
  { width: 10, opacity: 0.05 },
  { width: 6.5, opacity: 0.08 },
  { width: 4, opacity: 0.16 },
  { width: 2, opacity: 1 },
];
/** How far its tail reaches, and in how many parts that fades. */
const tail = 200;
const fades = 6;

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
export function runLight(place: SVGSVGElement, d: string, duration = 900): Promise<void> {
  if (isCalm()) return Promise.resolve();
  const id = `light-${++lights}`;
  const glow = svg("radialGradient", { id, gradientUnits: "userSpaceOnUse", r: tail });
  for (let i = 0; i <= fades; i++) glow.append(svg("stop", { offset: i / fades, "stop-opacity": (1 - i / fades) ** 2 }));
  const way = svg("path", { d });
  const length = way.getTotalLength();
  const all = svg("g", { stroke: `url(#${id})`, "stroke-dasharray": `${tail} ${length + tail}` });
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
