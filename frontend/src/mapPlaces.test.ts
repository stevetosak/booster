import { describe, expect, test } from "vitest";
import type { Box } from "./islandPlace";
import { boxTowards, mapPlaces, type MapRoom, type Tree } from "./mapPlaces";

type Kid = Tree["kids"][number];
const box = (id: string, ...kids: Kid[]): Kid => ({ id, kids });
const of = (name: string, ...kids: Kid[]): Tree => ({ id: name, name, quiet: false, kids });
const still = (name: string): Tree => ({ ...of(name), quiet: true });
const room = (width: number, height: number, column = false): MapRoom => ({ width, height, dock: { width: column ? 54 : 300, column } });

const trees = [of("quay", box("crates"), box("night", box("ink"), box("print")), box("gate")), of("infra", box("thread", box("limits")), box("mail")), of("lamp", box("dusk")), of("boats"), still("still"), still("asleep")];
/** Many Agents with so many sessions each. */
const crowd = (sessions: number) => Array.from({ length: 12 }, (_, i) => of(`agent${i}`, ...Array.from({ length: sessions }, (_, j) => box(`s${i}-${j}`))));

const pairs = (boxes: readonly Box[]) => boxes.flatMap((a, i) => boxes.slice(i + 1).map((b) => [a, b] as const));
const meet = ([a, b]: readonly [Box, Box]) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("the boxes of the map", () => {
  test.each([[1400, 846], [1920, 1026], [2560, 1386], [1100, 646], [900, 546], [640, 420]])("in %i × %i none lies on another one or out of the room", (width, height) => {
    for (const all of [trees, crowd(3), crowd(8)]) {
      const { boxes, height: high } = mapPlaces(all, room(width, height));
      const list = [...boxes.values()];
      expect(pairs(list).filter(meet)).toEqual([]);
      expect(list.filter((b) => b.x < 0 || b.y < 44 || b.x + b.width > width || b.y + b.height > high)).toEqual([]);
      expect(Math.min(...list.map((b) => b.height))).toBeGreaterThanOrEqual(24);
    }
  });
  test("what a box has hangs to its right, about its middle", () => {
    const { boxes } = mapPlaces(trees, room(1400, 846));
    const [quay, crates, night, ink, gate] = ["quay", "crates", "night", "ink", "gate"].map((id) => boxes.get(id)!);
    expect(quay.x + quay.width).toBeLessThan(crates.x);
    expect(night.x).toBe(crates.x);
    expect(night.x + night.width).toBeLessThan(ink.x);
    expect(quay.y + quay.height / 2).toBeCloseTo((crates.y + gate.y + crates.height) / 2, 0);
  });
  test("a larger window has wider boxes, and more columns where they stay wide", () => {
    const of = (width: number, height: number) => {
      const boxes = mapPlaces(crowd(3), room(width, height)).boxes;
      return { width: boxes.get("s0-0")!.width, columns: new Set([...boxes].filter(([id]) => /^agent/.test(id)).map(([, b]) => b.x)).size };
    };
    expect(of(1920, 1026).width).toBeGreaterThan(of(1400, 846).width);
    expect(of(2560, 1386).columns).toBeGreaterThan(of(1000, 1386).columns);
    expect(of(2560, 1386).width).toBeGreaterThanOrEqual(260);
  });
  test("what is left of the width stands on both sides alike", () => {
    const list = [...mapPlaces([of("quay", box("crates"))], room(1400, 846)).boxes.values()];
    const [left, right] = [Math.min(...list.map((b) => b.x)), Math.max(...list.map((b) => b.x + b.width))];
    expect(Math.abs(left - (1400 - right))).toBeLessThanOrEqual(1);
  });
  test("where all rows fit with less room between them there are no second lines, and where they do not it scrolls", () => {
    expect(mapPlaces(trees, room(1400, 846))).toMatchObject({ roomy: true, scrolls: false, height: 846 });
    expect(mapPlaces(crowd(4), room(1400, 846))).toMatchObject({ roomy: false, scrolls: false });
    const small = mapPlaces(crowd(8), room(700, 460));
    expect(small.scrolls).toBe(true);
    expect(small.height).toBeGreaterThan(460);
  });
  test("the Agents with no session stand beside the dock, on as many lines as they need", () => {
    const { boxes } = mapPlaces(trees, room(1400, 846));
    expect(boxes.get("still")!.x).toBeGreaterThanOrEqual(300);
    expect(boxes.get("asleep")!.y).toBe(boxes.get("still")!.y);
    const many = mapPlaces([...trees, ...Array.from({ length: 20 }, (_, i) => still(`agent${i}`))], room(1000, 700)).boxes;
    expect(new Set([...many].filter(([id]) => /^agent/.test(id)).map(([, b]) => b.y)).size).toBeGreaterThan(1);
  });
  test("beside a folded side the boxes begin after its column", () => {
    expect(mapPlaces(trees, room(1400, 846, true)).boxes.get("quay")!.x).toBeGreaterThan(54);
  });
  test("with no session anywhere there are only names", () => {
    expect([...mapPlaces([still("still")], room(1400, 846)).boxes.keys()]).toEqual(["still"]);
    expect(mapPlaces([], room(1400, 846)).boxes.size).toBe(0);
  });
});

describe("the arrow keys", () => {
  const { boxes } = mapPlaces(trees, room(1400, 846));
  test("go to what hangs from a box and back to it", () => {
    expect(boxTowards(boxes, "crates", "Left")).toBe("quay");
    expect(boxTowards(boxes, "night", "Right")).toBe("ink");
    expect(["crates", "night", "gate"]).toContain(boxTowards(boxes, "quay", "Right"));
  });
  test("go up and down a column", () => {
    expect(boxTowards(boxes, "crates", "Down")).toBe("night");
    expect(boxTowards(boxes, "night", "Up")).toBe("crates");
    expect(boxTowards(boxes, "crates", "Up")).toBeNull();
  });
});
