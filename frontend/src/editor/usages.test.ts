import { describe, expect, it } from "vitest";
import { cut, lineCut, usageHits, type UsagePlace } from "./usages";

const at = (path: string, line: number, from: number, to: number): UsagePlace => ({ path, startLine: line, startColumn: from, endLine: line, endColumn: to });

describe("the usages as hits", () => {
  const files: Record<string, string[]> = {
    "/w/app/main.go": ["package main", "", "func main() { Double(Double(1)) }"],
    "/w/app/a/util.go": ["package a", "func f() { _ = Double }"],
    "/usr/lib/go/src/x.go": ["package x", "var _ = Double"],
  };
  const lines = (p: string) => files[p];

  it("are a line each, the checkout's files first, by path and line, with the paths the code room opens", () => {
    const hits = usageHits(
      [at("/usr/lib/go/src/x.go", 2, 9, 15), at("/w/app/main.go", 3, 22, 28), at("/w/app/main.go", 3, 15, 21), at("/w/app/a/util.go", 2, 16, 22)],
      "/w/app",
      lines,
    );
    expect(hits.map((h) => `${h.path}:${h.line}`)).toEqual(["a/util.go:2", "main.go:3", "/usr/lib/go/src/x.go:2"]);
    expect(hits[1]).toEqual({ path: "main.go", line: 3, text: "func main() { Double(Double(1)) }", ranges: [[14, 20], [21, 27]], columns: [[14, 20], [21, 27]] });
  });

  it("mark a usage over lines to its line's end", () => {
    const [hit] = usageHits([{ path: "/w/app/a/util.go", startLine: 2, startColumn: 16, endLine: 3, endColumn: 2 }], "/w/app", lines);
    expect(hit.columns).toEqual([[15, 23]]);
  });

  it("show a file that cannot be read as an empty line", () => {
    const [hit] = usageHits([at("/w/app/gone.go", 7, 1, 4)], "/w/app", lines);
    expect(hit).toMatchObject({ path: "gone.go", line: 7, text: "" });
  });
});

describe("a long line", () => {
  it("shows its part around its first match, as the core cuts a hit", () => {
    const line = "x".repeat(1000) + "Double" + "y".repeat(1000);
    const { text, ranges } = cut(line, [[1000, 1006]]);
    expect(text.length).toBe(lineCut + 2);
    expect(text.startsWith("…") && text.endsWith("…")).toBe(true);
    expect(text.slice(ranges[0][0], ranges[0][1])).toBe("Double");
  });

  it("is whole when it is short", () => {
    expect(cut("a Double b", [[2, 8]])).toEqual({ text: "a Double b", ranges: [[2, 8]] });
  });
});
