import { describe, expect, test } from "vitest";
import type { Box } from "./islandPlace";
import { mapPlaces, type Tree } from "./mapPlaces";
import { arrowPath, branchPath, threadWays, type ThreadEnds } from "./mapWays";
import type { Point } from "./popup";

const of = (name: string, ...kids: Tree["kids"][number][]): Tree => ({ id: name, name, quiet: false, kids });
const box = (id: string, ...kids: Tree["kids"][number][]) => ({ id, kids });
const trees = [
  of("quay", box("crates"), box("night", box("ink"), box("print")), box("gate")), of("infra", box("limits"), box("mail", box("w"))), of("lamp", box("dusk")), of("boats", box("oars"), box("rope")),
  { ...of("still"), quiet: true },
];
const threads: ThreadEnds[] = [{ id: "1", from: "night", to: "mail" }, { id: "2", from: "quay", to: "limits" }, { id: "3", from: "boats", to: "dusk" }, { id: "4", from: "infra", to: "rope" }, { id: "5", from: "still", to: "oars" }];
const kids = new Set(["quay", "night", "infra", "mail", "lamp", "boats"]);

const stretches = (way: readonly Point[]) => way.slice(1).map((to, i) => ({ from: way[i], to }));
const crosses = (b: Box, { from, to }: { from: Point; to: Point }) =>
  Math.max(from.x, to.x) > b.x + 1 && Math.min(from.x, to.x) < b.x + b.width - 1 && Math.max(from.y, to.y) > b.y + 1 && Math.min(from.y, to.y) < b.y + b.height - 1;

describe.each([[1400, 846], [1000, 620], [1920, 1026]])("the threads in %i × %i", (width, height) => {
  const places = mapPlaces(trees, { width, height, dock: { width: 300, column: false } });
  const ways = threadWays(threads, places, (id) => kids.has(id));

  test("each has a way, along straight lines with few corners", () => {
    expect([...ways.keys()].sort()).toEqual(["1", "2", "3", "4", "5"]);
    for (const way of ways.values()) {
      expect(stretches(way).every(({ from, to }) => from.x === to.x || from.y === to.y)).toBe(true);
      expect(way.length).toBeLessThanOrEqual(8);
    }
  });
  test("each begins and ends at the edge of its box, and goes through none", () => {
    for (const t of threads) {
      const way = ways.get(t.id)!;
      const at = (b: Box, p: Point) => p.x >= b.x - 5 && p.x <= b.x + b.width + 5 && p.y >= b.y - 5 && p.y <= b.y + b.height + 5;
      expect([at(places.boxes.get(t.from)!, way[0]), at(places.boxes.get(t.to)!, way[way.length - 1])]).toEqual([true, true]);
      expect([...places.boxes].filter(([, b]) => stretches(way).some((s) => crosses(b, s))).map(([id]) => id)).toEqual([]);
    }
  });
});

test("a thread whose end is not on the map has no way", () => {
  const places = mapPlaces(trees, { width: 1400, height: 846, dock: { width: 300, column: false } });
  expect(threadWays([{ id: "x", from: "nobody", to: "mail" }], places, () => false).size).toBe(0);
});

test("a branch leaves its box at the right and comes in at the left, and an arrow points along its way", () => {
  const [from, to] = [{ x: 0, y: 0, width: 100, height: 40 }, { x: 150, y: 100, width: 100, height: 40 }];
  expect(branchPath(from, to)).toBe("M100 20C126 20 124 120 150 120");
  expect(arrowPath([{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBe("M5.5 -4.5L10 0L5.5 4.5");
  expect(arrowPath([{ x: 0, y: 10 }, { x: 0, y: 0 }])).toBe("M-4.5 4.5L0 0L4.5 4.5");
});
