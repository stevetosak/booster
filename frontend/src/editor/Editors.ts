/**
 * The code room's one Monaco editor and its texts: a model per checkout and
 * path while its tab is open, with the mark of its saved text and where the
 * Operator was in it. The code room loads this module only when it first
 * shows, so the window without it stays small.
 */

import { getService, ILanguageService } from "@codingame/monaco-vscode-api/services";
import * as monaco from "monaco-editor";
import type { Cursor, TextEvents, Texts } from "../codeRoom";
import { textEdit } from "./edit";
import { startEditor } from "./monaco";
import { themeOf } from "./theme";

interface Open {
  model: monaco.editor.ITextModel;
  /** The alternative version id of the text on disk: the same id is the same text, also after an undo. */
  saved: number;
  view: monaco.editor.ICodeEditorViewState | null;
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
  private readonly open = new Map<string, Open>();
  private shown: string | null = null;
  /** A reload's own edit is no edit of the Operator's. */
  private reloading = false;

  constructor(
    host: HTMLElement,
    private readonly events: TextEvents,
    /** A language's name, as people call it, by its id. */
    private readonly languageName: (id: string) => string,
  ) {
    this.editor = monaco.editor.create(host, { model: null, automaticLayout: true });
    this.editor.onDidBlurEditorText(() => events.blur());
    this.editor.onDidChangeCursorPosition(() => events.cursor());
    this.editor.onDidChangeModel(() => events.cursor());
    this.editor.onDidChangeModelLanguage(() => events.cursor());
  }

  load(dir: string, path: string, text: string): void {
    const key = keyOf(dir, path);
    this.drop(key);
    const uri = monaco.Uri.file(`${dir}/${path}`);
    monaco.editor.getModel(uri)?.dispose();
    const model = monaco.editor.createModel(text, undefined, uri);
    const entry: Open = { model, saved: model.getAlternativeVersionId(), view: null, changes: { dispose() {} } };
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

  close(dir: string, path: string): void {
    this.drop(keyOf(dir, path));
  }

  show(dir: string, path: string | null): void {
    const key = path === null ? null : keyOf(dir, path);
    if (key === this.shown) return;
    const before = this.shown === null ? undefined : this.open.get(this.shown);
    if (before) before.view = this.editor.saveViewState();
    const next = key === null ? undefined : this.open.get(key);
    this.editor.setModel(next?.model ?? null);
    if (next?.view) this.editor.restoreViewState(next.view);
    this.shown = next ? key : null;
  }

  focus(): void {
    this.editor.focus();
  }

  cursor(): Cursor | null {
    const model = this.editor.getModel();
    const at = this.editor.getPosition();
    if (!model || !at) return null;
    return { line: at.lineNumber, column: at.column, language: this.languageName(model.getLanguageId()) };
  }

  dispose(): void {
    for (const key of [...this.open.keys()]) this.drop(key);
    this.editor.dispose();
  }

  private drop(key: string): void {
    const entry = this.open.get(key);
    if (!entry) return;
    if (this.shown === key) {
      this.editor.setModel(null);
      this.shown = null;
    }
    entry.changes.dispose();
    entry.model.dispose();
    this.open.delete(key);
  }
}
