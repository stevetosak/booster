import { ChevronRight, FileCode, TriangleAlert, X } from "lucide-react";
import { Fragment, type RefObject } from "react";
import { foldersAround, parentOf, type CheckoutState, type OpenFile } from "./code";
import type { CodeSnapshot } from "./codeRoom";
import { keepFocus } from "./input";

interface Props {
  /** The checkout on the screen. */
  checkout: CheckoutState;
  editor: Pick<CodeSnapshot, "editor" | "editorError">;
  /** Where Monaco lives: the same element for the window's life. */
  host: RefObject<HTMLDivElement>;
  onSelect(path: string): void;
  onClose(path: string): void;
  /** Shows a folder of the breadcrumb in Files. */
  onFolder(folder: string): void;
  onTakeDisk(path: string): void;
  onKeepMine(path: string): void;
  /** Closes a tab with its edits. */
  onDiscard(path: string): void;
}

/**
 * The code room: the open files as tabs, the breadcrumb of the one on the
 * screen, a bar while its edits wait for the Operator's choice, and the
 * editor.
 */
export function CodeView({ checkout, editor, host, onSelect, onClose, onFolder, onTakeDisk, onKeepMine, onDiscard }: Props) {
  const active = checkout.files.find((f) => f.path === checkout.active) ?? null;
  const note = noteFor(editor, checkout, active);
  return (
    <>
      {checkout.files.length > 0 && <FileTabs files={checkout.files} active={checkout.active} onSelect={onSelect} onClose={onClose} />}
      {active && <Crumbs path={active.path} onFolder={onFolder} />}
      {active?.conflict && <ConflictBar file={active} onTakeDisk={() => onTakeDisk(active.path)} onKeepMine={() => onKeepMine(active.path)} onDiscard={() => onDiscard(active.path)} />}
      {active?.state === "ready" && active.error && !active.conflict && (
        <div className="code-bar" role="alert">
          <TriangleAlert />
          <span>
            The last save failed: {active.error}. booster tries again when the editor loses the keys, or on Ctrl+S.
          </span>
        </div>
      )}
      <div className="code-host">
        <div className="monaco" ref={host} />
        {note && <div className="code-note">{note}</div>}
      </div>
    </>
  );
}

/** What covers the editor instead of a text. */
function noteFor(editor: Props["editor"], checkout: CheckoutState, active: OpenFile | null) {
  if (editor.editorError) return <p>The editor cannot start: {editor.editorError}</p>;
  if (checkout.files.length === 0)
    return (
      <div className="empty whole">
        <strong>No file is open.</strong>
        <span>Files (Ctrl+Shift+2) opens one. Ctrl+Shift+Space goes back to the agents.</span>
      </div>
    );
  if (editor.editor !== "ready" || active?.state === "loading") return <p>Reading {active?.path ?? "the file"}…</p>;
  if (active?.state === "error") return <p>{active.path} cannot be opened: {active.error}.</p>;
  return null;
}

/** The open files; a file with edits not saved has a dot, a file that waits for a choice a warning. */
function FileTabs({ files, active, onSelect, onClose }: { files: OpenFile[]; active: string | null; onSelect(path: string): void; onClose(path: string): void }) {
  const names = files.map((f) => baseName(f.path));
  return (
    <div className="tabs" role="tablist" aria-label="Open files" onMouseDown={keepFocus}>
      {files.map((f, i) => {
        const trouble = f.conflict !== "" || f.state === "error" || f.error !== "";
        // Two files of one name show their folders.
        const twin = names.indexOf(names[i]) !== names.lastIndexOf(names[i]);
        return (
          <div
            key={f.path}
            role="tab"
            aria-selected={f.path === active}
            className={f.dirty ? "tab file dirty" : "tab file"}
            title={[f.path, f.dirty && "Edits not saved yet", f.conflict && `It ${f.conflict === "removed" ? "was removed" : "changed"} on disk`, f.error].filter(Boolean).join("\n")}
            onMouseDown={(ev) => {
              if (ev.button === 0) onSelect(f.path);
              if (ev.button === 1) onClose(f.path);
            }}
          >
            {trouble ? <TriangleAlert className="trouble" /> : <FileCode />}
            <span className="name">{names[i]}</span>
            {twin && <span className="dir">{parentOf(f.path) || "/"}</span>}
            <button className="x" title="Close (Ctrl+Shift+W)" onMouseDown={(ev) => ev.stopPropagation()} onClick={() => onClose(f.path)}>
              <X />
              <span className="dot" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The path of the file on the screen; a folder shows itself in Files. */
function Crumbs({ path, onFolder }: { path: string; onFolder(folder: string): void }) {
  const folders = foldersAround(path).slice(1);
  return (
    <nav className="crumbs" aria-label="The file's place" onMouseDown={keepFocus}>
      {folders.map((f) => (
        <Fragment key={f}>
          <button type="button" title="Show in Files" onClick={() => onFolder(f)}>
            {baseName(f)}
          </button>
          <ChevronRight />
        </Fragment>
      ))}
      <span className="here">{baseName(path)}</span>
    </nav>
  );
}

/** The file changed or was removed on disk while it held edits: the Operator chooses whose text stays. */
function ConflictBar({ file, onTakeDisk, onKeepMine, onDiscard }: { file: OpenFile; onTakeDisk(): void; onKeepMine(): void; onDiscard(): void }) {
  const name = baseName(file.path);
  const removed = file.conflict === "removed";
  return (
    <div className="code-bar conflict" role="alert" onMouseDown={keepFocus}>
      <TriangleAlert />
      <span>
        {name} {removed ? "was removed" : "changed"} on disk while you edited it. Your edits are not saved until you choose.
      </span>
      {removed ? (
        <button className="btn" type="button" onClick={onDiscard}>
          Close the tab
        </button>
      ) : (
        <button className="btn" type="button" onClick={onTakeDisk}>
          Load the disk version
        </button>
      )}
      <button className="btn" type="button" onClick={onKeepMine}>
        {removed ? "Keep mine and save it again" : "Keep mine and save over it"}
      </button>
    </div>
  );
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
