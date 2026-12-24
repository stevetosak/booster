/** A ring with one part for each thing that it counts. No DOM, no React. */

/** Half of the free space between two parts, as an angle, and at most this much of a part. */
const half = 0.095;
const mostOfPart = 0.22;

/** The parts as paths, from the top round to the right, in a box of the size with a line of the thickness. */
export function ringParts(n: number, size: number, thick: number): string[] {
  const middle = size / 2;
  const radius = middle - thick / 2 - 1;
  const turn = (2 * Math.PI) / n;
  const free = Math.min(half, turn * mostOfPart);
  const at = (angle: number) => `${round(middle + radius * Math.sin(angle))} ${round(middle - radius * Math.cos(angle))}`;
  return Array.from({ length: n }, (_, i) => `M${at(i * turn + free)}A${radius} ${radius} 0 ${turn - 2 * free > Math.PI ? 1 : 0} 1 ${at((i + 1) * turn - free)}`);
}

const round = (x: number) => Math.round(x * 100) / 100;
