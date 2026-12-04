import { GitCompare, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type Ref } from "react";
import type { Session } from "./core";
import { keepFocus, takeKey } from "./input";
import { kindNames, sessionState, shortDir, statusText, tabBranch, tabTitle, type Group } from "./model";
import { StateMark } from "./StateMark";

interface Props {
  group: Group;
  current: string | null;
  home: string;
  /** The session whose name is a field now. */
  renaming: string | null;
  onSelect(id: string): void;
  onClose(id: string): void;
  onRename(id: string): void;
  /** The rename ends: the new name, or null to keep the old one. */
  onRenamed(id: string, name: string | null): void;
  /** A right click on a tab, at that point. */
  onMenu(id: string, x: number, y: number): void;
  onNew(): void;
  /** The + button, which New session drops from. */
  newRef?: Ref<HTMLButtonElement>;
  /** New session is open under the +. */
  newOpen?: boolean;
  /** The changes of the checkout on the screen, when it has any. */
  changes: { files: number; added: number; removed: number } | null;
  /** Opens their review in the code room. */
  onReview(): void;
}

/**
 * The sessions of one group. A tab in Folders names its folder, one in a
 * worktree its branch. A double click renames in the tab, a middle click
 * closes, a right click opens the tab menu, and a click leaves the keys with
 * the terminal. At the end, the changes of the checkout on the screen open
 * their review.
 */
export function Tabs({ group, current, home, renaming, onSelect, onClose, onRename, onRenamed, onMenu, onNew, newRef, newOpen, changes, onReview }: Props) {
  return (
    <div className="tabs" role="tablist" onMouseDown={keepFocus}>
      {group.sessions.map((s) => {
        const where = group.project ? tabBranch(s, group.project) : shortDir(s.dir, home);
        return (
          <div
            key={s.id}
            role="tab"
            aria-selected={s.id === current}
            className="tab"
            title={[kindNames[s.kind], s.dir, statusText(s.status)].filter(Boolean).join("\n")}
            onMouseDown={(ev) => {
              if (ev.button === 0) onSelect(s.id);
              if (ev.button === 1) onClose(s.id);
            }}
            onDoubleClick={() => onRename(s.id)}
            onContextMenu={(ev) => {
              ev.preventDefault();
              onMenu(s.id, ev.clientX, ev.clientY);
            }}
          >
            <StateMark state={sessionState(s)} />
            {s.id === renaming ? <NameField session={s} onEnd={(name) => onRenamed(s.id, name)} /> : <span className="name">{tabTitle(s)}</span>}
            {where && <span className="dir">{where}</span>}
            <button
              className="x"
              title="Close (Ctrl+Shift+W)"
              onMouseDown={(ev) => ev.stopPropagation()}
              onDoubleClick={(ev) => ev.stopPropagation()}
              onClick={() => onClose(s.id)}
            >
              <X />
            </button>
          </div>
        );
      })}
      <button ref={newRef} className="new" title="New session (Ctrl+Shift+T)" aria-haspopup="menu" aria-expanded={newOpen ?? false} onClick={onNew}>
        <Plus />
        <span className="visually-hidden">New session</span>
      </button>
      {changes && changes.files > 0 && (
        <>
          <span className="fill" />
          <button className="handoff" type="button" title="Review the changes in the code room (Ctrl+Shift+3)" onClick={onReview}>
            <GitCompare />
            {changes.files === 1 ? "1 file" : `${changes.files} files`}
            {changes.added > 0 && <span className="add">+{changes.added}</span>}
            {changes.removed > 0 && <span className="del">-{changes.removed}</span>}
          </button>
        </>
      )}
    </div>
  );
}

/**
 * The tab's name as a field, with the name the tab shows. Enter or a click
 * beside it keeps the name, Esc keeps the old one; an empty name shows the
 * program's own title. A command that takes the tab off the screen ends the
 * rename and keeps the old name.
 */
function NameField({ session, onEnd }: { session: Session; onEnd(name: string | null): void }) {
  const [shown] = useState(() => tabTitle(session));
  const [name, setName] = useState(shown);
  const field = useRef<HTMLInputElement>(null);
  const ended = useRef(false);
  const end = (kept: string | null) => {
    if (ended.current) return;
    ended.current = true;
    onEnd(kept === shown ? null : kept);
  };
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  // A click beside the field: the tab strip and the rail keep the focus where it is, so no blur tells.
  useEffect(() => {
    const beside = (ev: MouseEvent) => ev.target !== field.current && end(name);
    window.addEventListener("mousedown", beside, true);
    return () => window.removeEventListener("mousedown", beside, true);
  });
  return (
    <input
      ref={field}
      className="name-field"
      value={name}
      maxLength={80}
      spellCheck={false}
      aria-label="Name of the session"
      placeholder={tabTitle({ ...session, name: undefined })}
      onChange={(ev) => setName(ev.target.value)}
      onKeyDown={(ev) => {
        if (ev.key !== "Enter" && ev.key !== "Escape") return;
        takeKey(ev);
        end(ev.key === "Enter" ? name : null);
      }}
      // Another window that takes the focus leaves the rename open.
      onBlur={() => document.hasFocus() && end(name)}
      onMouseDown={(ev) => ev.stopPropagation()}
      onDoubleClick={(ev) => ev.stopPropagation()}
      onContextMenu={(ev) => ev.stopPropagation()}
    />
  );
}

/** A command of the tab menu. */
export type TabCommand = "rename" | "close" | "closeOthers" | "new";

export interface TabMenuEntry {
  command: TabCommand;
  label: string;
  keys?: string;
  disabled?: boolean;
  ruleAbove?: boolean;
}

/** The tab menu of a session in its group. */
export function tabMenu(group: Group, session: Session): TabMenuEntry[] {
  const others = group.sessions.some((s) => s.id !== session.id);
  return [
    { command: "rename", label: "Rename", keys: "Ctrl+Shift+R" },
    { command: "close", label: "Close", keys: "Ctrl+Shift+W", ruleAbove: true },
    { command: "closeOthers", label: "Close others", disabled: !others },
    { command: "new", label: group.project ? "New session in this checkout" : "New session in this folder", ruleAbove: true },
  ];
}

/** Where a new session beside this one starts: its checkout, or in Folders its folder. */
export function beside(group: Group, session: Session): string | undefined {
  return group.project ? session.worktree : session.dir;
}
