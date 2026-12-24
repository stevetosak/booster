import { Plus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { CardWays } from "./CardWays";
import type { Session } from "./core";
import { keepFocus } from "./input";
import { sessionState, shortDir, tabTitle } from "./model";
import { KeyBox, moved, useSelectedInView } from "./popup";
import { ProjectMark } from "./ProjectMark";
import { StateMark, stateText } from "./StateMark";

/** What the session gets: the text as its next prompt, or as a draft in its input that the Operator sends there. */
type As = "prompt" | "draft";

const says: Record<As, { foot: string; enter: string }> = {
  prompt: { foot: "It goes to the session as its next prompt.", enter: "Enter sends it" },
  draft: { foot: "It goes into the input of the session, and nothing is sent.", enter: "Enter puts it there" },
};

interface Props {
  /** What is sent, in words: "the card". */
  what: string;
  /** It, as a card (Paper). */
  paper: ReactNode;
  as: As;
  /** The agent sessions that can take it. */
  sessions: Session[];
  home: string;
  onSend(session: string): void;
  /** Starts a new session for it; none for text that only an agent at work takes. */
  onNew?(): void;
  onDismiss(): void;
}

/** Sends cards or an answer to an agent session, or to a new one: the card, and a lit line to who takes it. */
export function SendDialog({ what, paper, as, sessions, home, onSend, onNew, onDismiss }: Props) {
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const count = sessions.length + (onNew ? 1 : 0);
  const choose = (i: number) => (i < sessions.length ? onSend(sessions[i].id) : onNew?.());
  const several = new Set(sessions.map((s) => s.project)).size > 1;
  useSelectedInView(list, at);
  const taker = (i: number) => ({ type: "button" as const, tabIndex: -1, className: "row", "aria-current": i === at, "data-takes": i === at, onMouseMove: () => i !== at && setAt(i), onClick: () => choose(i) });
  return (
    <KeyBox
      label={`Send ${what}`}
      className="send-face"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, at, count, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter") choose(at);
      }}
    >
      <CardWays paper={paper} at={at} head={<h2>Who takes it?</h2>}>
        <div className="results" ref={list} onMouseDown={keepFocus}>
          {sessions.map((s, i) => (
            <button key={s.id} {...taker(i)} title={shortDir(s.worktree ?? s.dir, home)}>
              <StateMark state={sessionState(s)} bare />
              {several && <ProjectMark project={s.project} />}
              <span className="name">{tabTitle(s)}</span>
              <span className="end">{stateText(sessionState(s))}</span>
            </button>
          ))}
          {onNew && (
            <button {...taker(sessions.length)}>
              <Plus />
              <span className="name">A new session</span>
            </button>
          )}
        </div>
      </CardWays>
      <footer className="foot">
        <span>{says[as].foot}</span>
        <kbd>{says[as].enter}</kbd>
      </footer>
    </KeyBox>
  );
}
