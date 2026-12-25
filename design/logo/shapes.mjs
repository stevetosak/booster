/**
 * What the logo's drawing is made of (jellyfish.mjs): lines, outlines and paints
 * of SVG. A point is [x, y]. A line is a function that gives its point for the
 * part of its length that lies before it, from 0 to 1.
 */

export const round = (v) => +v.toFixed(2);
const at = (...numbers) => numbers.map(round).join(" ");

/** 0 up to a, 1 from b on, and a soft way between them. */
export function smooth(a, b, t) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/** The points of a cubic curve, both ends too. */
export function curve([a, b, c, d], count) {
  const point = (t) => [0, 1].map((k) => (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * b[k] + 3 * (1 - t) * t * t * c[k] + t ** 3 * d[k]);
  return Array.from({ length: count + 1 }, (_, i) => point(i / count));
}

/** The line through some points. */
export function through(points) {
  const before = [0];
  for (let i = 1; i < points.length; i++) before.push(before[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return (part) => {
    const length = Math.min(1, Math.max(0, part)) * before.at(-1);
    let i = 1;
    while (i < before.length - 1 && before[i] < length) i++;
    const along = (length - before[i - 1]) / (before[i] - before[i - 1] || 1);
    return [0, 1].map((k) => points[i - 1][k] + (points[i][k] - points[i - 1][k]) * along);
  };
}

/** The direction of a line at a part of it, one unit long. */
function direction(line, part) {
  const [[x1, y1], [x2, y2]] = [line(Math.max(0, part - 1e-3)), line(Math.min(1, part + 1e-3))];
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  return [(x2 - x1) / length, (y2 - y1) / length];
}

/** The path that goes softly through some points, and back to the first one when it is closed. */
export function soft(points, closed = true) {
  const last = points.length - 1;
  const point = (i) => points[closed ? (i + points.length) % points.length : Math.min(last, Math.max(0, i))];
  let d = `M${at(...points[0])}`;
  for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
    const [a, b, c, e] = [point(i - 1), point(i), point(i + 1), point(i + 2)];
    d += `C${at(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, ...c)}`;
  }
  return d + (closed ? "Z" : "");
}

/** The points beside a line, by the distance on each side. */
function sides(line, left, right, count) {
  const points = { left: [], right: [] };
  for (let i = 0; i <= count; i++) {
    const [[x, y], [dx, dy]] = [line(i / count), direction(line, i / count)];
    points.left.push([x - dy * left(i / count), y + dx * left(i / count)]);
    points.right.push([x + dy * right(i / count), y - dx * right(i / count)]);
  }
  return points;
}

/** The outline of a stroke with round ends, whose half width goes with the part of the line. */
export function stroke(line, half, count) {
  const { left, right } = sides(line, half, half, count);
  const end = (part, sign) => {
    const [[x, y], [dx, dy], r] = [line(part), direction(line, part), half(part) * sign];
    return [Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4].map((a) => [x + (dx * Math.sin(a) - dy * Math.cos(a)) * r, y + (dy * Math.sin(a) + dx * Math.cos(a)) * r]);
  };
  return soft([...left, ...end(1, 1), ...right.reverse(), ...end(0, -1)]);
}

/** The outline of a ribbon whose two edges go in waves of their own. */
export function ribbon(line, half, waves, phase, count) {
  const edge = (shift) => (part) => half(part) * (1 + 0.5 * Math.sin(phase + shift + waves * part));
  const { left, right } = sides(line, edge(0), edge(2.4), count);
  return soft([...left, ...right.reverse()]);
}

/** A square whose round corners run evenly into its sides, as those of Apple's icons do. */
export function plate(x, y, width, corner) {
  const [right, bottom] = [x + width, y + width];
  const [a, b, c, d, e, f, g] = [1.52866483, 1.08849296, 0.86840694, 0.63149379, 0.07491139, 0.37282383, 0.16905956].map((k) => k * corner);
  return [
    `M${at(x + a, y)}H${at(right - a)}`,
    `C${at(right - b, y, right - c, y, right - d, y + e)}C${at(right - f, y + g, right - g, y + f, right - e, y + d)}C${at(right, y + c, right, y + b, right, y + a)}V${at(bottom - a)}`,
    `C${at(right, bottom - b, right, bottom - c, right - e, bottom - d)}C${at(right - g, bottom - f, right - f, bottom - g, right - d, bottom - e)}C${at(right - c, bottom, right - b, bottom, right - a, bottom)}H${at(x + a)}`,
    `C${at(x + b, bottom, x + c, bottom, x + d, bottom - e)}C${at(x + f, bottom - g, x + g, bottom - f, x + e, bottom - d)}C${at(x, bottom - c, x, bottom - b, x, bottom - a)}V${at(y + a)}`,
    `C${at(x, y + b, x, y + c, x + e, y + d)}C${at(x + g, y + f, x + f, y + g, x + d, y + e)}C${at(x + c, y, x + b, y, x + a, y)}Z`,
  ].join("");
}

/** The stops of a gradient: each has its place, its colour and, when it is not solid, its strength. */
const stops = (all) => all.map(([place, colour, strength]) => `<stop offset="${place}" stop-color="${colour}"${strength === undefined ? "" : ` stop-opacity="${strength}"`}/>`).join("");
export const linear = (id, [x1, y1], [x2, y2], ...all) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}">${stops(all)}</linearGradient>`;
export const radial = (id, [x, y], r, ...all) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${round(x)}" cy="${round(y)}" r="${round(r)}">${stops(all)}</radialGradient>`;
/** The light round a point, which falls off with no edge. */
export const glow = (id, middle, r, colour, strength) => radial(id, middle, r, ...[0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 1].map((t) => [t, colour, round(strength * (1 - t) ** 2 * (1 + 0.6 * t))]));
export const blur = (id, by) => `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${by}"/></filter>`;

const more = (attributes) => Object.entries(attributes).map(([name, value]) => ` ${name}="${value}"`).join("");
export const fill = (d, paint, attributes = {}) => `<path d="${d}" fill="${paint}"${more(attributes)}/>`;
export const disc = ([x, y], r, paint, attributes = {}) => `<circle cx="${round(x)}" cy="${round(y)}" r="${round(r)}" fill="${paint}"${more(attributes)}/>`;
export const draw = (d, paint, width, attributes = {}) => `<path d="${d}" fill="none" stroke="${paint}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${more(attributes)}/>`;
