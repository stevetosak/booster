import { ChevronDown, GitBranch, Hand, NotebookPen, SquareKanban } from "lucide-react";
import { keepFocus } from "./input";
import type { Group } from "./model";

interface Props {
  /** The group on the screen; null on the Board. */
  group: Group | null;
  branch: string;
  /** How many agents wait for the Operator, in every Project. */
  waiting: number;
  onSwitch(): void;
  onNote(): void;
  onNextWaiting(): void;
}

/**
 * The top bar: where the window is (the Board, or a Project with its branch),
 * and on the right a new note and the waiting agents.
 */
export function TopBar({ group, branch, waiting, onSwitch, onNote, onNextWaiting }: Props) {
  return (
    <header className="topbar" onMouseDown={keepFocus}>
      <div className="left">
        {group ? (
          <>
            <button className="widget" type="button" title="Switch Project (Ctrl+Shift+P)" onClick={onSwitch}>
              <strong>{group.name}</strong>
              <ChevronDown className="chev" />
            </button>
            {branch && (
              <span className="widget" title="The branch of the checkout on the screen">
                <GitBranch />
                <span className="label">{branch}</span>
              </span>
            )}
          </>
        ) : (
          <span className="place-title">
            <SquareKanban />
            <strong>Board</strong>
            <span className="label">every Project</span>
          </span>
        )}
      </div>
      <div className="right">
        <button className="tool-btn" type="button" title="Write a note (Ctrl+Shift+N)" onClick={onNote}>
          <NotebookPen />
          <span className="label">Note</span>
        </button>
        {waiting > 0 && (
          <button className="tool-btn waiting" type="button" title="Go to the next agent that waits" onClick={onNextWaiting}>
            <Hand />
            <span className="label">{waiting} waiting</span>
            <kbd>Ctrl+Shift+J</kbd>
          </button>
        )}
      </div>
    </header>
  );
}
