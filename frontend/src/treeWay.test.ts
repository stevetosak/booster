import { describe, expect, test } from "vitest";
import { roundPath, wayUp, type Stop } from "./treeWay";

const header: Stop = { mark: { x: 18, y: 8, width: 26, height: 26 } };
/** A row whose middle is at y: on the first line, or a step in under a heading. */
const row = (y: number, line = 30, x = 44): Stop => ({ mark: { x, y: y - 4, width: 8, height: 8 }, line });
const said = (stops: Stop[]) => wayUp(stops).map((p) => `${p.x},${p.y}`).join(" ");

describe("the way of a light in the tree", () => {
  test("goes from a worker to its line, and up to the mark in the header", () => {
    expect(said([row(100), header])).toBe("41,100 30,100 30,37");
  });

  test("goes from a worker of an orchestrator to that one, and through it to the header", () => {
    const [own, lead] = [row(124, 48, 60), row(100)];
    expect(said([own, lead])).toBe("57,124 48,124 48,107");
    expect(said([own, lead, header])).toBe("57,124 48,124 48,100 30,100 30,37");
  });

  test("goes along the line to a worker that started another one", () => {
    expect(said([row(124), row(76)])).toBe("41,124 30,124 30,76 41,76");
  });

  test("has round corners, also where two are near each other", () => {
    expect(roundPath(wayUp([row(100), header]), 7)).toBe("M41 100L35.5 100Q30 100 30 93L30 37");
    expect(roundPath([{ x: 0, y: 0 }, { x: 0, y: 4 }, { x: 40, y: 4 }], 7)).toBe("M0 0L0 2Q0 4 7 4L40 4");
  });
});
