/** Puts the text on disk into an editor's model. */

import * as monaco from "monaco-editor";
import { textEdit } from "./edit";

/** Makes a model's text the given one with the smallest edit, as one step of its undo. */
export function replaceText(model: monaco.editor.ITextModel, text: string): void {
  const edit = textEdit(model.getValue(), text.replace(/\r\n|\r|\n/g, model.getEOL()));
  if (!edit) return;
  const range = monaco.Range.fromPositions(model.getPositionAt(edit.start), model.getPositionAt(edit.end));
  model.pushStackElement();
  model.pushEditOperations([], [{ range, text: edit.text }], () => null);
  model.pushStackElement();
}
