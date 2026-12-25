/**
 * Writes the files that are made from the logo's drawing (jellyfish.mjs). After
 * a change of the drawing:
 *
 *   node design/logo/make.mjs && packaging/macos/icon.sh
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { jellyfish, order } from "./jellyfish.mjs";
import { disc, fill, glow, linear, plate, radial } from "./shapes.mjs";

const root = new URL("../../", import.meta.url);
const write = (file, text) => {
  mkdirSync(new URL(".", new URL(file, root)), { recursive: true });
  writeFileSync(new URL(file, root), text);
};

/** How the jellyfish lies in the icon and in the mark: it swims up to the right. */
const swims = { x: 73, y: 51.5, tilt: 24, scale: 0.92 };
const lies = `transform="translate(${swims.x} ${swims.y}) rotate(${swims.tilt}) scale(${swims.scale})"`;
const body = (layers) => order.map((name) => layers[name].shapes).join("\n");
const paints = (layers) => order.map((name) => layers[name].paints).join("\n");

/**
 * The icon: the jellyfish in dark water, on a plate of 112 in a field of 128,
 * as Apple's icons lie in theirs. The small one leaves out what is less than a
 * pixel at 32 px.
 */
function icon(form) {
  const { ends, layers } = jellyfish(form, "dark");
  const full = form === "full";
  const light = (_, i) => (i === 1 ? 25 : 21);
  const beams = [[26, 16, 64, 9], [52, 10, 88, 5], [4, 26, 34, 7]].map(([from, wide, to, opens]) => fill(`M${from} 0L${from + wide} 0L${to + opens * 3} 128L${to} 128Z`, "#bff1ff", { opacity: 0.06, filter: "url(#soft3)" }));
  const motes = [[25, 44, 0.8, 0.5], [31, 73, 0.6, 0.5], [102, 95, 0.8, 0.4], [111, 78, 0.5, 0.5], [21, 62, 0.5, 0.5], [94, 108, 0.6, 0.4], [19, 90, 0.7, 0.5], [104, 22, 0.6, 0.35]].map(([x, y, r, opacity]) => disc([x, y], r, "#d6f6ff", { opacity }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
<!-- Made by design/logo/make.mjs: change the drawing there. -->
<defs>
<path id="plate" d="${plate(8, 8, 112, 25.2)}"/>
<clipPath id="in"><use href="#plate"/></clipPath>
${linear("edge", [0, 8], [0, 120], [0, "#fff", 0.5], [0.3, "#fff", 0.14], [0.75, "#fff", 0.05], [1, "#fff", 0.18])}
${linear("water", [26, 8], [96, 120], [0, "#1c7fb6"], [0.4, "#0c4270"], [1, "#050e24"])}
${radial("sun", [26, 0], 112, [0, "#9cecff", 0.62], [0.35, "#46b0e4", 0.26], [1, "#2a80c0", 0])}
${glow("deep", [112, 124], 74, "#4a3ad0", 0.42)}
${glow("halo", [0, -14], 68, "#74dcff", 0.46)}
${ends.map(({ at, colour }, i) => glow(`light${i}`, at, light(at, i), colour, 0.95)).join("\n")}
${paints(layers)}
</defs>
<g clip-path="url(#in)">
<rect width="128" height="128" fill="url(#water)"/>
${disc([26, 0], 112, "url(#sun)")}${disc([112, 124], 74, "url(#deep)")}
${full ? [...beams, ...motes].join("") : ""}
<g ${lies}>
${disc([0, -14], 68, "url(#halo)")}${ends.map(({ at }, i) => disc(at, light(at, i), `url(#light${i})`)).join("")}
${body(layers)}
</g>
<use href="#plate" fill="none" stroke="url(#edge)" stroke-width="2"/>
</g>
</svg>
`;
}

/** The mark at the start of the window's strip: the jellyfish alone, on the glass. A px there has 4 units of its box, which lies close round the drawing. */
const box = { x: 43, y: 10, width: 68, height: 108 };
function mark(ground) {
  const { layers } = jellyfish("mark", ground);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x} ${box.y} ${box.width} ${box.height}">
<!-- Made by design/logo/make.mjs: change the drawing there. -->
<defs>
${paints(layers)}
</defs>
<g ${lies}>
${body(layers)}
</g>
</svg>
`;
}

/**
 * What the opening moves (frontend/src/opening). The layers of the upright
 * jellyfish lie in one frame, with their shapes once and their paints for each
 * ground. The light round it and its three lights are pictures of their own.
 * The mark, in which the opening ends, says how the jellyfish lies in it, in
 * parts of its box.
 */
function opening() {
  const drawn = { dark: jellyfish("full", "dark", "jelly-"), light: jellyfish("full", "light", "jelly-") };
  const of = (kind, ground) => Object.fromEntries(order.map((name) => [name, drawn[ground].layers[name][kind]]));
  if (JSON.stringify(of("shapes", "dark")) !== JSON.stringify(of("shapes", "light"))) throw new Error("the shapes differ between the grounds");
  return {
    madeBy: "design/logo/make.mjs",
    frame: { x: -46, y: -52, width: 92, height: 128 },
    halo: { x: -75, y: -89, width: 150, height: 150 },
    mark: { x: (swims.x - box.x) / box.width, y: (swims.y - box.y) / box.height, tilt: swims.tilt, unit: swims.scale / box.height },
    ends: drawn.dark.ends.map(({ at: [x, y], radius }) => ({ x, y, radius })),
    shapes: of("shapes", "dark"),
    ...Object.fromEntries(Object.keys(drawn).map((ground) => [ground, { paints: of("paints", ground), halo: halo(ground), lights: drawn[ground].ends.map((end, i) => light(ground, end.colour, i)) }])),
  };
}

/** The light round the whole jellyfish. */
function halo(ground) {
  const [colour, ...stops] = ground === "light" ? ["#fff", [0, 0.85], [0.45, 0.4], [1, 0]] : ["#62d0ff", [0, 0.4], [0.42, 0.17], [0.72, 0.05], [1, 0]];
  return `<svg viewBox="-1 -1 2 2"><defs>${radial("jelly-halo", [0, 0], 1, ...stops.map(([place, strength]) => [place, colour, strength]))}</defs>${disc([0, 0], 1, "url(#jelly-halo)")}</svg>`;
}

/** One of the three lights: a core with a radius of 1, and its glow in a box of 8. */
function light(ground, colour, i) {
  const [near, far, core] = ground === "light" ? [0.5, 0.28, 0.3] : [0.7, 0.4, 0.42];
  const paints = [
    radial(`jelly-shine${i}`, [0, 0], 4, [0.2, colour, near], [0.36, colour, far], [0.55, colour, 0.16], [0.76, colour, 0.045], [1, colour, 0]),
    radial(`jelly-core${i}`, [-0.16, -0.2], 1.24, [0, "#fff"], [core, "#fff"], [1, colour]),
  ];
  return `<svg viewBox="-4 -4 8 8"><defs>${paints.join("")}</defs>${disc([0, 0], 4, `url(#jelly-shine${i})`)}${disc([0, 0], 1, `url(#jelly-core${i})`)}</svg>`;
}

write("packaging/booster.svg", icon("full"));
write("packaging/booster-small.svg", icon("small"));
for (const ground of ["dark", "light"]) write(`frontend/src/logo/mark.${ground}.svg`, mark(ground));
write("frontend/src/logo/jellyfish.json", `${JSON.stringify(opening(), null, 1)}\n`);
