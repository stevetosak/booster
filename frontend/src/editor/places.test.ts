import { describe, expect, it } from "vitest";
import { checkoutOf, spotOf } from "./places";

describe("where a definition leads", () => {
  it("is in the deepest checkout that holds the file, or in none", () => {
    const dirs = ["/w/app", "/w/app/.worktrees/x", "/w/lib"];
    expect(checkoutOf(dirs, "/w/app/main.go")).toBe("/w/app");
    expect(checkoutOf(dirs, "/w/app/.worktrees/x/main.go")).toBe("/w/app/.worktrees/x");
    expect(checkoutOf(dirs, "/w/application/main.go")).toBeNull();
    expect(checkoutOf(dirs, "/usr/lib/go/src/fmt/print.go")).toBeNull();
  });

  it("is a spot with columns from 0, its end only on its own line", () => {
    expect(spotOf(undefined)).toEqual({ line: 1, column: 0 });
    expect(spotOf({ startLineNumber: 4, startColumn: 6, endLineNumber: 4, endColumn: 11 })).toEqual({ line: 4, column: 5, end: 10 });
    expect(spotOf({ startLineNumber: 4, startColumn: 6, endLineNumber: 9, endColumn: 2 })).toEqual({ line: 4, column: 5 });
    expect(spotOf({ startLineNumber: 7, startColumn: 1 })).toEqual({ line: 7, column: 0 });
  });
});
