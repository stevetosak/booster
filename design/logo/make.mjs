/**
 * Writes the files that are made from the logo's drawing (jellyfish.mjs). After
 * a change of the drawing:
 *
 *   node design/logo/make.mjs && packaging/macos/icon.sh
 */
import { writeFileSync } from "node:fs";
import { jellyfish, order } from "./jellyfish.mjs";
import { disc, fill, glow, linear, plate, radial } from "./shapes.mjs";

const root = new URL("../../", import.meta.url);
const write = (file, text) => writeFileSync(new URL(file, root), text);

/** How the jellyfish lies in the icon and in the mark: it swims up to the right. */
const swims = 'transform="translate(73 51.5) rotate(24) scale(0.92)"';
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
<g ${swims}>
${disc([0, -14], 68, "url(#halo)")}${ends.map(({ at }, i) => disc(at, light(at, i), `url(#light${i})`)).join("")}
${body(layers)}
</g>
<use href="#plate" fill="none" stroke="url(#edge)" stroke-width="2"/>
</g>
</svg>
`;
}

write("packaging/booster.svg", icon("full"));
write("packaging/booster-small.svg", icon("small"));
