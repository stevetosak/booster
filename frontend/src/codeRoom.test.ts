import { afterEach, describe, expect, test, vi } from "vitest";
import { checkoutOf, type OpenFile } from "./code";
import { CodeRoom, idleSave, type Cursor, type Look, type Place, type Preview, type Spot, type Stepped, type Target, type TextEvents, type Texts } from "./codeRoom";
import { CoreError, type ChangedFile, type Changes, type Entry, type FileText } from "./core";

const dir = "/w/app";
const place = { project: "app", dir };

/** A checkout on disk: a file's version is its text with a mark, as good as a hash here. */
class Disk {
  files = new Map<string, string>();
  saves: { path: string; text: string; base: string }[] = [];
  /** A save's answer waits for this while it is set; the file is written before. */
  hold: Promise<void> | null = null;
  /** A read waits for this while it is set, and reads the file after it. */
  readHold: Promise<void> | null = null;
  reads = 0;
  /** The files at each base of the changes. */
  bases: Record<string, Record<string, string>> = {};
  baseReads: { path: string; base: string }[] = [];

  constructor(files: Record<string, string>) {
    for (const [p, t] of Object.entries(files)) this.files.set(p, t);
  }

  listFiles = async (_p: string, _d: string, folder: string): Promise<Entry[]> => {
    const names = [...this.files.keys()].filter((p) => (folder ? p.startsWith(folder + "/") : true)).map((p) => p.slice(folder ? folder.length + 1 : 0));
    return [...new Set(names.map((n) => n.split("/")[0]))].map((name) => (names.includes(name) ? { name } : { name, dir: true }));
  };

  /** Files outside the checkout, by their absolute paths. */
  outside = new Map<string, string>();

  outsideFile = async (path: string): Promise<FileText> => {
    const text = this.outside.get(path);
    if (text === undefined) throw new CoreError("no such file", 404);
    return { text, version: version(text) };
  };

  readFile = async (_p: string, _d: string, path: string): Promise<FileText> => {
    this.reads++;
    await this.readHold;
    const text = this.files.get(path);
    if (text === undefined) throw new CoreError("no such file", 404);
    return { text, version: version(text) };
  };

  baseText = async (_p: string, _d: string, path: string, base: string): Promise<{ text: string }> => {
    this.baseReads.push({ path, base });
    const files = this.bases[base];
    if (!files) throw new CoreError("no such base", 400);
    if (path.endsWith(".png")) throw new CoreError("not a text file", 400);
    return { text: files[path] ?? "" };
  };

  saveFile = async (_p: string, _d: string, path: string, text: string, base: string): Promise<FileText> => {
    this.saves.push({ path, text, base });
    const now = this.files.get(path);
    if (now === undefined ? base !== "" : version(now) !== base) throw new CoreError("the file changed on disk", 409);
    this.files.set(path, text);
    await this.hold;
    return { text, version: version(text) };
  };
}

const version = (text: string) => `v(${text})`;

/** The editor's texts, with typing. */
class FakeTexts implements Texts {
  texts = new Map<string, { text: string; mark: number; saved: number }>();
  bases = new Map<string, string>();
  shown: string | null = null;
  look: Look = { review: false, readOnly: false };
  goTos: [string, Target][] = [];
  /** What the next step through the review's changes does. */
  stepped: Stepped = "end";
  /** Where back or forward goes next. */
  travelTo: { path: string; at: Spot } | null = null;
  /** What showed as each goTo came. */
  shownAtGoTo: (string | null)[] = [];
  serverIdle = 0;
  private marks = 0;

  constructor(readonly events: TextEvents) {}

  type(path: string, text: string): void {
    const t = this.texts.get(path)!;
    t.text = text;
    t.mark = ++this.marks;
    this.events.dirty(dir, path, t.mark !== t.saved);
  }

  load(_p: Place, path: string, text: string): void {
    const mark = ++this.marks;
    this.texts.set(path, { text, mark, saved: mark });
  }
  text(_d: string, path: string) {
    const t = this.texts.get(path);
    return t ? { text: t.text, mark: t.mark } : null;
  }
  saved(_d: string, path: string, mark: number): boolean {
    const t = this.texts.get(path);
    if (!t) return false;
    t.saved = mark;
    return t.mark !== mark;
  }
  reload(_d: string, path: string, text: string): void {
    const t = this.texts.get(path)!;
    t.text = text;
    t.mark = t.saved = ++this.marks;
  }
  base(_d: string, path: string, text: string): void {
    this.bases.set(path, text);
  }
  close(_d: string, path: string): void {
    this.texts.delete(path);
    this.bases.delete(path);
  }
  show(_d: string, path: string | null, look: Look): void {
    this.shown = path;
    this.look = look;
  }
  goTo(_d: string, path: string, at: Target): void {
    this.goTos.push([path, at]);
    this.shownAtGoTo.push(this.shown);
  }
  travel() {
    return this.travelTo;
  }
  symbols() {
    return Promise.resolve([]);
  }
  preview(): Preview {
    return { show() {}, clear() {}, dispose() {} };
  }

  step(): Stepped {
    return this.stepped;
  }
  focus(): void {}
  edit(): boolean {
    return false;
  }
  cursor(): Cursor | null {
    return null;
  }
  selection() {
    return null;
  }
  reviewPlace() {
    return null;
  }
  setServerIdle(ms: number): void {
    this.serverIdle = ms;
  }
  dispose(): void {}
}

/** A code room on the checkout with its editor started. */
async function room(files: Record<string, string>) {
  const disk = new Disk(files);
  let texts!: FakeTexts;
  const r = new CodeRoom(disk, async (_host, events) => (texts = new FakeTexts(events)));
  r.start({} as HTMLElement);
  r.show(place);
  await settle();
  return { r, disk, texts, file: (path: string): OpenFile | undefined => checkoutOf(r.snapshot().code, dir).files.find((f) => f.path === path) };
}

/** Lets every pending promise run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.useRealTimers());

test("a file opens, and an edit is saved when the editor loses the keys", async () => {
  const { r, disk, texts, file } = await room({ "main.go": "one\n" });
  await r.open("main.go");
  expect(texts.shown).toBe("main.go");
  expect(file("main.go")).toMatchObject({ state: "ready", version: version("one\n"), dirty: false });

  texts.type("main.go", "two\n");
  expect(file("main.go")?.dirty).toBe(true);
  texts.events.blur();
  await settle();
  expect(disk.saves).toEqual([{ path: "main.go", text: "two\n", base: version("one\n") }]);
  expect(file("main.go")).toMatchObject({ dirty: false, saving: false, version: version("two\n") });
});

test("the room's end sends the edits it holds to the core", async () => {
  const { r, disk, texts } = await room({ "main.go": "one\n" });
  await r.open("main.go");
  texts.type("main.go", "two\n");
  r.dispose();
  await settle();
  expect(disk.saves).toEqual([{ path: "main.go", text: "two\n", base: version("one\n") }]);
});

test("the tree reads the top folder when the room shows, and a folder when it opens", async () => {
  const { r } = await room({ "a/b.go": "", "c.go": "" });
  expect(checkoutOf(r.snapshot().code, dir).tree.entries[""]).toEqual([{ name: "a", dir: true }, { name: "c.go" }]);
  r.folder("a");
  await settle();
  expect(checkoutOf(r.snapshot().code, dir).tree.entries["a"]).toEqual([{ name: "b.go" }]);
});

test("an agent's change reloads a file without edits, and marks one with edits", async () => {
  const { r, disk, texts, file } = await room({ "a.go": "one\n", "b.go": "one\n" });
  await r.open("a.go");
  await r.open("b.go");
  texts.type("b.go", "mine\n");
  disk.files.set("a.go", "agent\n");
  disk.files.set("b.go", "agent\n");
  r.changed({ dir, paths: ["a.go", "b.go"] });
  await settle();
  expect(texts.texts.get("a.go")?.text).toBe("agent\n");
  expect(file("a.go")).toMatchObject({ dirty: false, version: version("agent\n"), conflict: "" });
  expect(texts.texts.get("b.go")?.text).toBe("mine\n");
  expect(file("b.go")).toMatchObject({ dirty: true, conflict: "changed" });
  // A held save goes nowhere.
  await r.saveAll();
  expect(disk.saves).toEqual([]);
});

test("a removed file's tab closes without edits, and stays marked with them", async () => {
  const { r, disk, texts, file } = await room({ "a.go": "x", "b.go": "x" });
  await r.open("a.go");
  await r.open("b.go");
  texts.type("b.go", "mine");
  disk.files.clear();
  r.changed({ dir, all: true });
  await settle();
  expect(file("a.go")).toBeUndefined();
  expect(texts.texts.has("a.go")).toBe(false);
  expect(file("b.go")?.conflict).toBe("removed");
});

test("a refused save is a conflict; keep mine saves over the disk's version", async () => {
  const { r, disk, texts, file } = await room({ "a.go": "one" });
  await r.open("a.go");
  texts.type("a.go", "mine");
  disk.files.set("a.go", "agent"); // the watch has not reported it yet
  await r.saveAll();
  await settle();
  expect(file("a.go")).toMatchObject({ conflict: "changed", dirty: true, saving: false });

  await r.keepMine("a.go");
  await settle();
  expect(disk.files.get("a.go")).toBe("mine");
  expect(file("a.go")).toMatchObject({ conflict: "", dirty: false, version: version("mine") });
});

test("keep mine makes a removed file again, and take the disk's drops the edits", async () => {
  const { r, disk, texts, file } = await room({ "a.go": "one", "b.go": "one" });
  await r.open("a.go");
  await r.open("b.go");
  texts.type("a.go", "mine");
  texts.type("b.go", "mine");
  disk.files.delete("a.go");
  disk.files.set("b.go", "agent");
  r.changed({ dir, paths: ["a.go", "b.go"] });
  await settle();
  expect(file("a.go")?.conflict).toBe("removed");

  await r.keepMine("a.go");
  expect(disk.files.get("a.go")).toBe("mine");
  await r.takeDisk("b.go");
  expect(texts.texts.get("b.go")?.text).toBe("agent");
  expect(file("b.go")).toMatchObject({ conflict: "", dirty: false, version: version("agent") });
});

test("the watch's report of the room's own save waits for the save", async () => {
  const { r, disk, texts, file } = await room({ "a.go": "one" });
  await r.open("a.go");
  texts.type("a.go", "mine");
  let release!: () => void;
  disk.hold = new Promise((resolve) => (release = resolve));
  const saving = r.saveAll();
  // The core wrote the file, and the watch reports it before the save's answer comes.
  await settle();
  expect(disk.files.get("a.go")).toBe("mine");
  texts.type("a.go", "mine, more");
  const reads = disk.reads;
  r.changed({ dir, paths: ["a.go"] });
  await settle();
  expect(file("a.go")).toMatchObject({ conflict: "", saving: true });
  expect(disk.reads).toBe(reads); // nothing to read until the save answers
  release();
  disk.hold = null;
  await saving;
  await settle();
  expect(file("a.go")).toMatchObject({ conflict: "", dirty: true, version: version("mine") });
});

test("a look that reads while a save starts waits for the save", async () => {
  const { r, disk, texts, file } = await room({ "a.go": "one" });
  await r.open("a.go");
  let readDone!: () => void;
  disk.readHold = new Promise((resolve) => (readDone = resolve));
  r.changed({ dir, paths: ["a.go"] });
  await settle(); // the look reads a.go now
  disk.readHold = null;
  texts.type("a.go", "mine");
  let release!: () => void;
  disk.hold = new Promise((resolve) => (release = resolve));
  const saving = r.saveAll();
  await settle();
  texts.type("a.go", "mine, more");
  readDone(); // the read saw the save's text, which is not the editor's now
  await settle();
  expect(file("a.go")).toMatchObject({ conflict: "", saving: true });
  release();
  await saving;
  await settle();
  expect(file("a.go")).toMatchObject({ conflict: "", dirty: true, version: version("mine") });
});

test("typing while a save runs keeps the file marked", async () => {
  const { r, disk, texts, file } = await room({ "a.go": "one" });
  await r.open("a.go");
  texts.type("a.go", "two");
  let release!: () => void;
  disk.hold = new Promise((resolve) => (release = resolve));
  const saving = r.saveAll();
  texts.type("a.go", "three");
  release();
  await saving;
  expect(disk.files.get("a.go")).toBe("two");
  expect(file("a.go")).toMatchObject({ dirty: true, version: version("two") });
});

test("closing a tab saves it first; one whose edits cannot be saved stays", async () => {
  const { r, disk, texts, file } = await room({ "a.go": "one", "b.go": "one" });
  await r.open("a.go");
  await r.open("b.go");
  texts.type("a.go", "mine");
  expect(await r.close("a.go")).toBe("closed");
  expect(disk.files.get("a.go")).toBe("mine");
  expect(file("a.go")).toBeUndefined();

  texts.type("b.go", "mine");
  disk.files.set("b.go", "agent");
  expect(await r.close("b.go")).toBe("unsaved");
  expect(file("b.go")).toBeDefined();
  r.discard("b.go");
  expect(file("b.go")).toBeUndefined();
  expect(disk.files.get("b.go")).toBe("agent");
});

test("a switch of tab or of checkout saves the edits first", async () => {
  const { r, disk, texts } = await room({ "a.go": "one", "b.go": "one" });
  await r.open("a.go");
  await r.open("b.go");
  texts.type("b.go", "mine");
  r.select("a.go");
  await settle();
  expect(disk.files.get("b.go")).toBe("mine");
  expect(texts.shown).toBe("a.go");

  texts.type("a.go", "mine");
  r.show(null);
  await settle();
  expect(disk.files.get("a.go")).toBe("mine");
  expect(texts.shown).toBeNull();
});

test("an edit is saved after a while without typing", async () => {
  const { r, disk, texts } = await room({ "a.go": "one" });
  await r.open("a.go");
  vi.useFakeTimers();
  texts.type("a.go", "mine");
  vi.advanceTimersByTime(idleSave - 1);
  expect(disk.saves).toEqual([]);
  vi.advanceTimersByTime(1);
  vi.useRealTimers();
  await settle();
  expect(disk.files.get("a.go")).toBe("mine");
  void r;
});

test("with the autosave off, an edit waits for Ctrl+S, or for the end of its tab", async () => {
  const { r, disk, texts } = await room({ "a.go": "one", "b.go": "two" });
  r.setPrefs({ autosave: false, serverIdle: 60_000 });
  expect(texts.serverIdle).toBe(60_000);
  await r.open("a.go");
  vi.useFakeTimers();
  texts.type("a.go", "mine");
  vi.advanceTimersByTime(idleSave * 2);
  texts.events.blur();
  r.blurred(); // the window lost the keys
  vi.useRealTimers();
  await settle();
  await r.open("b.go"); // another tab
  r.show(null); // and another room
  r.show(place);
  await settle();
  expect(disk.saves).toEqual([]);
  await r.saveAll();
  expect(disk.files.get("a.go")).toBe("mine");
  texts.type("a.go", "mine again");
  await r.close("a.go");
  expect(disk.files.get("a.go")).toBe("mine again");
});

test("a file that cannot be opened says why, and opens once it can", async () => {
  const { r, disk, file } = await room({});
  await r.open("gone.go");
  expect(file("gone.go")).toMatchObject({ state: "error", error: "no such file" });
  disk.files.set("gone.go", "now");
  r.changed({ dir, paths: ["gone.go"] });
  await settle();
  expect(file("gone.go")).toMatchObject({ state: "ready", version: version("now") });
});

test("the spot of a file whose text is in reaches the editor before the file shows, so that it shows there at once", async () => {
  const { r, texts } = await room({ "a.go": "a", "b.go": "b" });
  await r.open("a.go");
  await r.open("b.go");
  await r.open("a.go", { line: 3, column: 1 });
  expect(texts.shown).toBe("a.go");
  expect(texts.goTos).toEqual([["a.go", { line: 3, column: 1 }]]);
  expect(texts.shownAtGoTo).toEqual(["b.go"]);
});

test("back and forward open the place the editor gives, also in a tab that was closed", async () => {
  const { r, texts, file } = await room({ "a.go": "a", "b.go": "b" });
  await r.open("a.go");
  await r.open("b.go");
  await r.close("a.go");
  r.travel(-1); // the editor has no place to go to
  await settle();
  expect(texts.shown).toBe("b.go");
  texts.travelTo = { path: "a.go", at: { line: 7, column: 2 } };
  r.travel(-1);
  await settle();
  expect(file("a.go")?.state).toBe("ready");
  expect(texts.shown).toBe("a.go");
  expect(texts.goTos).toEqual([["a.go", { line: 7, column: 2 }]]);
});

test("a definition opens its file at the spot: by its path in the checkout, or read-only by its absolute path outside it", async () => {
  const { r, disk, texts, file } = await room({ "main.go": "package main", "util.go": "package main" });
  const lib = "/usr/lib/go/src/fmt/print.go";
  disk.outside.set(lib, "package fmt");
  texts.events.navigate(`${dir}/util.go`, { line: 4, column: 5, end: 11 });
  await settle();
  expect(texts.shown).toBe("util.go");
  expect(texts.look.readOnly).toBe(false);
  texts.events.navigate(lib, { line: 3, column: 5 });
  await settle();
  expect(file(lib)?.state).toBe("ready");
  expect(texts.shown).toBe(lib);
  expect(texts.look.readOnly).toBe(true);
  expect(texts.goTos).toEqual([
    ["util.go", { line: 4, column: 5, end: 11 }],
    [lib, { line: 3, column: 5 }],
  ]);
  // A change on disk reloads it, as any tab.
  disk.outside.set(lib, "package fmt // new");
  r.changed({ dir, all: true });
  await settle();
  expect(texts.text(dir, lib)?.text).toBe("package fmt // new");
  // It is never saved, should an edit get in.
  texts.type(lib, "package fmt // mine");
  await r.saveAll();
  await r.close(lib);
  expect(disk.saves).toEqual([]);
});

describe("the review", () => {
  const change = (path: string, more: Partial<ChangedFile> = {}): ChangedFile => ({ path, status: "modified", added: 1, removed: 1, ...more });
  const list = (base: string, ...files: ChangedFile[]): Changes => ({ dir, base, since: "main", files });

  test("a review shows the file's own text beside its text at the list's base, read-only; F4 edits it in the same tab", async () => {
    const { r, disk, texts, file } = await room({ "a.go": "new\n" });
    disk.bases = { b1: { "a.go": "old\n" } };
    r.changes(list("b1", change("a.go")));
    await r.review("a.go");
    await settle();
    expect(file("a.go")).toMatchObject({ review: true, preview: true, state: "ready", base: "b1" });
    expect(texts.bases.get("a.go")).toBe("old\n");
    expect(texts.shown).toBe("a.go");
    expect(texts.look).toEqual({ review: true, readOnly: true });
    expect(texts.goTos).toEqual([["a.go", "first"]]);

    r.editReview();
    expect(file("a.go")).toMatchObject({ review: false, preview: false });
    expect(texts.look).toEqual({ review: false, readOnly: false });
    expect(checkoutOf(r.snapshot().code, dir).files).toHaveLength(1);
    texts.type("a.go", "newer\n");
    texts.events.blur();
    await settle();
    expect(disk.files.get("a.go")).toBe("newer\n");
  });

  test("the next review takes the preview tab, and its text goes; a kept tab stays", async () => {
    const { r, disk, texts } = await room({ "a.go": "a\n", "b.go": "b\n", "c.go": "c\n" });
    disk.bases = { b1: {} };
    r.changes(list("b1", change("a.go"), change("b.go"), change("c.go")));
    await r.review("a.go");
    await settle();
    texts.stepped = "end";
    r.change(1); // F7 past the last change: the next file
    await settle();
    expect(checkoutOf(r.snapshot().code, dir).files.map((f) => f.path)).toEqual(["b.go"]);
    expect(texts.text(dir, "a.go")).toBeNull();

    r.keep("b.go");
    await r.review("c.go");
    await settle();
    expect(checkoutOf(r.snapshot().code, dir).files.map((f) => [f.path, f.preview])).toEqual([
      ["b.go", false],
      ["c.go", true],
    ]);
  });

  test("the review shows nothing until its base is in, and reads it again when the base moves", async () => {
    const { r, disk, texts, file } = await room({ "a.go": "new\n" });
    disk.bases = { b1: { "a.go": "old\n" }, b2: { "a.go": "older\n" } };
    await r.review("a.go"); // before the first list
    expect(texts.shown).toBeNull();
    r.changes(list("b1", change("a.go")));
    await settle();
    expect(texts.shown).toBe("a.go");
    r.changes(list("b1", change("a.go", { added: 2 })));
    await settle();
    expect(disk.baseReads).toHaveLength(1); // the same base is not read again
    r.changes(list("b2", change("a.go")));
    await settle();
    expect(file("a.go")?.base).toBe("b2");
    expect(texts.bases.get("a.go")).toBe("older\n");
    r.changes({ dir: "/w/other", base: "b9", files: [] }); // another checkout's
    await settle();
    expect(disk.baseReads).toHaveLength(2);
  });

  test("a base that cannot be read says why, and the review shows nothing", async () => {
    const { r, disk, texts, file } = await room({ "logo.png": "png" });
    disk.bases = { b1: {} };
    r.changes(list("b1", change("logo.png", { binary: true })));
    await r.review("logo.png");
    await settle();
    expect(file("logo.png")).toMatchObject({ base: "b1", baseError: "not a text file" });
    expect(texts.shown).toBeNull();
  });

  test("a new file's review shows its own text alone, as added", async () => {
    const { r, disk, texts } = await room({ "new.go": "fresh\n" });
    disk.bases = { b1: {} };
    r.changes(list("b1", change("new.go", { status: "untracked", removed: 0 })));
    await r.review("new.go");
    await settle();
    expect(texts.shown).toBe("new.go");
    expect(texts.look).toEqual({ review: true, readOnly: true, side: "added" });
  });

  test("a removed file's review: its base alone, which cannot be edited, until the file comes back", async () => {
    const { r, disk, texts, file } = await room({});
    disk.bases = { b1: { "gone.go": "old\n" } };
    r.changes(list("b1", change("gone.go", { status: "removed", added: 0 })));
    await r.review("gone.go");
    await settle();
    expect(file("gone.go")).toMatchObject({ state: "ready", version: "", review: true });
    expect(texts.text(dir, "gone.go")?.text).toBe("");
    expect(texts.look).toEqual({ review: true, readOnly: true, side: "removed" });

    r.changed({ dir, all: true }); // it is still not on disk: the tab stays
    await settle();
    expect(file("gone.go")).toBeDefined();

    disk.files.set("gone.go", "back\n");
    r.changed({ dir, paths: ["gone.go"] });
    await settle();
    expect(file("gone.go")).toMatchObject({ version: version("back\n") });
    expect(texts.text(dir, "gone.go")?.text).toBe("back\n");
    r.editReview(); // on disk again: F4 edits it
    expect(texts.look.readOnly).toBe(false);
  });

  test("F7 goes through a review's changes and on to the next file's first change; Shift+F7 back to the last change of the file before", async () => {
    const { r, disk, texts } = await room({ "a.go": "a", "b.png": "png", "c.go": "c" });
    disk.bases = { b1: {} };
    r.changes(list("b1", change("a.go"), change("b.png", { binary: true }), change("c.go")));
    await r.review("a.go");
    await settle();
    const active = () => checkoutOf(r.snapshot().code, dir).active;
    expect(r.reviewing()).toBe(true);

    texts.stepped = "moved";
    r.change(1);
    texts.stepped = "pending"; // the diff is not worked out yet
    r.change(1);
    expect(active()).toBe("a.go");

    texts.stepped = "end";
    r.change(1);
    await settle();
    expect(active()).toBe("c.go"); // a binary file has no review
    expect(texts.goTos[texts.goTos.length - 1]).toEqual(["c.go", "first"]);
    r.change(1);
    await settle();
    expect(active()).toBe("c.go"); // the last change of the last file
    r.change(-1);
    await settle();
    expect(active()).toBe("a.go");
    expect(texts.goTos[texts.goTos.length - 1]).toEqual(["a.go", "last"]);

    await r.open("a.go");
    expect(r.reviewing()).toBe(false);
    r.change(1); // not in a review
    expect(active()).toBe("a.go");
  });
});
