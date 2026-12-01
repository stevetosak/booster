import { keepFocus } from "./input";
import { kindNames, statusText, tabBranch, tabTitle, type Group } from "./model";
import { Dot } from "./Sidebar";

interface Props {
  group: Group;
  current: string | null;
  onSelect(id: string): void;
  onClose(id: string): void;
  onRename(id: string): void;
  onNew(): void;
}

/** The sessions of one group. A double click renames, a middle click closes, and a click leaves the keys with the terminal. */
export function Tabs({ group, current, onSelect, onClose, onRename, onNew }: Props) {
  return (
    <div className="tabs" role="tablist" onMouseDown={keepFocus}>
      {group.sessions.map((s) => {
        const branch = tabBranch(s, group.project);
        return (
          <div
            key={s.id}
            role="tab"
            aria-selected={s.id === current}
            className={s.id === current ? "tab selected" : "tab"}
            title={[kindNames[s.kind], s.dir, statusText(s.status)].filter(Boolean).join("\n")}
            onMouseDown={(ev) => {
              if (ev.button === 0) onSelect(s.id);
              if (ev.button === 1) onClose(s.id);
            }}
            onDoubleClick={() => onRename(s.id)}
          >
            {s.status && <Dot state={s.status.state} />}
            <span className="name">{tabTitle(s)}</span>
            {branch && <span className="branch">{branch}</span>}
            <button
              className="x"
              title="Close (Ctrl+Shift+W)"
              onMouseDown={(ev) => ev.stopPropagation()}
              onDoubleClick={(ev) => ev.stopPropagation()}
              onClick={() => onClose(s.id)}
            >
              ×
            </button>
          </div>
        );
      })}
      <button className="new" title="New session (Ctrl+Shift+T)" onClick={onNew}>
        +
      </button>
    </div>
  );
}
