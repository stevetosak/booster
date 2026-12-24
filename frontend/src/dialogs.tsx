import { FilePen, Inbox, Square, SquareTerminal, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { endAsks } from "./closing";
import type { Session, ShellCommand } from "./core";
import { islandQuestion } from "./IslandFaces";
import { keepFocus } from "./input";
import { isKey, keyOf } from "./keys";
import { fileFields } from "./match";
import { sessionState, shortDir, statusText, tabTitle } from "./model";
import { isWritten } from "./newNote";
import { KeyBox, moved, Overlay } from "./popup";
import { ProjectPicker } from "./ProjectPicker";
import { RedQuestion } from "./RedQuestion";
import { StateMark } from "./StateMark";

/** A small box over the window: Send. */
function Dialog(props: { label: string; onDismiss(): void; onKeyDown?(ev: KeyboardEvent): void; children: ReactNode }) {
  return <Overlay className="dialog" {...props} />;
}

interface CloseProps {
  session: Session;
  /** Whose it is, when its name does not say so. */
  of?: string;
  /** A shell's name, as its tab has it. */
  shell?: string;
  /** What runs in the shell; null when the core cannot tell. */
  commands?: ShellCommand[] | null;
  home: string;
  onClose(): void;
  onDismiss(): void;
}

/** Asks before an agent that works or waits ends, or a shell in which a command runs. */
export function CloseDialog({ session, of, shell, commands, home, onClose, onDismiss }: CloseProps) {
  const question = { label: "End the session", sign: Square, yes: "End it", onYes: onClose, onDismiss };
  if (session.kind === "shell")
    return (
      <RedQuestion {...question} plain={SquareTerminal} name={shell ?? tabTitle(session)} of={of ? `shell in ${of}` : "shell"} asks={commands ? "End it and what runs in it?" : "End this shell?"}>
        {commands ? <ShellCommands commands={commands} /> : <p>booster cannot tell whether a command runs in it.</p>}
      </RedQuestion>
    );
  const asked = session.status?.state === "waiting" && islandQuestion(session, home);
  const { waiting } = session;
  return (
    <RedQuestion {...question} project={session.project} name={tabTitle(session)} of={of} asks={endAsks(session)}>
      {(asked || waiting) && (
        <>
          {asked && (
            <p>
              {asked.text} {asked.code && <code>{asked.code}</code>}
            </p>
          )}
          {waiting && <p>{waiting.count === 1 ? "The prompt that waits in it is" : `The ${waiting.count} prompts that wait in it are`} not delivered then.</p>}
        </>
      )}
    </RedQuestion>
  );
}

/** How a command runs, after its name. */
const runs: Record<ShellCommand["state"], string> = {
  foreground: "still runs in it.",
  background: "still runs in its background.",
  stopped: "is stopped in it.",
};

/** How many commands the question names. */
const namedCommands = 5;

/** The commands that a shell's end would stop. */
function ShellCommands({ commands }: { commands: ShellCommand[] }) {
  const more = commands.length - namedCommands;
  return (
    <ul>
      {commands.slice(0, namedCommands).map((c, i) => (
        <li key={i}>
          {c.line ? <code>{c.line}</code> : "A command"} {runs[c.state]}
        </li>
      ))}
      {more > 0 && <li>And {more} more.</li>}
    </ul>
  );
}

/** Closing a file whose edits cannot be saved now loses them. */
export function CloseFileDialog({ path, why, onClose, onDismiss }: { path: string; why: string; onClose(): void; onDismiss(): void }) {
  const { label, description } = fileFields(path);
  return (
    <RedQuestion label="Close the file" plain={FilePen} sign={X} name={label} of={description} asks="Close it and lose its edits?" yes="Lose them" onYes={onClose} onDismiss={onDismiss}>
      <p>booster cannot save them: {why}</p>
    </RedQuestion>
  );
}

/** What the note box holds. */
export interface NoteDraft {
  project: string;
  title: string;
  text: string;
}

interface NoteProps {
  initial: NoteDraft;
  projects: string[];
  /** Each change, so that the draft outlives the box. */
  onChange(draft: NoteDraft): void;
  onSave(draft: NoteDraft): void;
  onDismiss(): void;
}

/**
 * Writes a note in the island, on the card that it becomes in Inbox. The words
 * have the keys; a title is a line above them that may stay empty. The key
 * "submit" saves; Esc closes, and the draft stays.
 */
export function NoteDialog({ initial, projects, onChange, onSave, onDismiss }: NoteProps) {
  const [draft, setDraft] = useState(initial);
  const words = useRef<HTMLTextAreaElement>(null);
  const change = (d: NoteDraft) => {
    setDraft(d);
    onChange(d);
  };
  const ready = isWritten(draft) && draft.project !== "";
  const save = () => ready && onSave(draft);
  return (
    <KeyBox
      label="New note"
      className="note-face"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (isKey(ev, "submit")) save();
        else if (ev.key === "Enter" && ev.target instanceof HTMLInputElement) words.current?.focus(); // from the title on to the words
      }}
    >
      <div className="note-card">
        <input value={draft.title} maxLength={200} spellCheck autoComplete="off" aria-label="Title" placeholder="Title, if you have one" onChange={(ev) => change({ ...draft, title: ev.target.value })} />
        <textarea ref={words} data-first value={draft.text} rows={4} spellCheck aria-label="The note" placeholder="What should not get lost?" onChange={(ev) => change({ ...draft, text: ev.target.value })} />
        <ProjectPicker project={draft.project} projects={projects} title="The Project the note is for" onChoose={(project) => change({ ...draft, project })} />
      </div>
      <footer>
        {projects.length === 0 ? (
          <span className="hint">A note needs a Project; booster has none yet.</span>
        ) : (
          <span className="hint">
            <Inbox />
            It goes to Inbox. Esc keeps the draft.
          </span>
        )}
        <button tabIndex={-1} className="act first" type="button" disabled={!ready} onMouseDown={keepFocus} onClick={save}>
          Keep the note
          <kbd>{keyOf("submit")}</kbd>
        </button>
      </footer>
    </KeyBox>
  );
}

interface SendProps {
  /** What is sent, as the dialog's label says it: "the card". */
  what: string;
  /** To whom, as the heading says it: "an agent of booster". */
  to: string;
  text: string;
  /** The agent sessions that can take it. */
  sessions: Session[];
  home: string;
  /** What Enter does with it: "send". */
  verb: string;
  onSend(session: string): void;
  /** Starts a new session for it; none for text that only an agent at work takes. */
  onNew?(): void;
  onDismiss(): void;
}

/** Sends cards or an answer to an agent session, or to a new one. */
export function SendDialog({ what, to, text, sessions, home, verb, onSend, onNew, onDismiss }: SendProps) {
  const [at, setAt] = useState(0);
  const count = sessions.length + (onNew ? 1 : 0);
  const choose = (i: number) => (i < sessions.length ? onSend(sessions[i].id) : onNew?.());
  return (
    <Dialog
      label={`Send ${what}`}
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, at, count, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter") choose(at);
      }}
    >
      <h3>
        Send {what} to {to}
      </h3>
      <p className="note-quote">{text}</p>
      <ul className="choices">
        {sessions.map((s, i) => (
          <li key={s.id} className={i === at ? "selected" : ""} onMouseEnter={() => setAt(i)} onClick={() => choose(i)}>
            <StateMark state={sessionState(s)} />
            <span className="name">{tabTitle(s)}</span>
            <span className="muted">{statusText(s)}</span>
            <span className="path">
              <bdi>{shortDir(s.worktree ?? s.dir, home)}</bdi>
            </span>
          </li>
        ))}
        {onNew && (
          <li className={at === sessions.length ? "selected" : ""} onMouseEnter={() => setAt(sessions.length)} onClick={() => choose(sessions.length)}>
            <span className="name">New session…</span>
          </li>
        )}
      </ul>
      <p className="hint">↑ ↓: the session. Enter: {verb}. Esc: cancel.</p>
    </Dialog>
  );
}
