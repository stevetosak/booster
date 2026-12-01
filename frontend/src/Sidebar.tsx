import { keepFocus } from "./input";
import type { Group } from "./model";

interface Props {
  groups: Group[];
  /** The selected group; null while the Board is open. */
  selected: string | null;
  board: boolean;
  onBoard(): void;
  onSelect(key: string): void;
}

/** The Board, then the Projects, each with its strongest agent state. A click leaves the keys with the terminal. */
export function Sidebar({ groups, selected, board, onBoard, onSelect }: Props) {
  return (
    <nav className="sidebar" onMouseDown={keepFocus}>
      <button className={board ? "row selected" : "row"} onClick={onBoard} title="Ctrl+Shift+B">
        Board
      </button>
      <h2>Projects</h2>
      {groups.map((g) => (
        <button key={g.key} className={g.key === selected ? "row selected" : "row"} onClick={() => onSelect(g.key)} title={g.project?.error ?? g.project?.dir}>
          <Dot state={g.state} />
          <span className={g.project?.error ? "name broken" : "name"}>{g.name}</span>
          {g.sessions.length > 0 && <span className="count">{g.sessions.length}</span>}
        </button>
      ))}
    </nav>
  );
}

/** A state as a mark: "!" waits for the Operator. */
export function Dot({ state }: { state: string }) {
  return (
    <span className={`dot ${state}`} title={state === "none" ? "no agent" : state}>
      {state === "waiting" ? "!" : ""}
    </span>
  );
}
