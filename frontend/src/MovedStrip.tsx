import { Laptop } from "lucide-react";
import { clockOf } from "./activity";
import type { OverviewTask, Session } from "./core";
import { isEnded } from "./ended";
import { keepFocus } from "./input";

interface Props {
  session: Session;
  /** Where its work went. */
  moved: NonNullable<OverviewTask["moved"]>;
  /** The work is done there. */
  closed: boolean;
  now: Date;
  /** Opens the work in the list of the other machine; none where it is not in it. */
  onContinue?(): void;
  onClose(): void;
}

/** Under the terminal of a session whose work is on another machine now: which one has it, and that this session does not work on it any more. */
export function MovedStrip({ session, moved: { to, since }, closed, now, onContinue, onClose }: Props) {
  return (
    <section className="ended-strip moved-strip" role="status" aria-label="The work of this session is on another machine" onMouseDown={keepFocus}>
      <Laptop />
      <div className="says">
        <strong>{closed ? `This work was finished on ${to}` : `${to} has this work${since ? ` since ${clockOf(since, now)}` : ""}`}</strong>
        <span>{isEnded(session) ? "The program of this session ended here." : "What you type here is no part of it."}</span>
      </div>
      <button className="btn" type="button" onClick={onClose}>
        Close it
      </button>
      {onContinue && (
        <button className="btn primary" type="button" onClick={onContinue}>
          Continue here
        </button>
      )}
    </section>
  );
}
