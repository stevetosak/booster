import { describe, expect, test } from "vitest";
import type { Hit } from "./core";
import { reselect, shownLine, spotOf, summaryOf, usagesSummary } from "./find";

const hit = (path: string, line: number, text = "", columns: [number, number][] = [], ranges = columns): Hit => ({ path, line, text, ranges, columns });

test("spotOf selects the first match of the line", () => {
  expect(spotOf(hit("a.go", 12, "x", [[4, 9], [20, 25]]))).toEqual({ line: 12, column: 4, end: 9 });
  expect(spotOf(hit("a.go", 3))).toEqual({ line: 3, column: 0 });
});

test("shownLine drops the indent and moves the marks with the text", () => {
  expect(shownLine(hit("a.go", 1, "\t\treturn hello()", [[9, 14]]))).toEqual({ text: "return hello()", marks: [{ start: 7, end: 12 }] });
});

describe("reselect", () => {
  const hits = [hit("a.go", 1), hit("b.go", 7), hit("b.go", 9)];
  test.each([
    ["the hit selected before, where it is now", hit("b.go", 9), 2],
    ["the first when it is gone", hit("b.go", 8), 0],
    ["the first with none before", undefined, 0],
  ])("%s", (_, before, want) => {
    expect(reselect(before, hits)).toBe(want);
  });
});

test("summaryOf counts the matches and the files, and says when more are left out", () => {
  const found = { hits: [hit("a.go", 1, "", [[0, 1], [3, 4]]), hit("a.go", 2, "", [[0, 1]]), hit("b.go", 1, "", [[0, 1]])], more: false };
  expect(summaryOf(found)).toBe("4 matches in 2 files");
  expect(summaryOf({ hits: [hit("a.go", 1, "", [[0, 1]])], more: true })).toBe("1 match in 1 file; more lines are left out");
});

test("usagesSummary counts the usages and their files", () => {
  expect(usagesSummary([hit("a.go", 1, "", [[0, 1], [3, 4]]), hit("/go/src/b.go", 7, "", [[2, 3]])])).toBe("3 usages in 2 files");
  expect(usagesSummary([hit("a.go", 1, "", [[0, 1]])])).toBe("1 usage in 1 file");
});
