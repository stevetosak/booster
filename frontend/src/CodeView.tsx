import { ArrowDown, ArrowUp, ChevronRight, FileCode, GitCompare, Lock, TriangleAlert, X } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { reviewNote } from "./changes";
import { CodeFoot } from "./CodeFoot";
import { foldersAround, isOutside, parentOf, type CheckoutState, type OpenFile } from "./code";
import type { CodeRoom, CodeSnapshot } from "./codeRoom";
import type { Changes } from "./core";
import { placeText } from "./editor/diff";
import { keepFocus } from "./input";
import { Kept } from "./Kept";
import { keyOf } from "./keys";

interface Props {
  /** The checkout on the screen. */
  checkout: CheckoutState;
  editor: Pick<CodeSnapshot, "editor" | "editorError">;
  /** The way to another checkout, before the tabs. */
  picker: ReactNode;
  /** The checkout's changes, for how a file in review changed; null until they are read. */
  changes: Changes | null;
  /** Where the cursor is, in the file and among the changes of a review. */
  room: Pick<CodeRoom, "subscribeCursor" | "cursor" | "reviewPlace">;
  /** Where Monaco lives: the same element for the window's life. */
  host: HTMLElement;
  onSelect(path: string): void;
  onClose(path: string): void;
  /** Shows a folder of the breadcrumb in Files. */
  onFolder(folder: string): void;
  onTakeDisk(path: string): void;
  onKeepMine(path: string): void;
  /** Closes a tab with its edits. */
  onDiscard(path: string): void;
  /** The next change of the review, or the one before. */
  onStep(step: 1 | -1): void;
  /** Turns the review on the screen into the file's editor, at the same line. */
  onEdit(): void;
  /** Keeps a preview tab. */
  onKeep(path: string): void;
  /** Puts a text on the clipboard. */
  onCopy(text: string): void;
}

/**
 * The code room: one line with the checkout and its open files, a bar while the
 * edits of the one on the screen wait for the Operator's choice, the editor,
 * over which a review has its way through the changes, and the line at the
 * foot, which begins with the file's place.
 */
export function CodeView({ checkout, editor, picker, changes, room, host, onSelect, onClose, onFolder, onTakeDisk, onKeepMine, onDiscard, onStep, onEdit, onKeep, onCopy }: Props) {
  const active = checkout.files.find((f) => f.path === checkout.active) ?? null;
  const note = noteFor(editor, checkout, active);
  return (
    <>
      <div className="code-strip">
        {picker}
        {checkout.files.length > 0 && <FileTabs files={checkout.files} active={checkout.active} onSelect={onSelect} onClose={onClose} onKeep={onKeep} />}
      </div>
      {active && <FileBars file={active} onTakeDisk={() => onTakeDisk(active.path)} onKeepMine={() => onKeepMine(active.path)} onDiscard={() => onDiscard(active.path)} />}
      <Kept className="code-host" element={host}>
        {note && <div className="code-note">{note}</div>}
        {active?.review && <ReviewWay file={active} room={room} onStep={onStep} onEdit={onEdit} />}
      </Kept>
      <CodeFoot code={room} onCopy={onCopy}>
        {active && <FilePlace file={active} note={reviewNote(changes, active.path)} onFolder={onFolder} />}
      </CodeFoot>
    </>
  );
}

/** What covers the editor instead of a text. */
function noteFor(editor: Props["editor"], checkout: CheckoutState, active: OpenFile | null) {
  if (editor.editorError) return <p>The editor cannot start: {editor.editorError}</p>;
  if (checkout.files.length === 0)
    return (
      <div className="empty-state whole">
        <strong>No file is open.</strong>
        <span>Files ({keyOf("files")}) opens one, Changes ({keyOf("changes")}) reviews one. {keyOf("room")} goes back to the agents.</span>
      </div>
    );
  if (editor.editor !== "ready" || active?.state === "loading") return <p>Reading {active?.path ?? "the file"}…</p>;
  if (active?.state === "error") return <p>{active.path} cannot be opened: {active.error}.</p>;
  if (active?.review && active.baseError) return <p>The base of {active.path} cannot be read: {active.baseError}.</p>;
  if (active?.review && !active.base) return <p>Reading the base of {active.path}…</p>;
  return null;
}

/**
 * The open files; a file with edits not saved has a dot, a file that waits
 * for a choice a warning, and the preview tab an italic name.
 */
function FileTabs({ files, active, onSelect, onClose, onKeep }: { files: OpenFile[]; active: string | null; onSelect(path: string): void; onClose(path: string): void; onKeep(path: string): void }) {
  const names = files.map((f) => baseName(f.path));
  const list = useRef<HTMLDivElement>(null);
  // The chosen tab stays in sight, also when the line gets narrower.
  useLayoutEffect(() => {
    const box = list.current!;
    const sizes = new ResizeObserver(() => box.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }));
    sizes.observe(box); // it also tells of the size at once
    return () => sizes.disconnect();
  }, [active, files.length]);
  return (
    <div className="tabs" role="tablist" aria-label="Open files" ref={list} onMouseDown={keepFocus} onWheel={(ev) => (ev.currentTarget.scrollLeft += ev.deltaY)}>
      {files.map((f, i) => {
        const trouble = f.conflict !== "" || f.state === "error" || f.error !== "";
        const outside = isOutside(f.path);
        // Two files of one name show their folders.
        const twin = names.indexOf(names[i]) !== names.lastIndexOf(names[i]);
        return (
          <div
            key={f.path}
            role="tab"
            aria-selected={f.path === active}
            className={["tab file", f.dirty && "dirty", f.preview && "preview"].filter(Boolean).join(" ")}
            title={[
              f.review ? `The review of ${f.path}` : f.path,
              f.preview && "A preview: the next review takes its place. A double click keeps it.",
              outside && "Outside the checkout: read-only",
              f.dirty && "Edits not saved yet",
              f.conflict && `It ${f.conflict === "removed" ? "was removed" : "changed"} on disk`,
              f.error,
            ]
              .filter(Boolean)
              .join("\n")}
            onMouseDown={(ev) => {
              if (ev.button === 0) onSelect(f.path);
              if (ev.button === 1) onClose(f.path);
            }}
            onDoubleClick={() => onKeep(f.path)}
          >
            {trouble ? <TriangleAlert className="trouble" /> : f.review ? <GitCompare /> : outside ? <Lock /> : <FileCode />}
            <span className="name">{names[i]}</span>
            {twin && <span className="dir">{parentOf(f.path) || "/"}</span>}
            <button className="x" title={`Close (${keyOf("close")})`} onMouseDown={(ev) => ev.stopPropagation()} onClick={() => onClose(f.path)}>
              <X />
              <span className="dot" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Where the file on the screen is. A review names its file over the code, so the foot says how that one changed. */
function FilePlace({ file, note, onFolder }: { file: OpenFile; note: string; onFolder(folder: string): void }) {
  if (file.review) return <span className="crumbs">{note}</span>;
  return isOutside(file.path) ? <OutsidePath path={file.path} /> : <Crumbs path={file.path} onFolder={onFolder} />;
}

/** The path of the file on the screen; a folder shows itself in Files. */
function Crumbs({ path, onFolder }: { path: string; onFolder(folder: string): void }) {
  const folders = foldersAround(path).slice(1);
  return (
    <nav className="crumbs" aria-label="The file's place">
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

/** The place of a file outside the checkout: its whole path, which Files does not show. */
function OutsidePath({ path }: { path: string }) {
  return (
    <nav className="crumbs" aria-label="The file's place">
      <span className="here">{path}</span>
      <span className="read-only">
        <Lock />
        read-only
      </span>
    </nav>
  );
}

/** The way through a review, a small island over the code: its file, where the cursor is among the changes, the steps between them, and the file's editor. */
function ReviewWay({ file, room, onStep, onEdit }: { file: OpenFile; room: Props["room"]; onStep(step: 1 | -1): void; onEdit(): void }) {
  const place = useSyncExternalStore(room.subscribeCursor, room.reviewPlace, room.reviewPlace);
  const last = place?.of || 1; // before the changes are known there is room for one of them
  const folder = parentOf(file.path);
  return (
    <div className="foot-island review-way" role="toolbar" aria-label="The way through the review" onMouseDown={keepFocus}>
      <GitCompare />
      <span className="file" title={file.path}>
        {folder && <span className="dir">{folder}/</span>}
        <strong>{baseName(file.path)}</strong>
      </span>
      {/* It is as wide as its longest text, so no step moves a button. */}
      <span className="num" data-longest={placeText({ at: last, of: last })}>
        {placeText(place)}
      </span>
      <button className="btn sm" type="button" title="The change before; before the first, the file before" onClick={() => onStep(-1)}>
        <ArrowUp />
        <kbd>{keyOf("previousChange")}</kbd>
      </button>
      <button className="btn sm" type="button" title="The next change; after the last, the next file" onClick={() => onStep(1)}>
        <ArrowDown />
        <kbd>{keyOf("nextChange")}</kbd>
      </button>
      {file.version !== "" && (
        <button className="btn sm" type="button" title="Edit the file at this line; the review is read-only" onClick={onEdit}>
          <FileCode />
          Edit
          <kbd>{keyOf("editFile")}</kbd>
        </button>
      )}
    </div>
  );
}

/** What a file's edits wait for: the Operator's choice in a conflict, or the next try after a save that failed. */
export function FileBars({ file, onTakeDisk, onKeepMine, onDiscard }: { file: OpenFile; onTakeDisk(): void; onKeepMine(): void; onDiscard(): void }) {
  if (file.conflict) return <ConflictBar file={file} onTakeDisk={onTakeDisk} onKeepMine={onKeepMine} onDiscard={onDiscard} />;
  if (file.state !== "ready" || !file.error) return null;
  return (
    <div className="code-bar" role="alert">
      <TriangleAlert />
      <span>The last save failed: {file.error}. booster tries again when the editor loses the keys, or on {keyOf("save")}.</span>
    </div>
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
        <button className="btn sm" type="button" onClick={onDiscard}>
          Close the tab
        </button>
      ) : (
        <button className="btn sm" type="button" onClick={onTakeDisk}>
          Load the disk version
        </button>
      )}
      <button className="btn sm" type="button" onClick={onKeepMine}>
        {removed ? "Keep mine and save it again" : "Keep mine and save over it"}
      </button>
    </div>
  );
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
