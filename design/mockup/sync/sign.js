/* The sign of the sync beside the island, in three drawings; the Operator picked the third (2026-12-26). One unit is one pixel and each straight edge lies on whole ones,
   so that it is as clear on a screen of scale 1 as on a finer one. A state has three parts that do not depend on each other:
   the other machine, the line to it, and the code that stays here. */
(() => {
  const rect = (c, x, y, w, h, r = 0, more = "") => `<rect class="${c}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${more}/>`;
  const disc = (c, x, y, r, more = "") => `<circle class="${c}" cx="${x}" cy="${y}" r="${r}" ${more}/>`;
  const path = (c, d) => `<path class="${c}" d="${d}"/>`;
  const drawing = (w, h, body, c = "") => `<svg class="${c}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${body}</svg>`;
  /** A laptop: its screen, and the base under it, which is wider by `over` at each side. */
  const laptop = (x, y, w, h, over, look) => `<g class="laptop ${look}">${rect("screen", x + over + 0.5, y + 0.5, w - 1, h - 1, 2.5)}${rect("base", x, y + h + 1, w + 2 * over, 2, 1)}</g>`;
  const arrow = (x, y, s) => path("arrow", `M${x} ${y + s}V${y - s}M${x - s} ${y}L${x} ${y - s}L${x + s} ${y}`);
  const knot = (x, y, r) => disc("halo", x, y, r + 3.5) + disc("knot", x, y, r);
  const count = (x, y, n) => disc("gap", x, y, 10) + disc("count", x, y, 8) + `<text class="number" x="${x}" y="${y + 3.75}">${n}</text>`;
  /** The light that goes along the line and back while a sync runs. */
  const light = (d) => `<g class="light">${disc("glow", 0, 0, 9)}${disc("core", 0, 0, 2)}<animateMotion dur="2.2s" repeatCount="indefinite" path="${d}" keyPoints="0;1;0" keyTimes="0;.5;1" calcMode="spline" keySplines=".5 0 .5 1;.5 0 .5 1"/></g>`;

  const parts = {
    step: { there: "lit", line: "whole" }, syncing: { there: "lit", line: "light" }, offline: { there: "dark", line: "dots" },
    blocked: { there: "dim", line: "cut" }, far: { there: "old", line: "whole" }, held: { there: "lit", line: "whole", held: 2 },
  };

  /** 1. The island is this machine. The other one is a bead beside it, as the agents that wait are at the other side. */
  const bead = ({ there, line, held }) => {
    const long = held ? 33 : line === "cut" ? 30 : 24, along = (c, x = -3, w = long + 6) => rect(`line ${c}`, x, 17, w, 2);
    const drawn = {
      whole: () => along("", -3, held ? long - 11 : long + 6),
      light: () => along("low") + light(`M-1 18H${long + 1}`),
      dots: () => [2, 8, 14, 20].map((x, i) => rect("line dot", x, 17, 2, 2, 1, `style="opacity:${0.24 + i * 0.16}"`)).join(""),
      cut: () => along("low", -3, 9) + along("low", long - 6, 9) + knot(long / 2, 18, 5),
    };
    return `<span class="there">${drawing(22, 14, laptop(0, 0, 16, 11, 3, there) + (there === "old" ? arrow(11, 5.5, 3) : ""))}</span>`
      + drawing(long, 36, drawn[line]() + (held ? count(long - 9, 18, held) : ""), "wire");
  };

  /** 2. Both machines and a thread of light between them, in a capsule of their own. */
  const pair = ({ there, line, held }) => {
    const here = laptop(0, 0, 15, 10, 3, held ? "full" : line === "cut" ? "dim" : "lit"), other = laptop(37, 0, 15, 10, 3, there);
    const drawn = {
      whole: () => rect("thread", 20.5, 4, 17, 2, 1), light: () => rect("thread low", 20.5, 4, 17, 2, 1) + light("M21 5H37"), cut: () => knot(29, 5, 4),
      dots: () => [22, 26, 30, 34].map((x, i) => rect("line dot", x, 4, 2, 2, 1, `style="opacity:${0.72 - i * 0.16}"`)).join(""),
    };
    return `<span class="capsule">${drawing(58, 13, here + other + (there === "old" ? arrow(47.5, 5, 2.5) : "") + drawn[line]() + (held ? `<text class="number small" x="10.5" y="8.5">${held}</text>` : ""))}</span>`;
  };

  /** 3. Two lights on one thread, as the arms of the logo end in lights: here is the larger one. */
  const lights = ({ there, line, held }) => {
    const d = "M7 12.5C18 12.5 26 5.5 37 5.5", dim = line === "cut" ? "dim" : "";
    const far = there === "old" || there === "dark" ? disc(`ring ${there}`, 38, 5.5, 3.5) : disc(`pearl ${dim}`, 38, 5.5, 4);
    const drawn = { whole: () => path("arm", d), light: () => path("arm low", d), dots: () => path("arm dots", "M12 12.2C20 11 27 5.5 34 5.5"), cut: () => path("arm low", d) };
    return `<span class="capsule">${drawing(44, 18, drawn[line]() + (held ? disc("count", 7, 11, 8) + `<text class="number" x="7" y="14.75">${held}</text>` : disc(`pearl ${dim}`, 6, 12.5, 5)) + far
      + (line === "light" ? light(d) : "") + (line === "cut" ? disc("gap", 22, 9, 8.5) + knot(22, 9, 4) : ""))}</span>`;
  };

  const drawings = { 1: { name: "The island is this machine", draw: bead }, 2: { name: "Both machines and a thread of light", draw: pair }, 3: { name: "Two lights on one thread", draw: lights } };
  const states = { step: "In step", syncing: "Syncing", offline: "Offline", blocked: "Blocked", far: "The other kalfa is too old", held: "Code in 2 checkouts stays here" };
  /** The colours that a drawing takes by name: once in a page. */
  const paints = `<svg class="sync-paints" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="sync-screen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfeaf4" stop-opacity=".62"/><stop offset="1" stop-color="#bfe3f0" stop-opacity=".18"/></linearGradient>
    <linearGradient id="sync-thread"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".25" stop-color="#e6f6fc"/><stop offset=".75" stop-color="#e6f6fc"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <radialGradient id="sync-glow"><stop offset="0" stop-color="#7fd6ff" stop-opacity=".95"/><stop offset=".3" stop-color="#5cc8fb" stop-opacity=".5"/><stop offset="1" stop-color="#4fc3fa" stop-opacity="0"/></radialGradient>
    <radialGradient id="sync-pearl" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#cdd9df"/><stop offset="1" stop-color="#6f8691"/></radialGradient>
  </defs></svg>`;
  const sign = (state, held, drawing = 3) => `<button class="sync-sign" type="button" data-drawing="${drawing}">${drawings[drawing].draw({ ...parts[state], ...(held ? { held } : {}) })}</button>`;
  const glyph = (look = "lit") => drawing(22, 14, laptop(0, 0, 16, 11, 3, look), "sync-laptop");
  window.syncSign = { sign, glyph, drawings, states, paints };
})();
