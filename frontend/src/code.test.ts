import { describe, expect, test } from "vitest";
import { checkoutOf, isOutside, previewTaken, reduceCode, toSave, treeRows, watchedFolders, type Code, type CodeAction } from "./code";

const dir = "/p/app";
/** An action without its checkout, which the tests give. */
type Here = CodeAction extends infer A ? (A extends unknown ? Omit<A, "dir"> : never) : never;
const run = (...actions: Here[]) => actions.reduce<Code>((c, a) => reduceCode(c, { ...a, dir } as CodeAction), {});
const at = (code: Code) => checkoutOf(code, dir);
const files = (code: Code) => at(code).files.map((f) => f.path);

describe("open files as tabs", () => {
  test("open adds a tab once and shows it", () => {
    const code = run({ type: "open", path: "a.go" }, { type: "open", path: "b.go" }, { type: "open", path: "a.go" });
    expect(files(code)).toEqual(["a.go", "b.go"]);
    expect(at(code).active).toBe("a.go");
  });
  test("close shows the tab that took its place, or the one before", () => {
    const three = run({ type: "open", path: "a" }, { type: "open", path: "b" }, { type: "open", path: "c" }, { type: "select", path: "b" });
    expect(at(reduceCode(three, { type: "close", dir, path: "b" })).active).toBe("c");
    expect(at(reduceCode(three, { type: "close", dir, path: "a" })).active).toBe("b");
    const last = reduceCode(reduceCode(three, { type: "select", dir, path: "c" }), { type: "close", dir, path: "c" });
    expect(at(last).active).toBe("b");
  });
  test("Alt+digit and Ctrl+Tab move between the tabs", () => {
    const code = run({ type: "open", path: "a" }, { type: "open", path: "b" }, { type: "tab", index: 0 });
    expect(at(code).active).toBe("a");
    expect(at(reduceCode(code, { type: "step", dir, step: -1 })).active).toBe("b");
    expect(at(reduceCode(code, { type: "tab", dir, index: 5 })).active).toBe("a");
  });
  test("a review is the file's own tab: Changes shows it as the review, Files in the editor", () => {
    const code = run({ type: "open", path: "a.go" }, { type: "loaded", path: "a.go", version: "v1" }, { type: "dirty", path: "a.go", dirty: true }, { type: "review", path: "a.go" });
    expect(at(code).files).toHaveLength(1);
    expect(at(code).files[0]).toMatchObject({ review: true, dirty: true, version: "v1", base: "" });
    const back = reduceCode(code, { type: "open", dir, path: "a.go" });
    expect(at(back).files[0]).toMatchObject({ review: false, dirty: true });
    const fresh = run({ type: "open", path: "a.go" }, { type: "review", path: "b.go" });
    expect(at(fresh).active).toBe("b.go");
    expect(at(fresh).files.map((f) => [f.path, f.review, f.state])).toEqual([
      ["a.go", false, "loading"],
      ["b.go", true, "loading"],
    ]);
  });
  test("a review opens in the preview tab, which the next review takes until the tab is kept or the file edited", () => {
    const tabs = (code: Code) => at(code).files.map((f) => [f.path, f.review, f.preview]);
    const two = run({ type: "open", path: "main.go" }, { type: "review", path: "a.go" }, { type: "open", path: "z.go" }, { type: "review", path: "b.go" });
    // b.go takes a.go's tab, in its place.
    expect(tabs(two)).toEqual([
      ["main.go", false, false],
      ["b.go", true, true],
      ["z.go", false, false],
    ]);
    expect(at(two).active).toBe("b.go");
    // A file with a tab shows it as its review, and takes no preview tab.
    expect(tabs(reduceCode(two, { type: "review", dir, path: "main.go" }))).toEqual([
      ["main.go", true, false],
      ["b.go", true, true],
      ["z.go", false, false],
    ]);
    // A kept tab stays: the next review opens one of its own.
    const kept = reduceCode(two, { type: "keep", dir, path: "b.go" });
    expect(files(reduceCode(kept, { type: "review", dir, path: "c.go" }))).toEqual(["main.go", "b.go", "z.go", "c.go"]);
    // The editor (F4) keeps it too.
    const edited = reduceCode(two, { type: "open", dir, path: "b.go" });
    expect(tabs(edited)[1]).toEqual(["b.go", false, false]);
    expect(files(reduceCode(edited, { type: "review", dir, path: "c.go" }))).toEqual(["main.go", "b.go", "z.go", "c.go"]);
  });
  test("previewTaken names the preview tab a review takes", () => {
    const one = at(run({ type: "review", path: "a.go" }));
    expect([previewTaken(one, "b.go"), previewTaken(one, "a.go"), previewTaken(at(run({ type: "open", path: "a.go" })), "b.go")]).toEqual(["a.go", null, null]);
  });
  test("a review holds the base it read, or why it cannot", () => {
    const loaded = run({ type: "review", path: "a.go" }, { type: "baseLoaded", path: "a.go", base: "b1" });
    expect(at(loaded).files[0]).toMatchObject({ base: "b1", baseError: "" });
    const failed = reduceCode(loaded, { type: "baseFailed", dir, path: "a.go", base: "b2", error: "not text" });
    expect(at(failed).files[0]).toMatchObject({ base: "b2", baseError: "not text" });
    expect(at(reduceCode(failed, { type: "baseLoaded", dir, path: "a.go", base: "b3" })).files[0]).toMatchObject({ base: "b3", baseError: "" });
  });
  test("each checkout keeps its own tabs", () => {
    const code = reduceCode(run({ type: "open", path: "a" }), { type: "open", dir: "/p/app-x", path: "b" });
    expect(files(code)).toEqual(["a"]);
    expect(checkoutOf(code, "/p/app-x").files.map((f) => f.path)).toEqual(["b"]);
  });
});

describe("saves", () => {
  const read = [{ type: "open", path: "a" }, { type: "loaded", path: "a", version: "v1" }, { type: "dirty", path: "a", dirty: true }] as const;
  test("a file with edits is saved once at a time, and not while it is in a conflict", () => {
    expect(toSave(at(run(...read))).map((f) => f.path)).toEqual(["a"]);
    expect(toSave(at(run(...read, { type: "saving", path: "a" })))).toEqual([]);
    expect(toSave(at(run(...read, { type: "saving", path: "a" }, { type: "refused", path: "a", conflict: "changed" })))).toEqual([]);
    expect(toSave(at(run({ type: "open", path: "a" }, { type: "dirty", path: "a", dirty: true })))).toEqual([]); // not read yet
  });
  test("a save takes the new version; typing during it leaves the file dirty", () => {
    const f = at(run(...read, { type: "saving", path: "a" }, { type: "saved", path: "a", version: "v2", dirty: true })).files[0];
    expect(f).toMatchObject({ version: "v2", dirty: true, saving: false, conflict: "" });
  });
  test("the disk's text replaces the conflict", () => {
    const f = at(run(...read, { type: "conflict", path: "a", conflict: "changed" }, { type: "reloaded", path: "a", version: "v3" })).files[0];
    expect(f).toMatchObject({ version: "v3", dirty: false, conflict: "" });
  });
});

describe("the Files tree", () => {
  const listed = [
    { type: "listed", folder: "", entries: [{ name: "b.go" }, { name: "src", dir: true }, { name: "A.md" }, { name: "dist", dir: true, ignored: true }] },
    { type: "folder", folder: "src" },
  ] as const;
  test("folders first, then files, by name; an open folder's entries under it", () => {
    const rows = treeRows(at(run(...listed, { type: "listed", folder: "src", entries: [{ name: "x10.go" }, { name: "x9.go" }] })).tree);
    expect(rows.map((r) => `${"  ".repeat(r.depth)}${r.name}${r.ignored ? " (ignored)" : ""}`)).toEqual(["dist (ignored)", "src", "  x9.go", "  x10.go", "A.md", "b.go"]);
  });
  test("an open folder that is not read yet loads", () => {
    expect(treeRows(at(run(...listed)).tree).find((r) => r.path === "src")).toMatchObject({ open: true, loading: true });
  });
  test("the watch names the folders the tree shows and those of the open files", () => {
    const code = run(...listed, { type: "folder", folder: "src/deep" }, { type: "open", path: "docs/x.md" });
    expect(watchedFolders(at(code))).toEqual(["", "docs", "src", "src/deep"]);
    const folded = reduceCode(code, { type: "folder", dir, folder: "src" });
    expect(watchedFolders(at(folded))).toEqual(["", "docs"]); // src/deep stays open but does not show
  });
  test("reveal opens the folders around a file", () => {
    expect(at(run({ type: "reveal", path: "a/b/c.go" })).tree.open).toEqual(["a", "a/b"]);
  });
  test("a path outside the checkout is absolute", () => {
    expect([isOutside("/usr/lib/go/src/fmt/print.go"), isOutside("src/a.go"), isOutside("a.go")]).toEqual([true, false, false]);
  });
  test("a file outside the checkout is a tab, but neither watched, in the tree, nor saved", () => {
    const lib = "/usr/lib/go/src/fmt/print.go";
    const code = run(...listed, { type: "open", path: lib }, { type: "loaded", path: lib, version: "v" }, { type: "dirty", path: lib, dirty: true }, { type: "reveal", path: lib });
    expect(files(code)).toEqual([lib]);
    expect(watchedFolders(at(code))).toEqual(["", "src"]);
    expect(at(code).tree.open).toEqual(["src"]);
    expect(toSave(at(code))).toEqual([]);
  });
});

describe("what the watch reports", () => {
  const shown = [{ type: "listed", folder: "", entries: [{ name: "src", dir: true }] }, { type: "folder", folder: "src" }, { type: "open", path: "src/a.go" }] as const;
  test("marks the open files and the shown folders it touches", () => {
    const code = run(...shown, { type: "changed", paths: ["src/a.go", "src/new.go", "elsewhere/x.go"] });
    expect(at(code).stale).toEqual({ files: ["src/a.go"], folders: ["src"] });
    const looked = reduceCode(code, { type: "looked", dir, files: ["src/a.go"], folders: ["src"] });
    expect(at(looked).stale).toEqual({ files: [], folders: [] });
  });
  test("anything changed: every open file and shown folder", () => {
    expect(at(run(...shown, { type: "changed", all: true })).stale).toEqual({ files: ["src/a.go"], folders: ["", "src"] });
  });
  test("a change that touches nothing shown changes nothing", () => {
    const code = run(...shown);
    expect(reduceCode(code, { type: "changed", dir, paths: ["other/x"] })).toBe(code);
  });
});
