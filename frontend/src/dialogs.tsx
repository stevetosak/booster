import { useState, type KeyboardEvent, type ReactNode } from "react";
import type { Note, Session, ShellCommand } from "./core";
import { kindNames, sessionState, shortDir, statusText, tabTitle } from "./model";
import { moved, Overlay } from "./popup";
import { StateMark } from "./StateMark";

/** A small box over the window: End, a note and Send. */
function Dialog(props: { label: string; onDismiss(): void; onKeyDown?(ev: KeyboardEvent): void; children: ReactNode }) {
  return <Overlay className="dialog" {...props} />;
}

interface CloseProps {
  session: Session;
  /** A shell's name, as its tab has it. */
  shell?: string;
  /** What runs in the shell; null when the core cannot tell. */
  commands?: ShellCommand[] | null;
  onClose(): void;
  onDismiss(): void;
}

/** Asks before an agent that works or waits ends, or a shell in which a command runs. */
export function CloseDialog({ session, shell, commands, onClose, onDismiss }: CloseProps) {
  return (
    <Dialog
      label="End the session"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") onClose();
      }}
    >
      {session.kind === "shell" ? (
        <>
          <h3>End the shell “{shell ?? tabTitle(session)}”?</h3>
          {commands ? <ShellCommands commands={commands} /> : <p>booster cannot tell whether a command runs in it.</p>}
        </>
      ) : (
        <>
          <h3>End “{tabTitle(session)}”?</h3>
          <p>
            {kindNames[session.kind]} is {statusText(session.status)}.
          </p>
          {session.waiting && <p>{session.waiting.count === 1 ? "The prompt that waits in it is" : `The ${session.waiting.count} prompts that wait in it are`} not delivered then.</p>}
        </>
      )}
      <div className="dialog-actions">
        <button tabIndex={-1} className="btn" onClick={onDismiss}>
          Keep it (Esc)
        </button>
        <button tabIndex={-1} className="btn danger" onClick={onClose}>
          End it (Enter)
        </button>
      </div>
    </Dialog>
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
    <ul className="ending-commands">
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
  return (
    <Dialog
      label="Close the file"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") onClose();
      }}
    >
      <h3>Close {path.slice(path.lastIndexOf("/") + 1)} and lose its edits?</h3>
      <p>booster cannot save them: {why}</p>
      <div className="dialog-actions">
        <button tabIndex={-1} className="btn" onClick={onDismiss}>
          Keep it (Esc)
        </button>
        <button tabIndex={-1} className="btn danger" onClick={onClose}>
          Lose the edits (Enter)
        </button>
      </div>
    </Dialog>
  );
}

/** What a note dialog edits. */
export interface NoteDraft {
  project: string;
  text: string;
}

interface NoteProps {
  /** The open note to edit; none for a new one. */
  note?: Note;
  initial: NoteDraft;
  projects: string[];
  /** Each change, so that a new note's draft outlives the box. */
  onChange?(draft: NoteDraft): void;
  onSave(draft: NoteDraft): void;
  onDismiss(): void;
}

/** Writes a note, or changes an open one. Ctrl+Enter saves; Esc closes. */
export function NoteDialog({ note, initial, projects, onChange, onSave, onDismiss }: NoteProps) {
  const [draft, setDraft] = useState(initial);
  const change = (d: NoteDraft) => {
    setDraft(d);
    onChange?.(d);
  };
  const ready = draft.text.trim() !== "" && draft.project !== "";
  const save = () => ready && onSave(draft);
  return (
    <Dialog
      label={note ? "Edit the note" : "New note"}
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Enter" && ev.ctrlKey) save();
      }}
    >
      <h3>{note ? "Edit the note" : "New note"}</h3>
      <textarea
        className="note-input"
        value={draft.text}
        rows={8}
        spellCheck
        placeholder="Write the idea as it comes."
        onChange={(ev) => change({ ...draft, text: ev.target.value })}
      />
      <div className="note-line">
        <select value={draft.project} onChange={(ev) => change({ ...draft, project: ev.target.value })} title="The Project the note is for">
          {draft.project === "" && <option value="">No Project</option>}
          {projects.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <span className="hint">Ctrl+Enter: save. Esc: {note ? "cancel" : "close, the draft stays"}.</span>
      </div>
      {projects.length === 0 && <p className="hint">A note needs a Project; booster has none yet.</p>}
      <div className="dialog-actions">
        <button tabIndex={-1} className="btn primary" disabled={!ready} onClick={save}>
          Save
        </button>
      </div>
    </Dialog>
  );
}

interface SendProps {
  /** What is sent, as the dialog's label says it: "the note". */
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

/** Sends a note or an answer to an agent session, or to a new one. */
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
            <span className="muted">{statusText(s.status)}</span>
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
