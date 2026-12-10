/**
 * The code room's Monaco editors and their texts: a model per checkout and
 * path while its tab is open, with the mark of its saved text and where the
 * Operator was in it, and for a review the text at its base. One editor shows
 * a file alone, one diff editor a review: the base on the left, read-only,
 * and the file's own model on the right. A file new or removed since the base
 * has one side only, so its review is the editor with every line marked: the
 * file's own text as added, or its base text as removed and read-only. The
 * code room loads this module only when it first shows, so the window without
 * it stays small.
 */

import { getService, ILanguageFeaturesService, ILanguageService, IModelService } from "@codingame/monaco-vscode-api/services";
import type { ITextEditorOptions } from "@codingame/monaco-vscode-api/vscode/vs/platform/editor/common/editor";
import * as monaco from "monaco-editor";
import type { Cursor, FoundSymbol, Look, Place, Preview, Selected, Spot, Stepped, Target, TextEvents, Texts } from "../codeRoom";
import { anchors, changedLines, contextLines, modifiedLine, placeAt, stepTo, type Lines, type ReviewPlace, type Span } from "./diff";
import type { Core } from "../core";
import { textEdit } from "./edit";
import { FileTexts } from "./files";
import { isOutside } from "../code";
import type { ShellKey } from "../shellKeys";
import { connectThrough, type ServerAccess } from "./languages";
import { setOpener, startEditor } from "./monaco";
import { setUsageFinder } from "./navigation";
import { checkoutOf, spotOf } from "./places";
import { JumpHistory, type Point } from "./jumps";
import { FilePreview } from "./preview";
import { fileScheme, Schemes } from "./schemes";
import { LanguageServers } from "./servers";
import { pageTheme } from "./theme";
import { UsageSearch } from "./usageSearch";

interface Open {
  model: monaco.editor.ITextModel;
  /** The resolver's reference that keeps the model while the tab is open. */
  held: Promise<monaco.IDisposable>;
  /** The alternative version id of the text on disk: the same id is the same text, also after an undo. */
  saved: number;
  view: monaco.editor.ICodeEditorViewState | null;
  /** Where the Operator was in its review. */
  reviewView: monaco.editor.IDiffEditorViewState | null;
  changes: monaco.IDisposable;
}

const keyOf = (dir: string, path: string) => `${dir}\n${path}`;

/** A place in a checkout's file. */
interface Here {
  dir: string;
  point: Point;
}

/** How a text shows: alone, as a split review, or as the one side of a review. */
type Mode = "editor" | "split" | "added" | "removed";

/** The marks of a split review's sides: its context, which can recede, and the numbers of its changed lines. */
const contextMark: monaco.editor.IModelDecorationOptions = { inlineClassName: "review-context" };
const changedMark: monaco.editor.IModelDecorationOptions = { isWholeLine: true, lineNumberClassName: "review-number" };

/** The marks of a one-sided review: a ground on each line and its number. */
const sideMarks: Record<"added" | "removed", monaco.editor.IModelDecorationOptions> = {
  added: { isWholeLine: true, className: "review-line add", marginClassName: "review-gutter add", lineNumberClassName: "review-number" },
  removed: { isWholeLine: true, className: "review-line del", marginClassName: "review-gutter del", lineNumberClassName: "review-number" },
};

/** What the editor needs of the core: the language servers, and the files a definition leads to. */
export type EditorCore = ServerAccess & Pick<Core, "readFile" | "outsideFile">;

/** Starts Monaco with booster's theme, from the page's tokens, and makes the editor in host. */
export async function createEditors(host: HTMLElement, events: TextEvents, core: EditorCore): Promise<Editors> {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(`--${name}`).trim();
  await startEditor({ theme: pageTheme(), fontFamily: read("font-code"), fontSize: px(read("text-code")) });
  const languages = await getService(ILanguageService);
  const places = new Map<string, string>();
  // A file by its absolute path: a checkout's through its Project, any other as a file outside.
  const readFile = async (path: string) => {
    const dir = checkoutOf(places.keys(), path);
    if (dir === null) return (await core.outsideFile(path)).text;
    return (await core.readFile(places.get(dir)!, dir, path.slice(dir.length + 1))).text;
  };
  const texts = await FileTexts.start(readFile);
  // A definition in a file that no editor shows opens the file's tab there.
  setOpener(async (ref, options) => {
    const uri = ref.object.textEditorModel.uri;
    ref.dispose();
    events.navigate(uri.path, spotOf((options as ITextEditorOptions | undefined)?.selection));
    return undefined;
  });
  const schemes = new Schemes();
  const servers = new LanguageServers((project, dir) => core.languages(project, dir), connectThrough(core, schemes), () => events.cursor());
  const [features, models] = await Promise.all([getService(ILanguageFeaturesService), getService(IModelService)]);
  const usages = new UsageSearch(
    {
      providers: (model) => features.referenceProvider.ordered(model),
      lines: async (uri) => models.getModel(uri)?.getLinesContent() ?? (await readFile(uri.path)).split(/\r\n|\r|\n/),
      checkout: (uri) => (uri.scheme === fileScheme ? checkoutOf(places.keys(), uri.path) : schemes.checkoutOf(uri.scheme)),
    },
    events,
  );
  setUsageFinder((ed) => {
    const model = ed.getModel();
    const at = ed.getPosition();
    if (model && at) void usages.find(model, at);
  });
  return new Editors(host, events, (id) => languages.getLanguageName(id) ?? id, { servers, files: texts, usages }, places, schemes);
}


/** A CSS length in px; rem counts the page's root font size. */
function px(length: string): number {
  const n = parseFloat(length);
  if (length.endsWith("rem")) return n * parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(n) ? n : 14;
}

export class Editors implements Texts {
  private readonly editor: monaco.editor.IStandaloneCodeEditor;
  private readonly diff: monaco.editor.IStandaloneDiffEditor;
  private readonly panes: { editor: HTMLElement; diff: HTMLElement };
  private readonly open = new Map<string, Open>();
  /** The text at the base of each review, by the key of its file. */
  private readonly bases = new Map<string, monaco.editor.ITextModel>();
  /** Where each file goes once it shows. */
  private readonly goTos = new Map<string, Target>();
  private shown: string | null = null;
  private mode: Mode = "editor";
  /** The marks of the one-sided review on the screen. */
  private readonly marks: monaco.editor.IEditorDecorationsCollection;
  /** The marks of the split review's sides. */
  private readonly sides: { original: monaco.editor.IEditorDecorationsCollection; modified: monaco.editor.IEditorDecorationsCollection };
  /** Where the review on the screen goes once its diff is worked out. */
  private revealAt: "first" | "last" | null = null;
  /** A reload's own edit is no edit of the Operator's. */
  private reloading = false;
  /** The editor had the keys, or was given them, while it showed nothing: the next text takes them. */
  private keysWait = false;
  /** Each checkout's jumps, for back and forward. */
  private readonly jumps = new Map<string, JumpHistory>();
  /** Where the Operator was when the editor last showed nothing: a jump to the next text leaves it. */
  private left: Here | null = null;
  /** The file that back or forward goes to: its arrival is no jump. */
  private travelling: string | null = null;

  constructor(
    host: HTMLElement,
    private readonly events: TextEvents,
    /** A language's name, as people call it, by its id. */
    private readonly languageName: (id: string) => string,
    /** The services behind the texts, which go with the editors. */
    private readonly services: { servers: LanguageServers; files: FileTexts; usages: UsageSearch },
    /** The Project of each checkout whose files were loaded. */
    private readonly places: Map<string, string>,
    private readonly schemes: Schemes,
  ) {
    const pane = (hidden: boolean) => {
      const div = document.createElement("div");
      div.className = "pane";
      div.hidden = hidden;
      return host.appendChild(div);
    };
    this.panes = { editor: pane(false), diff: pane(true) };
    this.editor = monaco.editor.create(this.panes.editor, { model: null, automaticLayout: true });
    this.marks = this.editor.createDecorationsCollection();
    this.editor.onDidChangeModelContent(() => this.mark());
    this.diff = monaco.editor.createDiffEditor(this.panes.diff, {
      automaticLayout: true,
      originalEditable: false,
      // git counts a change of whitespace as a change; so does the review.
      ignoreTrimWhitespace: false,
      hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 3, revealLineCount: 20 },
      // The grounds say what changed: no + and - signs, no revert arrows between
      // the sides, and the right side's scrollbar the one ruler of the diff.
      renderIndicators: false,
      renderMarginRevertIcon: false,
      renderGutterMenu: false,
      renderOverviewRuler: false,
    });
    // The two sides scroll together, so the left one needs no scrollbar of its own.
    this.diff.getOriginalEditor().updateOptions({ scrollbar: { vertical: "hidden", verticalScrollbarSize: 0 } });
    const modified = this.diff.getModifiedEditor();
    this.sides = { original: this.diff.getOriginalEditor().createDecorationsCollection(), modified: modified.createDecorationsCollection() };
    for (const ed of [this.editor, modified]) {
      // A definition in the same file is a jump; one in another file shows that file.
      ed.onDidChangeCursorSelection((e) => {
        const from = e.oldSelections?.[0];
        const here = this.here();
        if (e.source === "code.jump" && from && here && ed === this.shownEditor()) {
          this.jump({ dir: here.dir, point: { path: here.point.path, line: from.positionLineNumber, column: from.positionColumn - 1 } }, here);
        }
      });
      ed.onDidBlurEditorText(() => events.blur());
      ed.onDidChangeCursorPosition(() => events.cursor());
      ed.onDidChangeModelLanguage(() => events.cursor());
    }
    this.editor.onDidChangeModel(() => events.cursor());
    this.diff.onDidChangeModel(() => events.cursor());
    this.diff.onDidUpdateDiff(() => {
      this.markSides();
      this.reveal();
      events.cursor();
    });
  }

  load({ project, dir }: Place, path: string, text: string): void {
    const key = keyOf(dir, path);
    this.drop(key);
    this.places.set(dir, project);
    // A definition in this checkout's files may lead outside it.
    this.services.files.serve(this.schemes.outsideOf(dir));
    const uri = this.modelUri(dir, path);
    // A definition that led here may have made the file's model already.
    let model = monaco.editor.getModel(uri);
    if (model) model.setValue(text);
    else model = monaco.editor.createModel(text, undefined, uri);
    const made = model;
    const held = this.services.files.hold(uri).catch((e: unknown) => {
      console.warn(`hold ${uri.path}:`, e);
      return made; // with no reference, the tab disposes its model itself
    });
    const entry: Open = { model, held, saved: model.getAlternativeVersionId(), view: null, reviewView: null, changes: { dispose() {} } };
    entry.changes = model.onDidChangeContent(() => {
      if (!this.reloading) this.events.dirty(dir, path, model.getAlternativeVersionId() !== entry.saved);
    });
    this.open.set(key, entry);
    void this.services.servers.opened(project, dir, path, model.getLanguageId());
  }

  text(dir: string, path: string): { text: string; mark: number } | null {
    const m = this.open.get(keyOf(dir, path))?.model;
    return m ? { text: m.getValue(), mark: m.getAlternativeVersionId() } : null;
  }

  saved(dir: string, path: string, mark: number): boolean {
    const entry = this.open.get(keyOf(dir, path));
    if (!entry) return false;
    entry.saved = mark;
    return entry.model.getAlternativeVersionId() !== mark;
  }

  reload(dir: string, path: string, text: string): void {
    const entry = this.open.get(keyOf(dir, path));
    if (!entry) return;
    const m = entry.model;
    const edit = textEdit(m.getValue(), text.replace(/\r\n|\r|\n/g, m.getEOL()));
    if (edit) {
      this.reloading = true;
      try {
        const range = monaco.Range.fromPositions(m.getPositionAt(edit.start), m.getPositionAt(edit.end));
        m.pushStackElement();
        m.pushEditOperations([], [{ range, text: edit.text }], () => null);
        m.pushStackElement();
      } finally {
        this.reloading = false;
      }
    }
    entry.saved = m.getAlternativeVersionId();
  }

  base(dir: string, path: string, text: string): void {
    const key = keyOf(dir, path);
    const had = this.bases.get(key);
    if (had) return had.setValue(text);
    // Its own scheme, so that it is no file's model; the path gives it its language.
    const uri = monaco.Uri.from({ scheme: "booster-base", path: `${dir}/${path}` });
    monaco.editor.getModel(uri)?.dispose();
    this.bases.set(key, monaco.editor.createModel(text, undefined, uri));
  }

  close(dir: string, path: string): void {
    const key = keyOf(dir, path);
    this.drop(key);
    this.goTos.delete(key);
    this.bases.get(key)?.dispose();
    this.bases.delete(key);
  }

  show(dir: string, path: string | null, look: Look): void {
    const key = path === null ? null : keyOf(dir, path);
    const next = key === null ? undefined : this.open.get(key);
    const base = key === null ? undefined : this.bases.get(key);
    const mode: Mode = next && look.review && base ? (look.side ?? "split") : "editor";
    // A removed file's review shows its base, which is never edited.
    const readOnly = { readOnly: look.readOnly || mode === "removed", readOnlyMessage: { value: readOnlyWhy(mode, path) } };
    if (key === this.shown && mode === this.mode) {
      (mode === "split" ? this.diff : this.editor).updateOptions(readOnly);
      return;
    }
    // A new model makes a new view, whose text area does not have the keys: they stay in the
    // editor, also while a new tab loads, unless something else took them meanwhile.
    const keys = this.hasKeys() || (this.keysWait && document.activeElement === document.body);
    const from = this.here() ?? this.left;
    // A review that turns into its file's editor (F4) keeps its line.
    const kept = key === this.shown && this.mode !== "editor" && mode === "editor" ? this.reviewSpot() : null;
    this.leave();
    if (key && next && mode === "split" && base) {
      this.diff.updateOptions(readOnly);
      this.diff.setModel({ original: base, modified: next.model });
      if (next.reviewView) this.diff.restoreViewState(next.reviewView);
    } else if (next) {
      this.editor.updateOptions(readOnly);
      this.editor.setModel(mode === "removed" && base ? base : next.model);
      if (next.view) this.editor.restoreViewState(next.view);
    }
    // A spot counts in any mode; a review's change waits until the review shows.
    const go = key === null ? undefined : this.goTos.get(key);
    const spot = typeof go === "object" ? go : (kept ?? undefined);
    if (key && (spot || mode !== "editor")) {
      this.revealAt = typeof go === "string" ? go : null;
      this.goTos.delete(key);
    }
    this.panes.editor.hidden = mode === "split";
    this.panes.diff.hidden = mode !== "split";
    // A pane that was hidden has no size yet: a spot would be put in a view of no lines.
    (mode === "split" ? this.diff : this.editor).layout();
    this.shown = next ? key : null;
    this.mode = next ? mode : "editor";
    this.mark();
    this.reveal();
    if (next && spot) this.select(spot);
    if (next && keys) this.shownEditor().focus();
    this.keysWait = !next && keys;
    const to = this.here();
    if (from && to && from.point.path !== to.point.path) this.jump(from, to);
    this.left = next ? null : from;
    // The editor told of its new model before the mode was set: the head reads the place again.
    this.events.cursor();
  }

  goTo(dir: string, path: string, at: Target): void {
    const key = keyOf(dir, path);
    if (key !== this.shown) {
      this.goTos.set(key, at);
    } else if (typeof at === "object") {
      const from = this.here();
      this.select(at);
      const to = this.here();
      if (from && to) this.jump(from, to);
    } else if (this.mode !== "editor") {
      this.revealAt = at;
      this.reveal();
    } else {
      this.goTos.set(key, at); // the review shows once its base is read
    }
  }

  travel(dir: string, step: 1 | -1): { path: string; at: Spot } | null {
    const here = this.here() ?? this.left;
    const history = this.jumps.get(dir);
    if (!here || here.dir !== dir || !history) return null;
    const to = step < 0 ? history.back(here.point) : history.forward(here.point);
    if (!to) return null;
    this.travelling = keyOf(dir, to.path);
    return { path: to.path, at: { line: to.line, column: to.column } };
  }

  preview(host: HTMLElement): Preview {
    return new FilePreview(host);
  }

  symbols({ project, dir }: Place, query: string, signal: AbortSignal): Promise<FoundSymbol[]> {
    return this.services.servers.symbols(project, dir, query, signal);
  }

  step(step: 1 | -1): Stepped {
    if (this.mode === "editor") return "end";
    const lines = this.changeLines();
    const line = this.shownEditor().getPosition()?.lineNumber;
    if (!lines || line === undefined) return "pending";
    const i = stepTo(lines, line, step);
    if (i === null) return "end";
    this.moveTo(lines[i]);
    return "moved";
  }

  /** Gives the editor the keys; while a tab loads, or none is open, the next text takes them. */
  focus(): void {
    if (this.shown === null) this.keysWait = true;
    else this.shownEditor().focus();
  }

  edit(key: ShellKey): boolean {
    const ed = this.withKeys();
    // Monaco's own command, which keeps the undo stack and the saved mark.
    ed?.trigger("keyboard", key, null);
    return ed !== null;
  }

  cursor(): Cursor | null {
    const ed = this.shownEditor();
    const model = ed.getModel();
    const at = ed.getPosition();
    if (!model || !at) return null;
    const id = model.getLanguageId();
    const dir = this.shown?.split("\n")[0];
    return { line: at.lineNumber, column: at.column, language: this.languageName(id), server: dir === undefined ? null : this.services.servers.state(dir, id) };
  }

  selection(): Selected | null {
    const ed = this.shownEditor();
    const model = ed.getModel();
    const sel = ed.getSelection();
    if (!model || !sel || sel.isEmpty() || this.shown === null) return null;
    const path = this.shown.split("\n")[1];
    const language = model.getLanguageId();
    const from = sel.startLineNumber;
    if (sel.endLineNumber === from) return { path, from, to: from, text: model.getValueInRange(sel), language };
    // Lines selected down to the start of the next one end at the line before.
    const to = sel.endColumn === 1 ? sel.endLineNumber - 1 : sel.endLineNumber;
    return { path, from, to, text: model.getValueInRange(new monaco.Range(from, 1, to, model.getLineMaxColumn(to))), language };
  }

  reviewPlace(): ReviewPlace | null {
    const lines = this.changeLines();
    const line = this.shownEditor().getPosition()?.lineNumber;
    return lines && line !== undefined ? placeAt(lines, line) : null;
  }

  setServerIdle(ms: number): void {
    this.services.servers.setIdle(ms);
  }

  dispose(): void {
    this.services.servers.dispose();
    this.services.files.dispose();
    this.services.usages.dispose();
    for (const key of [...this.open.keys()]) this.drop(key);
    for (const base of this.bases.values()) base.dispose();
    this.editor.dispose();
    this.diff.dispose();
  }

  /** The model URI of a checkout's file, or of a file outside it by its absolute path. */
  private modelUri(dir: string, path: string): monaco.Uri {
    if (isOutside(path)) return monaco.Uri.file(path).with({ scheme: this.schemes.outsideOf(dir) });
    return monaco.Uri.file(`${dir}/${path}`).with({ scheme: fileScheme });
  }

  /** Where the cursor is in the text on the screen; null while none shows. */
  private here(): Here | null {
    const at = this.shown === null ? null : this.shownEditor().getPosition();
    if (this.shown === null || !at) return null;
    const [dir, path] = this.shown.split("\n");
    return { dir, point: { path, line: at.lineNumber, column: at.column - 1 } };
  }

  /** Keeps a jump in its checkout's history; the arrival of back or forward is none, nor a jump between checkouts. */
  private jump(from: Here, to: Here): void {
    if (this.travelling === keyOf(to.dir, to.point.path)) {
      this.travelling = null;
      return;
    }
    if (from.dir !== to.dir) return;
    let history = this.jumps.get(to.dir);
    if (!history) this.jumps.set(to.dir, (history = new JumpHistory()));
    history.jumped(from.point, to.point);
  }

  /** Whether an editor of the room, or a side of the review, has the keys. */
  private hasKeys(): boolean {
    return this.withKeys() !== null;
  }

  /** The editor of the room, or the side of the review, that has the keys. */
  private withKeys(): monaco.editor.ICodeEditor | null {
    return [this.editor, this.diff.getOriginalEditor(), this.diff.getModifiedEditor()].find((ed) => ed.hasTextFocus()) ?? null;
  }

  /** Keeps where the Operator was in what shows, and shows nothing. */
  private leave(): void {
    const before = this.shown === null ? undefined : this.open.get(this.shown);
    if (before && this.mode === "split") before.reviewView = this.diff.saveViewState();
    else if (before) before.view = this.editor.saveViewState();
    this.editor.setModel(null);
    this.diff.setModel(null);
    this.shown = null;
    this.mode = "editor";
    this.revealAt = null;
    this.mark();
  }

  /** Where the review on the screen is in its file: the cursor, on the right side; null for a removed file's. */
  private reviewSpot(): Spot | null {
    if (this.mode === "removed") return null;
    const original = this.diff.getOriginalEditor();
    const changes = this.diff.getLineChanges();
    const left = this.mode === "split" && original.hasTextFocus() ? original.getPosition()?.lineNumber : undefined;
    if (left !== undefined && changes) return { line: modifiedLine(changes, left), column: 0 };
    const at = this.shownEditor().getPosition();
    return at ? { line: at.lineNumber, column: at.column - 1 } : null;
  }

  /** The editor the Operator types in: the plain one, or the right side of a split review. */
  private shownEditor(): monaco.editor.ICodeEditor {
    return this.mode === "split" ? this.diff.getModifiedEditor() : this.editor;
  }

  /** The line where each change of the review on the screen shows; null before its diff is worked out, or with no review. */
  private changeLines(): number[] | null {
    if (this.mode === "editor") return null;
    // A one-sided review is one change, the whole file.
    if (this.mode !== "split") return [1];
    const changes = this.diff.getLineChanges();
    return changes && anchors(changes);
  }

  /** Marks the context and the changed lines of each side of the split review. */
  private markSides(): void {
    const changes = this.mode === "split" ? this.diff.getLineChanges() : null;
    const original = this.diff.getOriginalEditor().getModel();
    const modified = this.diff.getModifiedEditor().getModel();
    if (!changes || !original || !modified) {
      this.sides.original.clear();
      this.sides.modified.clear();
      return;
    }
    const mark = (spans: Span[], model: monaco.editor.ITextModel): monaco.editor.IModelDeltaDecoration[] => {
      const range = ([from, to]: Lines) => new monaco.Range(from, 1, to, model.getLineMaxColumn(to));
      return [
        ...contextLines(spans, model.getLineCount()).map((l) => ({ range: range(l), options: contextMark })),
        ...changedLines(spans).map((l) => ({ range: range(l), options: changedMark })),
      ];
    };
    this.sides.original.set(mark(changes.map((c) => [c.originalStartLineNumber, c.originalEndLineNumber] as const), original));
    this.sides.modified.set(mark(changes.map((c) => [c.modifiedStartLineNumber, c.modifiedEndLineNumber] as const), modified));
  }

  /** Marks every line of a one-sided review; nothing in any other mode. */
  private mark(): void {
    const model = this.editor.getModel();
    if ((this.mode !== "added" && this.mode !== "removed") || !model) return this.marks.clear();
    this.marks.set([{ range: new monaco.Range(1, 1, model.getLineCount(), 1), options: sideMarks[this.mode] }]);
  }

  /** Goes to the review's first or last change, once its diff is worked out. */
  private reveal(): void {
    const lines = this.revealAt ? this.changeLines() : null;
    if (!lines) return;
    if (lines.length > 0) this.moveTo(this.revealAt === "first" ? lines[0] : lines[lines.length - 1]);
    this.revealAt = null;
  }

  /** Selects a spot and puts it in the middle of the editor. */
  private select(at: Spot): void {
    const ed = this.shownEditor();
    const range = new monaco.Range(at.line, at.column + 1, at.line, (at.end ?? at.column) + 1);
    ed.setSelection(range);
    ed.revealRangeInCenterIfOutsideViewport(range);
  }

  private moveTo(line: number): void {
    const ed = this.shownEditor();
    ed.setPosition({ lineNumber: line, column: 1 });
    ed.revealLineInCenterIfOutsideViewport(line);
  }

  private drop(key: string): void {
    const entry = this.open.get(key);
    if (!entry) return;
    if (this.shown === key) this.leave();
    entry.changes.dispose();
    // The reference owns the model: the model goes with it.
    void entry.held.then((h) => h.dispose());
    this.open.delete(key);
    const [dir, path] = key.split("\n");
    this.services.servers.closed(dir, path);
  }
}

/** What a key in a read-only text says: a review is edited in its file's editor (F4). */
function readOnlyWhy(mode: Mode, path: string | null): string {
  if (mode === "removed") return "The file was removed: its review shows the text it had.";
  if (mode !== "editor") return "A review is read-only: F4 edits the file at this line.";
  return path !== null && isOutside(path) ? "A file outside the checkout is read-only." : "This text is read-only.";
}
