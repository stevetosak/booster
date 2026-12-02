import { expect, test } from "vitest";
import { agentsIn, changeRows, changesAt, fileAfter, firstToReview, reviewNote, reviewSide, totals } from "./changes";
import type { ChangedFile, Changes, Session } from "./core";

const file = (path: string, more: Partial<ChangedFile> = {}): ChangedFile => ({ path, status: "modified", added: 1, removed: 0, ...more });
const list = (...files: ChangedFile[]): Changes => ({ dir: "/w/app", base: "b", since: "main", files });

test("a list of another checkout is not this one's", () => {
  const c = list();
  expect(changesAt(c, "/w/app")).toBe(c);
  expect(changesAt(c, "/w/other")).toBeNull();
  expect(changesAt(c, undefined)).toBeNull();
  expect(changesAt(null, "/w/app")).toBeNull();
});

test("the totals count the files and their lines; a binary file has none", () => {
  expect(totals(list(file("a.go", { added: 3, removed: 2 }), file("b.png", { added: 0, binary: true }), file("c.go", { status: "removed", added: 0, removed: 4 })))).toEqual({
    files: 3,
    added: 3,
    removed: 6,
  });
});

test("the rows name the folder of two files of one name only", () => {
  const rows = changeRows(list(file("index.ts"), file("src/index.ts"), file("src/main.go")));
  expect(rows.map((r) => [r.name, r.folder])).toEqual([
    ["index.ts", "/"],
    ["index.ts", "src"],
    ["main.go", ""],
  ]);
});

test("the agents of a checkout: its sessions, without its shells", () => {
  const s = (id: string, kind: Session["kind"], worktree: string, name: string): Session => ({ id, kind, dir: worktree, worktree, name, title: "", size: { cols: 80, rows: 24 }, started: "" });
  const sessions = [s("1", "claude", "/w/app", "Stop the core"), s("2", "shell", "/w/app", "zsh"), s("3", "pi", "/w/app", "Tests"), s("4", "claude", "/w/main", "Other")];
  expect(agentsIn("/w/app", sessions)).toEqual(["Stop the core", "Tests"]);
});

test("a review's head says how its file changed, and since when", () => {
  const c = list(file("a.go"), file("b.go", { status: "untracked" }), file("c.go", { status: "removed" }));
  expect(reviewNote(c, "a.go")).toBe("changed since main");
  expect(reviewNote(c, "b.go")).toBe("new since main");
  expect(reviewNote(c, "c.go")).toBe("removed since main");
  expect(reviewNote(c, "d.go")).toBe("no changes since main");
  const main = { ...c, since: undefined };
  expect(reviewNote(main, "a.go")).toBe("changed, not committed");
  expect(reviewNote(main, "d.go")).toBe("no changes that are not committed");
  expect(reviewNote(null, "a.go")).toBe("");
});

test("the review goes from file to file in the list's order, past binary files, and stops at the ends", () => {
  const c = list(file("a.go"), file("b.png", { binary: true }), file("c.go"), file("d.go"));
  expect(firstToReview(c)).toBe("a.go");
  expect(fileAfter(c, "a.go", 1)).toBe("c.go");
  expect(fileAfter(c, "c.go", -1)).toBe("a.go");
  expect(fileAfter(c, "d.go", 1)).toBeNull();
  expect(fileAfter(c, "a.go", -1)).toBeNull();
  // A file that is no longer in the list, as after its change was undone.
  expect(fileAfter(c, "b.go", 1)).toBe("c.go");
  expect(fileAfter(c, "b.go", -1)).toBe("a.go");
  expect(firstToReview(list(file("logo.png", { binary: true })))).toBeNull();
});

test("a file new or removed since the base is reviewed on its one side, a changed one as a split", () => {
  const c = list(file("a.go"), file("b.go", { status: "untracked" }), file("c.go", { status: "added" }), file("d.go", { status: "removed" }));
  expect(reviewSide(c, "a.go")).toBeUndefined();
  expect(reviewSide(c, "b.go")).toBe("added");
  expect(reviewSide(c, "c.go")).toBe("added");
  expect(reviewSide(c, "d.go")).toBe("removed");
  expect(reviewSide(c, "e.go")).toBeUndefined();
  expect(reviewSide(null, "a.go")).toBeUndefined();
});
