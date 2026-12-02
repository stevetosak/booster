/**
 * The code room's Monaco editors and their texts: a model per checkout and
 * path while its tab is open, with the mark of its saved text and where the
 * Operator was in it, and for a review the text at its base. One editor shows
 * a file alone, one diff editor a review: the base on the left, read-only,
 * and the file's own model on the right. The code room loads this module only
 * when it first shows, so the window without it stays small.
 */

import { getService, ILanguageService } from "@codingame/monaco-vscode-api/services";
import * as monaco from "monaco-editor";
import type { Cursor, Look, Stepped, TextEvents, Texts } from "../codeRoom";
import { anchors, placeAt, stepTo, type ReviewPlace } from "./diff";
import { textEdit } from "./edit";
import { startEditor } from "./monaco";
import { themeOf } from "./theme";

interface Open {
  model: monaco.editor.ITextModel;
  /** The alternative version id of the text on disk: the same id is the same text, also after an undo. */
  saved: number;
  view: monaco.editor.ICodeEditorViewState | null;
  /** Where the Operator was in its review. */
  reviewView: monaco.editor.IDiffEditorViewState | null;
  changes: monaco.IDisposable;
}

const keyOf = (dir: string, path: string) => `${dir}\n${path}`;

/** Starts Monaco with booster's theme, from the page's tokens, and makes the editor in host. */
export async function createEditors(host: HTMLElement, events: TextEvents): Promise<Editors> {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(`--${name}`).trim();
  await startEditor({ theme: themeOf(read), fontFamily: read("font-code"), fontSize: px(read("text-code")) });
  const languages = await getService(ILanguageService);
  return new Editors(host, events, (id) => languages.getLanguageName(id) ?? id);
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
  /** Where each review goes once it shows. */
  private readonly goTos = new Map<string, "first" | "last">();
  private shown: string | null = null;
  private shownReview = false;
  /** Where the review on the screen goes once its diff is worked out. */
  private revealAt: "first" | "last" | null = null;
  /** A reload's own edit is no edit of the Operator's. */
  private reloading = false;

  constructor(
    host: HTMLElement,
    private readonly events: TextEvents,
    /** A language's name, as people call it, by its id. */
    private readonly languageName: (id: string) => string,
  ) {
    const pane = (hidden: boolean) => {
      const div = document.createElement("div");
      div.className = "pane";
      div.hidden = hidden;
      return host.appendChild(div);
    };
    this.panes = { editor: pane(false), diff: pane(true) };
    this.editor = monaco.editor.create(this.panes.editor, { model: null, automaticLayout: true });
    this.diff = monaco.editor.createDiffEditor(this.panes.diff, {
      automaticLayout: true,
      originalEditable: false,
      // git counts a change of whitespace as a change; so does the review.
      ignoreTrimWhitespace: false,
      hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 3, revealLineCount: 20 },
    });
    const modified = this.diff.getModifiedEditor();
    for (const ed of [this.editor, modified]) {
      ed.onDidBlurEditorText(() => events.blur());
      ed.onDidChangeCursorPosition(() => events.cursor());
      ed.onDidChangeModelLanguage(() => events.cursor());
    }
    this.editor.onDidChangeModel(() => events.cursor());
    this.diff.onDidChangeModel(() => events.cursor());
    this.diff.onDidUpdateDiff(() => {
      this.reveal();
      events.cursor();
    });
  }

  load(dir: string, path: string, text: string): void {
    const key = keyOf(dir, path);
    this.drop(key);
    const uri = monaco.Uri.file(`${dir}/${path}`);
    monaco.editor.getModel(uri)?.dispose();
    const model = monaco.editor.createModel(text, undefined, uri);
    const entry: Open = { model, saved: model.getAlternativeVersionId(), view: null, reviewView: null, changes: { dispose() {} } };
    entry.changes = model.onDidChangeContent(() => {
      if (!this.reloading) this.events.dirty(dir, path, model.getAlternativeVersionId() !== entry.saved);
    });
    this.open.set(key, entry);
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
    const review = !!(next && look.review && base);
    const readOnly = { readOnly: look.readOnly };
    if (key === this.shown && review === this.shownReview) {
      (review ? this.diff : this.editor).updateOptions(readOnly);
      return;
    }
    this.leave();
    if (key && next && review && base) {
      this.diff.updateOptions(readOnly);
      this.diff.setModel({ original: base, modified: next.model });
      if (next.reviewView) this.diff.restoreViewState(next.reviewView);
      this.revealAt = this.goTos.get(key) ?? null;
      this.goTos.delete(key);
    } else if (next) {
      this.editor.updateOptions(readOnly);
      this.editor.setModel(next.model);
      if (next.view) this.editor.restoreViewState(next.view);
    }
    this.panes.editor.hidden = review;
    this.panes.diff.hidden = !review;
    this.shown = next ? key : null;
    this.shownReview = review;
    this.reveal();
  }

  goTo(dir: string, path: string, at: "first" | "last"): void {
    const key = keyOf(dir, path);
    if (key === this.shown && this.shownReview) {
      this.revealAt = at;
      this.reveal();
    } else {
      this.goTos.set(key, at);
    }
  }

  step(step: 1 | -1): Stepped {
    if (!this.shownReview) return "end";
    const changes = this.diff.getLineChanges();
    const line = this.diff.getModifiedEditor().getPosition()?.lineNumber;
    if (!changes || line === undefined) return "pending";
    const lines = anchors(changes);
    const i = stepTo(lines, line, step);
    if (i === null) return "end";
    this.moveTo(lines[i]);
    return "moved";
  }

  focus(): void {
    (this.shownReview ? this.diff.getModifiedEditor() : this.editor).focus();
  }

  cursor(): Cursor | null {
    const ed = this.shownReview ? this.diff.getModifiedEditor() : this.editor;
    const model = ed.getModel();
    const at = ed.getPosition();
    if (!model || !at) return null;
    return { line: at.lineNumber, column: at.column, language: this.languageName(model.getLanguageId()) };
  }

  reviewPlace(): ReviewPlace | null {
    if (!this.shownReview) return null;
    const changes = this.diff.getLineChanges();
    const line = this.diff.getModifiedEditor().getPosition()?.lineNumber;
    return changes && line !== undefined ? placeAt(anchors(changes), line) : null;
  }

  dispose(): void {
    for (const key of [...this.open.keys()]) this.drop(key);
    for (const base of this.bases.values()) base.dispose();
    this.editor.dispose();
    this.diff.dispose();
  }

  /** Keeps where the Operator was in what shows, and shows nothing. */
  private leave(): void {
    const before = this.shown === null ? undefined : this.open.get(this.shown);
    if (before && this.shownReview) before.reviewView = this.diff.saveViewState();
    else if (before) before.view = this.editor.saveViewState();
    this.editor.setModel(null);
    this.diff.setModel(null);
    this.shown = null;
    this.shownReview = false;
    this.revealAt = null;
  }

  /** Goes to the review's first or last change, once its diff is worked out. */
  private reveal(): void {
    const changes = this.shownReview && this.revealAt ? this.diff.getLineChanges() : null;
    if (!changes) return;
    const lines = anchors(changes);
    if (lines.length > 0) this.moveTo(this.revealAt === "first" ? lines[0] : lines[lines.length - 1]);
    this.revealAt = null;
  }

  private moveTo(line: number): void {
    const ed = this.diff.getModifiedEditor();
    ed.setPosition({ lineNumber: line, column: 1 });
    ed.revealLineInCenterIfOutsideViewport(line);
  }

  private drop(key: string): void {
    const entry = this.open.get(key);
    if (!entry) return;
    if (this.shown === key) this.leave();
    entry.changes.dispose();
    entry.model.dispose();
    this.open.delete(key);
  }
}
