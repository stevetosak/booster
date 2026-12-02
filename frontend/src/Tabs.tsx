import { GitCompare, Plus, X } from "lucide-react";
import { keepFocus } from "./input";
import { kindNames, sessionState, shortDir, statusText, tabBranch, tabTitle, type Group } from "./model";
import { StateMark } from "./StateMark";

interface Props {
  group: Group;
  current: string | null;
  home: string;
  onSelect(id: string): void;
  onClose(id: string): void;
  onRename(id: string): void;
  onNew(): void;
  /** The changes of the checkout on the screen, when it has any. */
  changes: { files: number; added: number; removed: number } | null;
  /** Opens their review in the code room. */
  onReview(): void;
}

/**
 * The sessions of one group. A tab in Folders names its folder, one in a
 * worktree its branch. A double click renames, a middle click closes, and a
 * click leaves the keys with the terminal. At the end, the changes of the
 * checkout on the screen open their review.
 */
export function Tabs({ group, current, home, onSelect, onClose, onRename, onNew, changes, onReview }: Props) {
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
          >
            <StateMark state={sessionState(s)} />
            <span className="name">{tabTitle(s)}</span>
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
      <button className="new" title="New session (Ctrl+Shift+T)" onClick={onNew}>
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
