import { BellOff, CircleAlert, GitBranch, RotateCw, Unplug } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { CodeRoom } from "./codeRoom";
import type { Limits, NoticeFault } from "./core";
import type { ServerState } from "./editor/servers";
import { keepFocus } from "./input";
import { keyOf } from "./keys";
import { limitTexts, untilReset } from "./limits";
import { Meter } from "./Meter";
import { workingText } from "./model";
import { StateMark } from "./StateMark";

interface Props {
  /** What a place of every Project counts ("" before the first feed), or the branch and the path of what shows: a group's folder, or the settings file. */
  place: { counts: string } | { branch: string; dir: string };
  /** The Claude account's usage limits, once an agent reported them. */
  limits?: Limits;
  /** What keeps the desktop notifications away. */
  notices?: NoticeFault;
  /** Opens the system's settings that let them through. */
  onNoticeSettings(url: string): void;
  /** How many agents work, and how many of those only in the background. */
  working: { working: number; background: number };
  waiting: number;
  /** How many sessions wait for the restart that was asked for. */
  restarts: number;
  onRestarts(): void;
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

/** The status bar: the bottom panel's buttons and the place on the left; the account's limits, what keeps the notifications away, the working and waiting agents and a lost core on the right. */
export function StatusBar({ place, limits, notices, onNoticeSettings, working, waiting, restarts, onRestarts, lost, code, onCopy, onBoard, onNextWaiting, panel }: Props) {
  return (
    <footer className="statusbar" onMouseDown={keepFocus}>
      {panel}
      {"counts" in place ? (
        place.counts && <span className="item">{place.counts}</span>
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
      <AccountLimits limits={limits} />
      {notices && (
        <button className="item" type="button" title={`${notices.why}\nA click opens the settings.`} onClick={() => onNoticeSettings(notices.settings)}>
          <BellOff />
          No notifications
        </button>
      )}
      {restarts > 0 && (
        <button className="item" type="button" title="The sessions that still wait for their restart, and why" onClick={onRestarts}>
          <RotateCw />
          {restarts} to restart
        </button>
      )}
      {working.working > 0 && (
        <button className="item" type="button" title={`The Board (${keyOf("board")})`} onClick={onBoard}>
          <StateMark state={working.working > working.background ? "working" : "background"} />
          {workingText(working)}
        </button>
      )}
      {waiting > 0 && (
        <button className="item waiting" type="button" title={`The next agent that waits (${keyOf("nextWaiting")})`} onClick={onNextWaiting}>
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

/** How much of the account's 5-hour and 7-day limits is used. A limit leaves the bar at its reset, with no news from the core. */
function AccountLimits({ limits }: { limits?: Limits }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const ms = untilReset(limits, new Date());
    if (ms === null) return;
    const t = setTimeout(() => redraw((n) => n + 1), Math.min(ms + 1000, maxTimeout));
    return () => clearTimeout(t);
  });
  return limitTexts(limits, new Date()).map((l) => (
    <span key={l.name} className="item limit" title={`The Claude account's limit of ${l.tip}`}>
      {l.name} <Meter percent={l.percent} /> {l.percent}%
    </span>
  ));
}

/** The longest wait a timer takes; a longer one would fire at once. */
const maxTimeout = 2 ** 31 - 1;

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
