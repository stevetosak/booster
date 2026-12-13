import { describe, expect, test } from "vitest";
import type { RecentList, TouchedFile } from "./core";
import { project, session } from "./fixtures";
import { changedRows, fileWhere, recentRows, startAt, type RecentRow } from "./recentRows";

const booster = project("booster", "search");
const at = (minute: number) => new Date(2026, 11, 2, 10, minute).toISOString();

const list: RecentList = {
  sessions: [
    { id: "s2", at: at(30) },
    { id: "gone", at: at(25) },
    { id: "s1", at: at(10) },
  ],
  files: [
    { project: "booster", dir: "/p/booster-search", path: "frontend/src/recent.ts", at: at(20) },
    { project: "booster", dir: "/p/booster-old", path: "a.go", at: at(15) },
    { project: "gone", dir: "/p/gone", path: "b.go", at: at(14) },
    { project: "booster", dir: "/p/booster", path: "README.md", at: at(5) },
  ],
  folders: [],
};

const ids = (rows: RecentRow[]) => rows.map((r) => r.id);

describe("recentRows", () => {
  const rows = recentRows(list, [session("s1@booster:idle"), session("s2@booster:working")], [booster]);

  test("mixes the sessions and the files, the newest first", () => {
    expect(ids(rows)).toEqual(["session:s2", "file:/p/booster-search:frontend/src/recent.ts", "session:s1", "file:/p/booster:README.md"]);
  });

  test("leaves out an ended session, a removed checkout and a removed Project", () => {
    expect(ids(rows).some((id) => id.includes("gone") || id.includes("old"))).toBe(false);
  });

  test("says where a file is", () => {
    expect(rows.flatMap((r) => (r.kind === "file" ? [r.where] : []))).toEqual(["booster (search), frontend/src", "booster"]);
  });
});

describe("startAt", () => {
  const rows = recentRows(list, [session("s1@booster:idle"), session("s2@booster:working")], [booster]);

  test.each([
    ["the session on the screen is first: the one before it", { session: "s2" }, 1],
    ["the session on the screen is not first: the first", { session: "s1" }, 0],
    ["the Overview shows: the first", {}, 0],
  ])("%s", (_, here, want) => {
    expect(startAt(rows, here)).toBe(want);
  });

  test("the code room's file", () => {
    const files = recentRows({ ...list, sessions: [] }, [], [booster]);
    expect(startAt(files, { session: "s2", file: { dir: "/p/booster-search", path: "frontend/src/recent.ts" } })).toBe(1);
  });

  test("one row alone is the one", () => {
    expect(startAt(rows.slice(0, 1), { session: "s2" })).toBe(0);
  });
});

describe("changedRows", () => {
  test("keeps the core's order and says where each file is", () => {
    const file = (dir: string, path: string): TouchedFile => ({ project: "booster", dir, path, status: "modified", added: 1, removed: 0, at: at(1) });
    const rows = changedRows([file("/p/booster-search", "internal/core/search.go"), file("/p/booster", "go.mod")], [booster]);
    expect(rows.map((r) => r.where)).toEqual(["booster (search), internal/core", "booster"]);
  });
});

test("fileWhere names no branch for the main checkout", () => {
  expect(fileWhere(booster, "/p/booster", "a/b.go")).toBe("booster, a");
});
