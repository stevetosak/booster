import { Bot, Check, type LucideIcon } from "lucide-react";
import { useContext, type ReactNode } from "react";
import { askedIn } from "./activity";
import type { FinishedSession, Session } from "./core";
import { endedText, isEnded } from "./ended";
import { keepFocus } from "./input";
import { keyOf } from "./keys";
import { tabTitle } from "./model";
import { ProjectMark, ProjectMarks } from "./ProjectMark";

/** What a session that waits asks, in the island's words: a sentence, and the command or the file that it is about. With `own` it is the session's own question. */
export function islandQuestion(s: Session, home: string): { text: string; code?: string; own?: true } {
  if (isEnded(s)) return { text: `${endedText(s, false).title}.` };
  const { words, what, code } = askedIn(s, home);
  if (code) return { text: `May it ${words.replace(/^asks to /, "")}${words === "asks to run" ? " this" : ""}?`, code };
  if (what && words === "asks:") return { text: what, own: true };
  return { text: `It ${words}${what ? ` ${what}` : ""}.` };
}

export interface CallerOf {
  project?: string;
  /** The sign for what has no Project's mark; an agent's when none is given. */
  plain?: LucideIcon;
}

/** Who or what it is about, as a phone shows who calls: the mark of a Project, large, or a sign. */
export function Caller({ project, plain: Plain = Bot, children }: CallerOf & { children?: ReactNode }) {
  const marked = useContext(ProjectMarks).has(project ?? "");
  return (
    <span className="caller">
      {marked ? <ProjectMark project={project} named /> : <Plain />}
      {children}
    </span>
  );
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

/** An agent's question in the island, as a call: who asks, the question, and the way to it. A click takes the keys from nothing. */
export function AskFace({ session, of, home, more, onGo, onLater }: AskProps) {
  const { text, code } = islandQuestion(session, home);
  return (
    <section className="call" aria-label={`${tabTitle(session)} asks`} onMouseDown={keepFocus}>
      <Caller project={session.project} />
      <div className="says">
        <h2>
          <span className="name">{tabTitle(session)}</span>
          {of && <span className="of">{of}</span>}
          {more > 0 && <span className="more">{more === 1 ? "1 more asks" : `${more} more ask`}</span>}
          <kbd title="This key goes to it">{keyOf("nextWaiting")}</kbd>
        </h2>
        <p className="asked">{text}</p>
      </div>
      <div className="take">
        <button className="act" type="button" title="It still waits: the bead beside the island counts it" onClick={onLater}>
          Later
        </button>
        <button className="act first" type="button" onClick={onGo}>
          Go to it
        </button>
      </div>
      {code && <code title={code}>{code}</code>}
    </section>
  );
}

/** A word that passes through the island: whose work is done, with a tick at its mark, and what came of it. */
export function DoneFace({ session }: { session: FinishedSession }) {
  return (
    <div className="told" onMouseDown={keepFocus}>
      <Caller project={session.project}>
        <span className="sign">
          <Check />
        </span>
      </Caller>
      <p>
        <strong>
          <span className="name">{tabTitle(session)}</span> is done
        </strong>
        <span className="came">{session.finished.text}</span>
      </p>
    </div>
  );
}
