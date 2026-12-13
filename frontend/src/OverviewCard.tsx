import { Plus, X } from "lucide-react";
import type { KeyboardEvent } from "react";
import { wayText, type TaskCard } from "./overview";
import type { Session } from "./core";
import { takeKey } from "./input";
import { sessionState } from "./model";
import { Anchored, type Point } from "./popup";
import { StateMark } from "./StateMark";

interface Props {
  card: TaskCard;
  at: Point;
  onDismiss(): void;
  onSession(id: string): void;
  /** Starts a session in the Task's checkout. */
  onStart(dir: string): void;
}

/** A Task's card on the Overview: what its Sections did, its next step and its goal, and for an open Task the way to its session. */
export function OverviewCard({ card, at, onDismiss, onSession, onStart }: Props) {
  const { task, name, about, ways } = card;
  const way = (s: Session) => (
    <button key={s.id} className="btn sm" type="button" title="Go to the session" onClick={() => onSession(s.id)}>
      <StateMark state={sessionState(s)} bare />
      <span className="text">{wayText(s)}</span>
    </button>
  );
  return (
    <Anchored label={name} at={at} className="overview-card" selectable onDismiss={onDismiss} onKeyDown={cardKeys}>
      <header>
        <h3>{name}</h3>
        <button className="icon-btn" type="button" title="Close (Esc)" onClick={onDismiss}>
          <X />
          <span className="visually-hidden">Close</span>
        </button>
      </header>
      <p className="about">{about}</p>
      {ways && (
        <div className="ways">
          {ways.sessions.map(way)}
          {ways.sessions.length === 0 && (
            <button className="btn sm" type="button" title={`A new session in ${ways.dir}`} onClick={() => onStart(ways.dir)}>
              <Plus />
              New session
            </button>
          )}
          {ways.nearby.length > 0 && <span className="about">In its checkout:</span>}
          {ways.nearby.map(way)}
        </div>
      )}
      {!!task.sectionTitles?.length && (
        <>
          <h4>What was done</h4>
          <ol>
            {task.sectionTitles.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ol>
        </>
      )}
      {task.status === "open" && task.next && (
        <>
          <h4>Next</h4>
          <p>{task.next}</p>
        </>
      )}
      <h4>Goal</h4>
      <p className="goal">{task.goal}</p>
    </Anchored>
  );
}

/** Tab goes round in the card, from the way to a session with Close as the last, and Enter presses its button here, so that a session that opens does not get the rest of the key. */
function cardKeys(ev: KeyboardEvent) {
  const buttons = [...ev.currentTarget.querySelectorAll("button")];
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (ev.key === "Enter") buttons[at]?.click();
  if (ev.key !== "Tab") return;
  takeKey(ev);
  const from = Math.max(at, 0); // Close is the first button of the card
  buttons[(from + (ev.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
}
