import { FilePen, Inbox, Square, SquareTerminal, X } from "lucide-react";
import { useRef, useState } from "react";
import { endAsks } from "./closing";
import type { Session, ShellCommand } from "./core";
import { islandQuestion } from "./IslandFaces";
import { keepFocus } from "./input";
import { isKey, keyOf } from "./keys";
import { fileFields } from "./match";
import { tabTitle } from "./model";
import { isWritten } from "./newNote";
import { KeyBox } from "./popup";
import { ProjectPicker } from "./ProjectPicker";
import { RedQuestion } from "./RedQuestion";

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
