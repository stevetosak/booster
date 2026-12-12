/**
 * The editor of the Settings place's files: one Monaco editor with a model
 * per open file, whose names the schemas of booster's settings and themes
 * match, so that VS Code's JSON features complete and check them.
 */

import * as monaco from "monaco-editor";
import type { Cursor, FoundSymbol, Look, Place, Preview, Stepped, TextEvents, Texts } from "../codeRoom";
import { configPlace, configSchemas, modelPath } from "../configFiles";
import type { ShellKey } from "../shellKeys";
import { FileTexts } from "./files";
import { setJsonSchemas, startEditor } from "./monaco";
import { FilePreview } from "./preview";
import { replaceText } from "./replace";

/** The scheme of the models of the config folder's files. */
const scheme = "booster-config";

interface Open {
  model: monaco.editor.ITextModel;
  /** Keeps the model while the file is open; disposing it destroys the model. */
  held: Promise<monaco.IDisposable>;
  /** The alternative version id of the text on disk: the same id is the same text, also after an undo. */
  saved: number;
  view: monaco.editor.ICodeEditorViewState | null;
  changes: monaco.IDisposable;
}

/** Starts Monaco and makes the editor in host; themes gives the ids of the themes there are when a file opens. */
export async function createConfigEditor(host: HTMLElement, events: TextEvents, themes: () => readonly string[]): Promise<Texts> {
  await startEditor();
  const files = await FileTexts.start(async (path) => {
    throw new Error(`${path} is not open in Settings`);
  }, scheme);
  return new ConfigEditor(host, events, themes, files);
}

class ConfigEditor implements Texts {
  private readonly editor: monaco.editor.IStandaloneCodeEditor;
  private readonly open = new Map<string, Open>();
  private shown: string | null = null;
  /** A reload's own edit is no edit of the Operator's. */
  private reloading = false;
  /** The editor was given the keys while it showed nothing: the next text takes them. */
  private keysWait = false;

  constructor(
    host: HTMLElement,
    private readonly events: TextEvents,
    private readonly themes: () => readonly string[],
    private readonly files: FileTexts,
  ) {
    this.editor = monaco.editor.create(host, { model: null, automaticLayout: true });
    this.editor.onDidBlurEditorText(() => events.blur());
    this.editor.onDidChangeCursorPosition(() => events.cursor());
    this.editor.onDidChangeModel(() => events.cursor());
  }

  load(_place: Place, path: string, text: string): void {
    this.drop(path);
    setJsonSchemas(configSchemas(this.themes())).catch((e: unknown) => console.warn("the schemas of the settings:", e));
    const uri = monaco.Uri.from({ scheme, path: modelPath(path) });
    // A file closed a moment ago can still have its model.
    const had = monaco.editor.getModel(uri);
    had?.setValue(text);
    const model = had ?? monaco.editor.createModel(text, "json", uri);
    const held = this.files.hold(uri).catch((e: unknown) => {
      console.warn(`hold ${uri.path}:`, e);
      return model; // with no reference, the file disposes its model itself
    });
    const entry: Open = { model, held, saved: model.getAlternativeVersionId(), view: null, changes: { dispose() {} } };
    entry.changes = model.onDidChangeContent(() => {
      if (!this.reloading) this.events.dirty(configPlace.dir, path, model.getAlternativeVersionId() !== entry.saved);
    });
    this.open.set(path, entry);
  }

  text(_dir: string, path: string): { text: string; mark: number } | null {
    const m = this.open.get(path)?.model;
    return m ? { text: m.getValue(), mark: m.getAlternativeVersionId() } : null;
  }

  saved(_dir: string, path: string, mark: number): boolean {
    const entry = this.open.get(path);
    if (!entry) return false;
    entry.saved = mark;
    return entry.model.getAlternativeVersionId() !== mark;
  }

  reload(_dir: string, path: string, text: string): void {
    const entry = this.open.get(path);
    if (!entry) return;
    this.reloading = true;
    try {
      replaceText(entry.model, text);
    } finally {
      this.reloading = false;
    }
    entry.saved = entry.model.getAlternativeVersionId();
  }

  close(_dir: string, path: string): void {
    this.drop(path);
  }

  show(_dir: string, path: string | null, look: Look): void {
    const next = path === null ? undefined : this.open.get(path);
    this.editor.updateOptions({ readOnly: look.readOnly });
    if (next && path === this.shown) return;
    this.leave();
    if (!next) return;
    this.editor.setModel(next.model);
    if (next.view) this.editor.restoreViewState(next.view);
    this.shown = path;
    if (this.keysWait) this.focus();
  }

  focus(): void {
    this.keysWait = this.shown === null;
    if (!this.keysWait) this.editor.focus();
  }

  edit(key: ShellKey): boolean {
    if (!this.editor.hasTextFocus()) return false;
    this.editor.trigger("keyboard", key, null);
    return true;
  }

  cursor(): Cursor | null {
    const at = this.editor.getModel() && this.editor.getPosition();
    return at ? { line: at.lineNumber, column: at.column, language: "JSON", server: null } : null;
  }

  preview(host: HTMLElement): Preview {
    return new FilePreview(host);
  }

  dispose(): void {
    for (const path of [...this.open.keys()]) this.drop(path);
    this.editor.dispose();
    this.files.dispose();
  }

  // The config folder has no changes to review, no jumps and no language servers.
  base(): void {}
  goTo(): void {}
  setServerIdle(): void {}
  step(): Stepped {
    return "end";
  }
  travel(): null {
    return null;
  }
  selection(): null {
    return null;
  }
  reviewPlace(): null {
    return null;
  }
  symbols(): Promise<FoundSymbol[]> {
    return Promise.resolve([]);
  }

  /** Keeps where the Operator was in what shows, and shows nothing. */
  private leave(): void {
    const before = this.shown === null ? undefined : this.open.get(this.shown);
    if (before) before.view = this.editor.saveViewState();
    this.editor.setModel(null);
    this.shown = null;
  }

  private drop(path: string): void {
    const entry = this.open.get(path);
    if (!entry) return;
    if (this.shown === path) this.leave();
    entry.changes.dispose();
    void entry.held.then((h) => h.dispose());
    this.open.delete(path);
  }
}
