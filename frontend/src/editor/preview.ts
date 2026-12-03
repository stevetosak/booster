/**
 * Find in files' preview: a read-only editor that shows a hit's file at its
 * line, with the matches marked, in the code room's look. One model at a
 * time, of its own scheme, so that it is no file's model and the path still
 * gives it its language.
 */

import * as monaco from "monaco-editor";
import type { Preview } from "../codeRoom";

export class FilePreview implements Preview {
  private readonly editor: monaco.editor.IStandaloneCodeEditor;
  private readonly marks: monaco.editor.IEditorDecorationsCollection;
  private model: monaco.editor.ITextModel | null = null;

  constructor(host: HTMLElement) {
    this.editor = monaco.editor.create(host, {
      model: null,
      readOnly: true,
      domReadOnly: true,
      automaticLayout: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      contextmenu: false,
      folding: false,
      glyphMargin: false,
      lineNumbersMinChars: 3,
      stickyScroll: { enabled: false },
      overviewRulerLanes: 0,
    });
    this.marks = this.editor.createDecorationsCollection();
  }

  show(dir: string, path: string, text: string, line: number, columns: readonly (readonly [number, number])[]): void {
    // A file outside the checkout has its absolute path.
    const uri = monaco.Uri.from({ scheme: "booster-preview", path: path.startsWith("/") ? path : `${dir}/${path}` });
    if (this.model?.uri.toString() !== uri.toString()) {
      this.clear();
      monaco.editor.getModel(uri)?.dispose();
      this.model = monaco.editor.createModel(text, undefined, uri);
      this.editor.setModel(this.model);
    } else if (this.model.getValue() !== text) {
      this.model.setValue(text);
    }
    this.marks.set([
      { range: new monaco.Range(line, 1, line, 1), options: { isWholeLine: true, className: "find-line" } },
      ...columns.map(([from, to]) => ({ range: new monaco.Range(line, from + 1, line, to + 1), options: { inlineClassName: "find-hit" } })),
    ]);
    this.editor.revealLineInCenter(line);
  }

  clear(): void {
    this.marks.clear();
    this.editor.setModel(null);
    this.model?.dispose();
    this.model = null;
  }

  dispose(): void {
    this.clear();
    this.editor.dispose();
  }
}
