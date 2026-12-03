import { GitBranch, Unplug } from "lucide-react";
import { useSyncExternalStore } from "react";
import { plural } from "./board";
import type { CodeRoom } from "./codeRoom";
import { keepFocus } from "./input";
import { StateMark } from "./StateMark";

interface Props {
  /** The Board with its counts (none before the first feed), or a group with its branch and folder. */
  place: { board: true; counts: { projects: number; sessions: number } | null } | { board: false; branch: string; dir: string };
  working: number;
  waiting: number;
  lost: boolean;
  /** The code room on the screen, for the cursor's place. */
  code: CodeRoom | null;
  onBoard(): void;
  onNextWaiting(): void;
}

/** The status bar: the place on the left; the working and waiting agents and a lost core on the right. */
export function StatusBar({ place, working, waiting, lost, code, onBoard, onNextWaiting }: Props) {
  return (
    <footer className="statusbar" onMouseDown={keepFocus}>
      {place.board ? (
        place.counts && (
          <span className="item">
            {plural(place.counts.projects, "Project", "Projects")}, {plural(place.counts.sessions, "session", "sessions")}
          </span>
        )
      ) : (
        <>
          {place.branch && (
            <span className="item">
              <GitBranch />
              {place.branch}
            </span>
          )}
          {place.dir && (
            <span className="item dir" title={place.dir}>
              {place.dir}
            </span>
          )}
        </>
      )}
      <span className="fill" />
      {code && <CursorPlace code={code} />}
      {working > 0 && (
        <button className="item" type="button" title="The Board (Ctrl+Shift+B)" onClick={onBoard}>
          <StateMark state="working" />
          {working} working
        </button>
      )}
      {waiting > 0 && (
        <button className="item waiting" type="button" title="The next agent that waits (Ctrl+Shift+J)" onClick={onNextWaiting}>
          <StateMark state="waiting" />
          {waiting} waiting
        </button>
      )}
      {lost && (
        <span className="item lost">
          <Unplug />
          Core lost
        </span>
      )}
    </footer>
  );
}

/** The line and column of the cursor, and the file's language; it renders alone at each move. */
function CursorPlace({ code }: { code: CodeRoom }) {
  const cursor = useSyncExternalStore(code.subscribeCursor, code.cursor);
  if (!cursor) return null;
  return (
    <>
      <span className="item">
        {cursor.line}:{cursor.column}
      </span>
      <span className="item">{cursor.language}</span>
    </>
  );
}
