import { CircleAlert, GitBranch, Unplug } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";
import { plural } from "./board";
import type { CodeRoom } from "./codeRoom";
import type { ServerState } from "./editor/servers";
import { keepFocus } from "./input";
import { StateMark } from "./StateMark";

interface Props {
  /** The Board with its counts (none before the first feed), or the branch and the path of what shows: a group's folder, or the settings file. */
  place: { board: true; counts: { projects: number; sessions: number } | null } | { board: false; branch: string; dir: string };
  working: number;
  waiting: number;
  lost: boolean;
  /** The code room on the screen, or the file that Settings edits, for the cursor's place and the file's language server. */
  code: CodeRoom | null;
  /** Puts text on the clipboard: a server's install command. */
  onCopy(text: string): void;
  onBoard(): void;
  onNextWaiting(): void;
  /** The bottom panel's buttons, at the left end. */
  panel?: ReactNode;
}

/** The status bar: the bottom panel's buttons and the place on the left; the working and waiting agents and a lost core on the right. */
export function StatusBar({ place, working, waiting, lost, code, onCopy, onBoard, onNextWaiting, panel }: Props) {
  return (
    <footer className="statusbar" onMouseDown={keepFocus}>
      {panel}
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
      {code && <CursorPlace code={code} onCopy={onCopy} />}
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

/** The line and column of the cursor, the file's language and its server; it renders alone at each move. */
function CursorPlace({ code, onCopy }: { code: CodeRoom; onCopy(text: string): void }) {
  const cursor = useSyncExternalStore(code.subscribeCursor, code.cursor);
  if (!cursor) return null;
  return (
    <>
      <span className="item">
        {cursor.line}:{cursor.column}
      </span>
      <span className="item">{cursor.language}</span>
      {cursor.server && <Server state={cursor.server} onCopy={onCopy} />}
    </>
  );
}

/** The language server of the file on the screen: its name while it runs; else why it does not, and how to mend that. */
function Server({ state, onCopy }: { state: ServerState; onCopy(text: string): void }) {
  switch (state.kind) {
    case "running":
      return (
        <span className="item" title={`${state.name}, the language server, runs for this checkout`}>
          {state.name}
        </span>
      );
    case "missing":
      return (
        <button className="item server-off" type="button" title={`Copies the command that installs it: ${state.install}`} onClick={() => onCopy(state.install)}>
          <CircleAlert />
          {state.name} is not installed
        </button>
      );
    case "ended":
      return (
        <span className="item server-off" title={`${state.why}\nThe next file of its language that opens starts it again.`}>
          <CircleAlert />
          {state.name} ended
        </span>
      );
  }
}
