import { describe, expect, test } from "vitest";
import drawing from "../logo/jellyfish.json";
import { moments } from "./movement";
import { arrival, departure, firstTakes, secondTakes, unitIn, type Pose } from "./strokes";

const window = { width: 1400, height: 900 };
/** The longest step in px between two pictures of a movement. */
const longest = (pose: (t: number) => Pose, end: number) => {
  const poses = moments(end, 14).map(pose);
  return Math.max(...poses.slice(1).map((p, i) => Math.hypot(p.x - poses[i].x, p.y - poses[i].y)));
};

describe("the first stroke", () => {
  const pose = arrival(window);

  test("comes up from below to the middle", () => {
    expect(pose(0).y).toBeGreaterThan(pose(firstTakes).y + 100);
    expect(pose(700)).toMatchObject({ x: 700, y: 423, tilt: drawing.mark.tilt, size: 1, closed: 0, drawn: 0, lean: 0 });
  });

  test("rests when the second one can begin, and breathes only later", () => {
    const [ends, later] = [pose(firstTakes), pose(1100)];
    expect(Math.hypot(ends.x - later.x, ends.y - later.y)).toBeLessThan(0.1);
    expect(Math.abs(pose(1900).y - later.y)).toBeGreaterThan(1);
  });

  test("goes with no jump", () => expect(longest(pose, 3200)).toBeLessThan(20));
});

describe("the second stroke", () => {
  const from = arrival(window)(firstTakes);
  const box = { x: 22, y: 13.5, width: 17, height: 27 };
  const pose = departure(from, box, window);

  test("goes on where the first one rests", () => {
    const begins = pose(0);
    expect(begins.x).toBeCloseTo(from.x, 5);
    expect(begins.y).toBeCloseTo(from.y, 5);
    expect(begins.tilt).toBeCloseTo(from.tilt, 5);
    expect(begins.size).toBeCloseTo(1, 5);
  });

  test("ends as the jellyfish of the mark", () => {
    const { x, y, tilt, size, closed, drawn } = pose(secondTakes);
    expect(x).toBeCloseTo(box.x + (73 - 43) / 4, 1); // a px of the mark has 4 units of the logo
    expect(y).toBeCloseTo(box.y + (51.5 - 10) / 4, 1);
    expect(tilt).toBeCloseTo(24, 1);
    expect(size * unitIn(window)).toBeCloseTo(0.92 / 4, 2);
    expect([closed, drawn].map((v) => Math.abs(v))).toEqual([0, 0]);
  });

  test("goes with no jump", () => expect(longest(pose, secondTakes)).toBeLessThan(50));
});
