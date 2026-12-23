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

/** The parts of a light that runs: a long faint tail, and a short bright head. */
const parts = [
  { long: 170, share: 0.6, opacity: 0.2, width: 6 },
  { long: 90, share: 0.4, opacity: 0.5, width: 3.5 },
  { long: 30, share: 0.2, opacity: 1, width: 2.5 },
];

const svg = <K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, String(v));
  return el;
};

/** Runs a light along a path once, in the colour of the place; it resolves at the end. */
export async function runLight(place: SVGSVGElement, d: string, duration = 760): Promise<void> {
  if (isCalm()) return;
  const all = svg("g", {});
  place.append(all);
  const probe = svg("path", { d });
  const length = probe.getTotalLength();
  const runs = parts.map((p) => {
    const long = Math.min(p.long, length * p.share);
    const path = svg("path", { d, opacity: p.opacity, "stroke-width": p.width, "stroke-dasharray": `${long} ${length + 400}` });
    all.append(path);
    return path.animate([{ strokeDashoffset: `${long}px` }, { strokeDashoffset: `${-length}px` }], { duration, easing: "cubic-bezier(0.45, 0.05, 0.35, 1)", fill: "both" }).finished;
  });
  await Promise.all(runs).catch(() => {});
  all.remove();
}
