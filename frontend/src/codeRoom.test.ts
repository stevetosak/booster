import { afterEach, expect, test, vi } from "vitest";
import { checkoutOf, type OpenFile } from "./code";
import { CodeRoom, idleSave, type Cursor, type TextEvents, type Texts } from "./codeRoom";
import { CoreError, type Entry, type FileText } from "./core";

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

  constructor(files: Record<string, string>) {
    for (const [p, t] of Object.entries(files)) this.files.set(p, t);
  }

  listFiles = async (_p: string, _d: string, folder: string): Promise<Entry[]> => {
    const names = [...this.files.keys()].filter((p) => (folder ? p.startsWith(folder + "/") : true)).map((p) => p.slice(folder ? folder.length + 1 : 0));
    return [...new Set(names.map((n) => n.split("/")[0]))].map((name) => (names.includes(name) ? { name } : { name, dir: true }));
  };

  readFile = async (_p: string, _d: string, path: string): Promise<FileText> => {
    this.reads++;
    await this.readHold;
    const text = this.files.get(path);
    if (text === undefined) throw new CoreError("no such file", 404);
    return { text, version: version(text) };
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
  shown: string | null = null;
  private marks = 0;

  constructor(readonly events: TextEvents) {}

  type(path: string, text: string): void {
    const t = this.texts.get(path)!;
    t.text = text;
    t.mark = ++this.marks;
    this.events.dirty(dir, path, t.mark !== t.saved);
  }

  load(_d: string, path: string, text: string): void {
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
  close(_d: string, path: string): void {
    this.texts.delete(path);
  }
  show(_d: string, path: string | null): void {
    this.shown = path;
  }
  focus(): void {}
  cursor(): Cursor | null {
    return null;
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

test("a file that cannot be opened says why, and opens once it can", async () => {
  const { r, disk, file } = await room({});
  await r.open("gone.go");
  expect(file("gone.go")).toMatchObject({ state: "error", error: "no such file" });
  disk.files.set("gone.go", "now");
  r.changed({ dir, paths: ["gone.go"] });
  await settle();
  expect(file("gone.go")).toMatchObject({ state: "ready", version: version("now") });
});
