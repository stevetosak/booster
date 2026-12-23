import { CircleCheck } from "lucide-react";
import { askedIn } from "./activity";
import type { FinishedSession, Session } from "./core";
import { endedText, isEnded } from "./ended";
import { keepFocus } from "./input";
import { keyOf } from "./keys";
import { tabTitle } from "./model";
import { StateMark } from "./StateMark";

/** What a session that waits asks, in the island's words: a sentence, and the command or the file that it is about. */
export function islandQuestion(s: Session, home: string): { text: string; code?: string } {
  if (isEnded(s)) return { text: `${endedText(s, false).title}.` };
  const { words, what, code } = askedIn(s, home);
  if (code) return { text: `May it ${words.replace(/^asks to /, "")}${words === "asks to run" ? " this" : ""}?`, code };
  if (what && words === "asks:") return { text: what };
  return { text: `It ${words}${what ? ` ${what}` : ""}.` };
}

interface AskProps {
  session: Session;
  /** Whose it is, when its name does not say so: its Agent's name, or its Project's. */
  of?: string;
  home: string;
  /** How many more questions wait behind this one. */
  more: number;
  onGo(): void;
  onLater(): void;
}

/** An agent's question in the island: who asks, the question, and the way to it. A click takes the keys from nothing. */
export function AskFace({ session, of, home, more, onGo, onLater }: AskProps) {
  const { text, code } = islandQuestion(session, home);
  return (
    <section className="face-ask" aria-label={`${tabTitle(session)} asks`} onMouseDown={keepFocus}>
      <h2>
        <StateMark state="waiting" bare />
        <span className="name">{tabTitle(session)}</span>
        {of && <span className="of">{of}</span>}
      </h2>
      <p className="asked">{text}</p>
      {code && <code title={code}>{code}</code>}
      <footer>
        <button className="act asks" type="button" onClick={onGo}>
          Go to it
        </button>
        <button className="act" type="button" title="It still waits: the bead beside the island counts it" onClick={onLater}>
          Later
        </button>
        <span className="fill" />
        {more > 0 && <span>{more === 1 ? "1 more asks" : `${more} more ask`}</span>}
        <kbd>{keyOf("nextWaiting")}</kbd>
      </footer>
    </section>
  );
}

/** A word that passes through the island: the work of a session is done, and what came of it. */
export function DoneFace({ session }: { session: FinishedSession }) {
  return (
    <p className="face-done" onMouseDown={keepFocus}>
      <CircleCheck />
      <strong>{tabTitle(session)}</strong>
      <span>is done: {session.finished.text}</span>
    </p>
  );
}
