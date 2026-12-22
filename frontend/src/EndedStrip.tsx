import type { Session } from "./core";
import { endedText } from "./ended";
import { keepFocus } from "./input";
import { StateMark } from "./StateMark";

interface Props {
  session: Session;
  taskOpen: boolean;
  onBack(): void;
  onClose(): void;
}

export function EndedStrip({ session, taskOpen, onBack, onClose }: Props) {
  const { title, about, returns } = endedText(session, taskOpen);
  return (
    <section className="ended-strip" role="status" aria-label="The program of this session ended" onMouseDown={keepFocus}>
      <StateMark state="waiting" bare />
      <div className="says">
        <strong>{title}</strong>
        <span title={about}>{about}</span>
      </div>
      <button className="btn" type="button" onClick={onClose}>
        Close it
      </button>
      <button className="btn primary" type="button" disabled={returns} onClick={onBack}>
        Bring it back (Enter)
      </button>
    </section>
  );
}
