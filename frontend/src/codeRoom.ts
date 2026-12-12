/**
 * The code room's work: it opens, saves and reloads the files of a checkout
 * through the core, and keeps the editor's texts and the room's state in step.
 * The state is reduceCode's; the texts live in the editor, which loads only
 * when the code room first shows. Saves are like JetBrains': when the editor
 * loses the keys, at a tab, room or checkout switch, when the window loses
 * the keys, after a while without typing, and on Ctrl+S. A save that the core
 * refuses, because the file changed on disk, waits for the Operator's choice.
 *
 * A review is a mode of a file's tab: the file's text beside its text at the
 * base of the checkout's changes, which the room reads again when the base
 * moves. It is read-only, so a stray key changes nothing; F4 turns it into
 * the file's editor at the same line. A file that is new or removed since the
 * base shows on its one side alone: a removed file as its base text. A review
 * opens in the checkout's preview tab, which the next review takes, until the
 * file is edited or the tab is kept.
 */

import { changesAt, fileAfter, reviewSide } from "./changes";
import { checkoutOf, isOutside, previewTaken, reduceCode, toSave, type CheckoutState, type Code, type CodeAction, type OpenFile } from "./code";
import { CoreError, type Changes, type Core, type FileChanges, type FileText, type Hit } from "./core";
import type { ReviewPlace } from "./editor/diff";
import { idleStop, type ServerState } from "./editor/servers";
import type { ShellKey } from "./shellKeys";

/** Where the cursor is, the language of the file and the state of its language server; null for a language with none. */
export interface Cursor {
  line: number;
  column: number;
  language: string;
  server: ServerState | null;
}

/** How a text shows: alone, or as a review beside its base; read-only for a file that is not on disk. */
export interface Look {
  review: boolean;
  readOnly: boolean;
  /** The one side a review shows alone, for a file new or removed since the base. */
  side?: "added" | "removed";
}

/** A place in a file: a line from 1, and the columns of what to select there as string offsets in the line. */
export interface Spot {
  line: number;
  column: number;
  end?: number;
}

/** Where a file goes once it shows: a review's first or last change, or a spot. */
export type Target = "first" | "last" | Spot;

/** A read-only editor that shows a line of a file, with its matches marked. */
export interface Preview {
  show(dir: string, path: string, text: string, line: number, columns: readonly (readonly [number, number])[]): void;
  /** Shows nothing. */
  clear(): void;
  dispose(): void;
}

/** What a step through a review's changes did: moved to a change, found none that way, or waits for the diff. */
export type Stepped = "moved" | "end" | "pending";

/** The editor's texts, one per checkout and path, as the code room uses them. */
export interface Texts {
  /** Puts a file of a checkout's in, with its text as it was read from disk: it holds no edits. */
  load(place: Place, path: string, text: string): void;
  /** The text now, and its mark: the same mark is the same text, also after an undo. */
  text(dir: string, path: string): { text: string; mark: number } | null;
  /** The text at mark is on disk now; true when the text holds edits after it. */
  saved(dir: string, path: string, mark: number): boolean;
  /** Puts the text on disk in, with the smallest edit, as the saved text. */
  reload(dir: string, path: string, text: string): void;
  /** Puts in a file's text at the base of the changes, for its review; it cannot be edited. */
  base(dir: string, path: string, text: string): void;
  /** Drops a file's text and its base. */
  close(dir: string, path: string): void;
  /** Shows a text, or none. */
  show(dir: string, path: string | null, look: Look): void;
  /** A file goes to a spot once it shows, or its review to its first or last change. */
  goTo(dir: string, path: string, at: Target): void;
  /** Goes to the next change of the review on the screen, or with step -1 the one before. */
  step(step: 1 | -1): Stepped;
  /**
   * The place before the last jump in a checkout, or with step 1 the place
   * after it, which the next show of its file is at; null when there is none.
   */
  travel(dir: string, step: 1 | -1): { path: string; at: Spot } | null;
  focus(): void;
  /** Undoes or redoes in the editor that has the keys; false when none has them. */
  edit(key: ShellKey): boolean;
  cursor(): Cursor | null;
  /** The selected code of the text on the screen (the right side of a review); null for none. */
  selection(): Selected | null;
  /** Where the review on the screen is; null while none shows or its diff is not worked out. */
  reviewPlace(): ReviewPlace | null;
  /** A preview editor in host, with the same look. */
  preview(host: HTMLElement): Preview;
  /** A checkout's symbols that match a query, from its language servers, which start for it. */
  symbols(place: Place, query: string, signal: AbortSignal): Promise<FoundSymbol[]>;
  /** How long a language server runs after the last file of its language closes. */
  setServerIdle(ms: number): void;
  dispose(): void;
}

/** Selected code, as Ask about code quotes it. */
export interface Selected {
  /** The file's path in the checkout. */
  path: string;
  /** The first and the last line, from 1. */
  from: number;
  to: number;
  /** The selected lines, whole; a selection inside one line, as it is. */
  text: string;
  /** The editor's language id. */
  language: string;
}

/** The usages of a symbol, as their popup lists them: find in files' hits; null while the servers find them. */
export interface Usages {
  /** Each search of usages has its own. */
  id: number;
  /** The symbol. */
  name: string;
  /** The checkout whose files the hits' paths are in. */
  dir: string;
  hits: Hit[] | null;
  /** Why they cannot be found. */
  error: string;
}

/** A symbol of a checkout, as Search Everywhere lists it: its file by its path in the checkout, and its spot there. */
export interface FoundSymbol {
  name: string;
  /** The language server protocol's SymbolKind. */
  kind: number;
  /** What holds it, as a type or a package; may be empty. */
  container: string;
  path: string;
  at: Spot;
}

/** What the editor tells the code room. */
export interface TextEvents {
  /** The text of a file now holds, or no longer holds, edits that are not saved. */
  dirty(dir: string, path: string, dirty: boolean): void;
  /** The editor lost the keys. */
  blur(): void;
  /** The cursor moved, the language changed, or the review's diff was worked out again. */
  cursor(): void;
  /** A definition or a usage leads to a spot in a file that no editor shows, by its absolute path. */
  navigate(path: string, at: Spot): void;
  /** A search of a symbol's usages starts (with no hits), or ends. */
  usages(u: Usages): void;
}

/** A Project's checkout, by its folder. */
export interface Place {
  project: string;
  dir: string;
}

export interface CodeSnapshot {
  code: Code;
  /** "loading" while Monaco loads; "ready" once it runs. */
  editor: "none" | "loading" | "ready";
  /** Why the editor cannot start. */
  editorError: string;
  /** The last changes the core sent: of the checkout the window shows, or of the one it showed before. */
  changes: Changes | null;
  /** The last search of usages. */
  usages: Usages | null;
}

/** What closing a file did: closed, or kept because its edits cannot be saved now. */
export type Closed = "closed" | "unsaved";

/** How long after the last edit an edit is saved, when nothing else saved it. */
export const idleSave = 15_000;

/** A checkout's files, as the room reads and saves them. */
export type CheckoutFiles = Pick<Core, "listFiles" | "readFile" | "outsideFile" | "saveFile" | "baseText">;

const keyOf = (dir: string, path: string) => `${dir}\n${path}`;

const sameServer = (a: ServerState | null | undefined, b: ServerState | null | undefined) => JSON.stringify(a) === JSON.stringify(b);

export class CodeRoom {
  private snap: CodeSnapshot = { code: {}, editor: "none", editorError: "", changes: null, usages: null };
  private readonly listeners = new Set<() => void>();
  private readonly cursorListeners = new Set<() => void>();
  private cursorNow: Cursor | null = null;
  private reviewNow: ReviewPlace | null = null;
  private texts: Texts | null = null;
  private readonly waiting: ((t: Texts) => void)[] = [];
  private place: Place | null = null;
  /** The Project of each checkout the room showed: a save needs it. */
  private readonly projects = new Map<string, string>();
  private readonly saves = new Map<string, Promise<boolean>>();
  /** The base that each review reads now. */
  private readonly baseReads = new Map<string, string>();
  private refreshing = false;
  private again = false;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private prefs = { autosave: true, serverIdle: idleStop };

  constructor(
    private readonly core: CheckoutFiles,
    private readonly loadEditor: EditorLoader,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): CodeSnapshot => this.snap;

  readonly subscribeCursor = (listener: () => void): (() => void) => {
    this.cursorListeners.add(listener);
    return () => this.cursorListeners.delete(listener);
  };

  readonly cursor = (): Cursor | null => this.cursorNow;

  /** Where the review on the screen is; it changes with the cursor. */
  readonly reviewPlace = (): ReviewPlace | null => this.reviewNow;

  /** Starts the editor in host, once. */
  start(host: HTMLElement): void {
    if (this.snap.editor !== "none") return;
    this.set({ editor: "loading", editorError: "" });
    this.loadEditor(host, this.events).then(
      (t) => this.attach(t),
      (e: unknown) => this.set({ editor: "none", editorError: message(e) }),
    );
  }

  /** Follows the settings: the save after an idle time and when the editor loses the keys, and the servers' idle time. */
  setPrefs(prefs: { autosave: boolean; serverIdle: number }): void {
    this.prefs = prefs;
    if (!prefs.autosave) clearTimeout(this.idle);
    this.texts?.setServerIdle(prefs.serverIdle);
  }

  /** Takes the editor's texts; the tests give their own. */
  attach(texts: Texts): void {
    this.texts = texts;
    texts.setServerIdle(this.prefs.serverIdle);
    this.set({ editor: "ready" });
    for (const w of this.waiting.splice(0)) w(texts);
    this.sync();
    if (this.place) texts.focus();
  }

  /** The checkout on the screen, null when the code room is not; the one it leaves is saved, as at a blur. */
  show(place: Place | null): void {
    const before = this.place;
    if (before?.dir === place?.dir && before?.project === place?.project) return;
    this.place = place;
    if (before) this.autosave(before.dir);
    if (place) {
      this.projects.set(place.dir, place.project);
      // The room did not watch this checkout while it was away.
      this.dispatch({ type: "changed", dir: place.dir, all: true });
      void this.refresh();
    }
    this.sync();
  }

  /** The state of the checkout on the screen. */
  checkout(): CheckoutState | null {
    return this.place && checkoutOf(this.snap.code, this.place.dir);
  }

  /** What the watch reported. */
  changed(changes: FileChanges): void {
    this.dispatch({ type: "changed", dir: changes.dir, paths: changes.paths, all: changes.all });
    if (changes.dir === this.place?.dir) void this.refresh();
  }

  /** Opens a file as a tab, or shows its tab, in the editor; at a spot when one is given. */
  async open(path: string, at?: Spot): Promise<void> {
    const place = this.place;
    if (!place) return;
    const had = this.file(place.dir, path);
    // The spot goes first, so that a file whose text is in shows at it at once: one jump, not two.
    if (at && this.texts) this.texts.goTo(place.dir, path, at);
    else if (at) void this.editor().then((t) => t.goTo(place.dir, path, at));
    this.switchTo({ type: "open", dir: place.dir, path });
    if (!had) await this.read(place, path);
  }

  /** Goes back to the place before the last jump in the checkout, or with step 1 forward again; a closed file opens again. */
  travel(step: 1 | -1): void {
    const place = this.place;
    const to = place && this.texts?.travel(place.dir, step);
    if (to) void this.open(to.path, to.at);
  }

  /** A preview editor in host, once the editor runs. */
  preview(host: HTMLElement): Promise<Preview> {
    return this.editor().then((t) => t.preview(host));
  }

  /** A checkout's symbols that match a query, once the editor runs. */
  async symbols(place: Place, query: string, signal: AbortSignal): Promise<FoundSymbol[]> {
    return (await this.editor()).symbols(place, query, signal);
  }

  /** Opens a file's review, or shows it, at its first change or with at "last" its last; a new one takes the preview tab. */
  async review(path: string, at: "first" | "last" = "first"): Promise<void> {
    const place = this.place;
    if (!place) return;
    const had = this.file(place.dir, path);
    const taken = previewTaken(checkoutOf(this.snap.code, place.dir), path);
    this.switchTo({ type: "review", dir: place.dir, path });
    if (taken) this.texts?.close(place.dir, taken);
    void this.editor().then((t) => t.goTo(place.dir, path, at));
    this.readBases(place.dir);
    if (!had) await this.read(place, path);
  }

  /** The changes the core sent, of whichever checkout: the reviews of that checkout read a base that moved. */
  changes(c: Changes): void {
    this.set({ changes: c });
    this.readBases(c.dir);
  }

  /** The tab on the screen is a review. */
  reviewing(): boolean {
    return !!this.active()?.review;
  }

  /** Turns the review on the screen into the file's editor, which keeps the review's line (F4); a removed file has none. */
  editReview(): void {
    const f = this.active();
    if (f?.review && f.version !== "") void this.open(f.path);
  }

  /** Keeps a preview tab: the next review opens a tab of its own. */
  keep(path: string): void {
    if (this.place) this.dispatch({ type: "keep", dir: this.place.dir, path });
  }

  /**
   * Goes to the next change of the review on the screen, or with step -1 the
   * one before; past the last one, to the next file's review in the list of
   * changes, at its first change (the file before: at its last).
   */
  change(step: 1 | -1): void {
    const place = this.place;
    const c = this.checkout();
    const f = c?.files.find((f) => f.path === c.active);
    if (!place || !f?.review) return;
    if (f.state === "loading" || (f.state === "ready" && !f.base)) return; // not on the screen yet
    if (f.state === "ready" && !f.baseError && this.texts?.step(step) !== "end") return;
    const list = changesAt(this.snap.changes, place.dir);
    const next = list && fileAfter(list, f.path, step);
    if (next) void this.review(next, step > 0 ? "first" : "last");
  }

  select(path: string): void {
    this.switchTo({ type: "select", dir: "", path });
  }

  tab(index: number): void {
    this.switchTo({ type: "tab", dir: "", index });
  }

  step(step: number): void {
    this.switchTo({ type: "step", dir: "", step });
  }

  /** Shows another tab, or another look of this one; the edits of the checkout are saved first, as at a blur. */
  private switchTo(a: CodeAction): void {
    if (!this.place) return;
    this.autosave(this.place.dir);
    this.dispatch({ ...a, dir: this.place.dir });
  }

  /** Closes a file's tab once its edits are saved; "unsaved" when they cannot be, and the tab stays. */
  async close(path: string): Promise<Closed> {
    const place = this.place;
    const f = place && this.file(place.dir, path);
    if (!place || !f) return "closed";
    if (f.dirty && !(await this.save(place.dir, path))) return "unsaved";
    this.discard(path, place.dir);
    return "closed";
  }

  /** Closes a file's tab, with its edits. */
  discard(path: string, dir = this.place?.dir): void {
    if (dir === undefined) return;
    this.texts?.close(dir, path);
    this.dispatch({ type: "close", dir, path });
  }

  /** Opens or folds a folder of the tree, and reads it when it opens. */
  folder(folder: string, open?: boolean): void {
    const place = this.place;
    if (!place) return;
    this.dispatch({ type: "folder", dir: place.dir, folder, open });
    this.readFolders(place);
  }

  /** Opens the tree around a path: the active file's when none is given. */
  reveal(path?: string): void {
    const place = this.place;
    const target = path ?? (place && checkoutOf(this.snap.code, place.dir).active);
    if (!place || !target) return;
    this.dispatch({ type: "reveal", dir: place.dir, path: target });
    this.readFolders(place);
  }

  /** The editor or the window lost the keys. */
  blurred(): void {
    this.autosave();
  }

  /** Saves the edits of a checkout on its own, unless the Operator saves them alone. */
  private autosave(dir?: string): void {
    if (this.prefs.autosave) void this.saveAll(dir);
  }

  /** Saves every file of a checkout that holds edits and may be saved now. */
  async saveAll(dir = this.place?.dir): Promise<void> {
    if (dir === undefined) return;
    clearTimeout(this.idle);
    await Promise.all(toSave(checkoutOf(this.snap.code, dir)).map((f) => this.save(dir, f.path)));
  }

  /** Saves every checkout's files that hold edits and may be saved now. */
  async saveEvery(): Promise<void> {
    await Promise.all(Object.keys(this.snap.code).map((dir) => this.saveAll(dir)));
  }

  /** The Operator takes the text on disk over the editor's edits. */
  async takeDisk(path: string): Promise<void> {
    const place = this.place;
    if (!place) return;
    const disk = await this.readDisk(place, path);
    if (disk === undefined) return;
    if (disk === null) return this.discard(path, place.dir);
    if (!this.file(place.dir, path)) return;
    this.texts?.reload(place.dir, path, disk.text);
    this.dispatch({ type: "reloaded", dir: place.dir, path, version: disk.version });
  }

  /** The Operator keeps the editor's text and saves it over the disk's, or makes a removed file again. */
  async keepMine(path: string): Promise<void> {
    const place = this.place;
    if (!place) return;
    const disk = await this.readDisk(place, path);
    if (disk === undefined || !this.file(place.dir, path)) return;
    this.dispatch({ type: "base", dir: place.dir, path, version: disk?.version ?? "" });
    await this.save(place.dir, path);
  }

  focus(): void {
    this.texts?.focus();
  }

  /** Undoes or redoes in the editor that has the keys; false when none has them. */
  edit(key: ShellKey): boolean {
    return this.texts?.edit(key) ?? false;
  }

  /** The selected code of the text on the screen; null for none. */
  selection(): Selected | null {
    return this.texts?.selection() ?? null;
  }

  /** Ends the editor; the edits it holds are sent to the core first. */
  dispose(): void {
    void this.saveEvery();
    clearTimeout(this.idle);
    this.texts?.dispose();
    this.texts = null;
  }

  private readonly events: TextEvents = {
    dirty: (dir, path, dirty) => {
      this.dispatch({ type: "dirty", dir, path, dirty });
      if (dirty && this.prefs.autosave) {
        clearTimeout(this.idle);
        this.idle = setTimeout(() => void this.saveAll(), idleSave);
      }
    },
    blur: () => this.blurred(),
    cursor: () => {
      const c = this.texts?.cursor() ?? null;
      const r = this.texts?.reviewPlace() ?? null;
      const now = this.cursorNow;
      const sameCursor = c?.line === now?.line && c?.column === now?.column && c?.language === now?.language && sameServer(c?.server, now?.server);
      const sameReview = r?.at === this.reviewNow?.at && r?.of === this.reviewNow?.of;
      if (sameCursor && sameReview) return;
      if (!sameCursor) this.cursorNow = c;
      if (!sameReview) this.reviewNow = r;
      for (const l of this.cursorListeners) l();
    },
    navigate: (path, at) => {
      const place = this.place;
      if (place) void this.open(path.startsWith(`${place.dir}/`) ? path.slice(place.dir.length + 1) : path, at);
    },
    usages: (u) => {
      // A search's end counts only while it is the last one.
      if ((u.hits === null && !u.error) || this.snap.usages?.id === u.id) this.set({ usages: u });
    },
  };

  /** Saves a file; true when it holds no edits that are not saved afterwards. */
  private save(dir: string, path: string): Promise<boolean> {
    const key = keyOf(dir, path);
    const running = this.saves.get(key);
    if (running) return running;
    const f = this.file(dir, path);
    const project = this.projects.get(dir);
    const t = this.texts?.text(dir, path);
    if (!f?.dirty || isOutside(path)) return Promise.resolve(true);
    if (f.state !== "ready" || f.conflict || !project || !t) return Promise.resolve(false);
    this.dispatch({ type: "saving", dir, path });
    const done = this.core.saveFile(project, dir, path, t.text, f.version).then(
      (r) => {
        const dirty = this.texts?.saved(dir, path, t.mark) ?? true;
        this.dispatch({ type: "saved", dir, path, version: r.version, dirty });
        return !dirty;
      },
      (e: unknown) => {
        if (e instanceof CoreError && e.status === 409) {
          this.dispatch({ type: "refused", dir, path, conflict: "changed" });
          // Reading it again tells a change from a removal.
          this.dispatch({ type: "changed", dir, paths: [path] });
        } else {
          this.dispatch({ type: "saveFailed", dir, path, error: message(e) });
        }
        return false;
      },
    );
    this.saves.set(key, done);
    void done.finally(() => {
      this.saves.delete(key);
      // A change the watch reported while the save ran waited for it.
      if (dir === this.place?.dir) void this.refresh();
    });
    return done;
  }

  /** Reads an open file into the editor; a review of a file that is not on disk gets an empty text. */
  private async read(place: Place, path: string): Promise<void> {
    let disk: FileText;
    try {
      disk = await this.readText(place, path);
    } catch (e) {
      if (e instanceof CoreError && e.status === 404 && this.file(place.dir, path)?.review) {
        disk = { text: "", version: "" };
      } else {
        this.dispatch({ type: "failed", dir: place.dir, path, error: message(e) });
        return;
      }
    }
    const texts = await this.editor();
    const now = this.file(place.dir, path);
    if (!now || now.state === "ready") return; // closed, or read by another look meanwhile
    texts.load(place, path, disk.text);
    this.dispatch({ type: "loaded", dir: place.dir, path, version: disk.version });
  }

  /** A file's text on disk, of the checkout or outside it. */
  private readText(place: Place, path: string): Promise<FileText> {
    return isOutside(path) ? this.core.outsideFile(path) : this.core.readFile(place.project, place.dir, path);
  }

  /** A file's text on disk; null when it is gone, undefined when it cannot be read (the reason is on the tab). */
  private async readDisk(place: Place, path: string): Promise<FileText | null | undefined> {
    try {
      return await this.readText(place, path);
    } catch (e) {
      if (e instanceof CoreError && e.status === 404) return null;
      this.dispatch({ type: "saveFailed", dir: place.dir, path, error: message(e) });
      return undefined;
    }
  }

  /** Looks at what changed on disk in the checkout on the screen, one look at a time. */
  private async refresh(): Promise<void> {
    if (this.refreshing) {
      this.again = true;
      return;
    }
    this.refreshing = true;
    try {
      do {
        this.again = false;
        const place = this.place;
        if (!place) break;
        const c = checkoutOf(this.snap.code, place.dir);
        // A file that saves now is looked at after its save.
        const files = c.stale.files.filter((p) => !this.saves.has(keyOf(place.dir, p)));
        const folders = c.stale.folders;
        if (files.length + folders.length === 0) break;
        this.dispatch({ type: "looked", dir: place.dir, files, folders });
        await Promise.all([...folders.map((f) => this.list(place, f)), ...files.map((p) => this.recheck(place, p))]);
      } while (this.again);
    } finally {
      this.refreshing = false;
    }
  }

  /** Takes the disk's change to an open file: a reload without edits, a conflict with them. */
  private async recheck(place: Place, path: string): Promise<void> {
    const before = this.file(place.dir, path);
    if (!before || before.state === "loading") return;
    // A file that could not be opened may be one that can now.
    if (before.state === "error") return this.read(place, path);
    let disk: FileText | null;
    try {
      disk = await this.readText(place, path);
    } catch (e) {
      if (!(e instanceof CoreError && e.status === 404)) return;
      disk = null;
    }
    const f = this.file(place.dir, path);
    if (!f) return;
    if (this.saves.has(keyOf(place.dir, path))) {
      this.dispatch({ type: "changed", dir: place.dir, paths: [path] });
      return;
    }
    const mine = this.texts?.text(place.dir, path)?.text;
    if (disk === null) {
      // A file that was not on disk before (a removed file's review, or one the Operator keeps after its removal) is not removed now.
      if (f.version === "") return;
      if (f.dirty) this.dispatch({ type: "conflict", dir: place.dir, path, conflict: "removed" });
      else this.discard(path, place.dir);
    } else if (disk.version === f.version) {
      this.dispatch({ type: "conflict", dir: place.dir, path, conflict: "" });
    } else if (!f.dirty || disk.text === mine) {
      this.texts?.reload(place.dir, path, disk.text);
      this.dispatch({ type: "reloaded", dir: place.dir, path, version: disk.version });
    } else {
      this.dispatch({ type: "conflict", dir: place.dir, path, conflict: "changed" });
    }
  }

  /** Reads the base of each review of a checkout whose base is not the list's. */
  private readBases(dir: string): void {
    const base = changesAt(this.snap.changes, dir)?.base;
    const project = this.projects.get(dir);
    if (!base || !project) return;
    for (const f of checkoutOf(this.snap.code, dir).files) {
      if (f.review && f.base !== base) void this.readBase({ project, dir }, f.path, base);
    }
  }

  /** Reads a review's base into the editor; a later base wins over one still on its way. */
  private async readBase(place: Place, path: string, base: string): Promise<void> {
    const key = keyOf(place.dir, path);
    if (this.baseReads.get(key) === base) return;
    this.baseReads.set(key, base);
    const current = () => this.baseReads.get(key) === base && !!this.file(place.dir, path);
    try {
      const { text } = await this.core.baseText(place.project, place.dir, path, base);
      const texts = await this.editor();
      if (!current()) return;
      texts.base(place.dir, path, text);
      this.dispatch({ type: "baseLoaded", dir: place.dir, path, base });
    } catch (e) {
      if (current()) this.dispatch({ type: "baseFailed", dir: place.dir, path, base, error: message(e) });
    } finally {
      if (this.baseReads.get(key) === base) this.baseReads.delete(key);
    }
  }

  private async list(place: Place, folder: string): Promise<void> {
    try {
      const entries = await this.core.listFiles(place.project, place.dir, folder);
      this.dispatch({ type: "listed", dir: place.dir, folder, entries });
    } catch (e) {
      this.dispatch({ type: "listFailed", dir: place.dir, folder, error: message(e) });
    }
  }

  /** Reads the open folders the tree shows and has not read. */
  private readFolders(place: Place): void {
    const tree = checkoutOf(this.snap.code, place.dir).tree;
    const unread = ["", ...tree.open].filter((f) => !(f in tree.entries) && !(f in tree.errors));
    for (const f of unread) void this.list(place, f);
  }

  private editor(): Promise<Texts> {
    return this.texts ? Promise.resolve(this.texts) : new Promise((resolve) => this.waiting.push(resolve));
  }

  /** The file on the screen. */
  private active(): OpenFile | undefined {
    const c = this.checkout();
    return c?.files.find((f) => f.path === c.active);
  }

  private file(dir: string, path: string): OpenFile | undefined {
    return checkoutOf(this.snap.code, dir).files.find((f) => f.path === path);
  }

  private dispatch(a: CodeAction): void {
    const code = reduceCode(this.snap.code, a);
    if (code === this.snap.code) return;
    this.set({ code });
  }

  private set(change: Partial<CodeSnapshot>): void {
    this.snap = { ...this.snap, ...change };
    this.sync();
    for (const l of this.listeners) l();
  }

  /** Shows the active file of the checkout on the screen, once its text is in, and a review's base too. */
  private sync(): void {
    const place = this.place;
    const c = place && checkoutOf(this.snap.code, place.dir);
    const f = c?.files.find((f) => f.path === c.active);
    const shows = f?.state === "ready" && (!f.review || (f.base !== "" && !f.baseError));
    const look: Look = { review: !!f?.review, readOnly: !!f && (f.review || (f.version === "" && !f.dirty) || isOutside(f.path)) };
    const side = f?.review && place ? reviewSide(changesAt(this.snap.changes, place.dir), f.path) : undefined;
    if (side) look.side = side;
    this.texts?.show(place?.dir ?? "", shows ? f.path : null, look);
  }
}

/** Makes the editor in host. */
export type EditorLoader = (host: HTMLElement, events: TextEvents) => Promise<Texts>;

/** Monaco, loaded only when the code room first shows, so that a window that never opens it never loads it. */
export function monacoEditors(core: Pick<Core, "languages" | "lspURL" | "readFile" | "outsideFile">): EditorLoader {
  return async (host, events) => {
    const { createEditors } = await import("./editor/Editors");
    return createEditors(host, events, core);
  };
}

/** The editor of the Settings place's files, loaded as the code room's is; themes gives the ids of the themes there are. */
export function configEditor(themes: () => readonly string[]): EditorLoader {
  return async (host, events) => {
    const { createConfigEditor } = await import("./editor/ConfigEditor");
    return createConfigEditor(host, events, themes);
  };
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
