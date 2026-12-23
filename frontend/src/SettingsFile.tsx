import { ArrowLeft, FileJson } from "lucide-react";
import type { ReactNode } from "react";
import { FileBars } from "./CodeView";
import type { OpenFile } from "./code";
import type { CodeSnapshot } from "./codeRoom";
import { Kept } from "./Kept";
import { keyOf } from "./keys";

interface Props {
  file: OpenFile;
  /** The file's path, as the window names it. */
  path: string;
  editor: Pick<CodeSnapshot, "editor" | "editorError">;
  /** Where the editor lives: the same element for the window's life. */
  host: HTMLElement;
  /** Back to the settings, once the edits are saved. */
  onBack(): void;
  onTakeDisk(): void;
  onKeepMine(): void;
  /** Closes the file with its edits. */
  onDiscard(): void;
  /** The line under the editor. */
  foot: ReactNode;
}

/** A file of the config folder in Settings: the settings file or a theme, in an editor that completes and checks it from its schema. */
export function SettingsFile({ file, path, editor, host, onBack, onTakeDisk, onKeepMine, onDiscard, foot }: Props) {
  return (
    <div className="settings-file">
      <div className="set-file-head">
        <button className="btn sm" type="button" title={`Back to the settings (${keyOf("close")})`} onClick={onBack}>
          <ArrowLeft />
          Settings
        </button>
        <FileJson />
        <span className="path">{path}</span>
        {file.dirty && !file.conflict && <span className="unsaved">Edits not saved yet; {keyOf("save")} saves them</span>}
      </div>
      <FileBars file={file} onTakeDisk={onTakeDisk} onKeepMine={onKeepMine} onDiscard={onDiscard} />
      <Kept className="code-host" element={host}>
        <Note file={file} editor={editor} />
      </Kept>
      {foot}
    </div>
  );
}

/** What covers the editor instead of the text. */
function Note({ file, editor }: Pick<Props, "file" | "editor">) {
  const say = editor.editorError
    ? `The editor cannot start: ${editor.editorError}`
    : file.state === "error"
      ? `${file.path} cannot be opened: ${file.error}.`
      : editor.editor !== "ready" || file.state === "loading"
        ? `Reading ${file.path}…`
        : "";
  return say ? (
    <div className="code-note">
      <p>{say}</p>
    </div>
  ) : null;
}
