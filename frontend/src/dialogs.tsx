import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Kind, Note, Session } from "./core";
import { keepFocus, takeKey } from "./input";
import { fullDir, kindNames, matchGroups, placesOf, sessionState, shortDir, statusText, tabTitle, type Group } from "./model";
import { StateMark } from "./StateMark";

/** A box over the window. Esc or a click beside it dismisses it. */
function Dialog({ label, onDismiss, onKeyDown, children }: { label: string; onDismiss(): void; onKeyDown?(ev: KeyboardEvent): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The first field gets the keys, else the box itself.
    (box.current?.querySelector<HTMLElement>("[autofocus], input, textarea") ?? box.current)?.focus();
  }, []);
  return (
    <div
      className="overlay"
      onMouseDown={(ev) => {
        keepFocus(ev);
        onDismiss();
      }}
    >
      <div
        ref={box}
        className="dialog"
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        onMouseDown={(ev) => ev.stopPropagation()}
        onKeyDown={(ev) => {
          // Enter is a new line in a text box; the box's own keys save it.
          const newLine = ev.target instanceof HTMLTextAreaElement && !ev.ctrlKey;
          if (ev.key === "Escape" || (ev.key === "Enter" && !newLine)) takeKey(ev);
          if (ev.key === "Escape") onDismiss();
          else onKeyDown?.(ev);
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** Moves a place in a list of n with the arrow keys; null for another key. */
function moved(ev: KeyboardEvent, at: number, n: number, back: string, forth: string): number | null {
  if (n === 0 || (ev.key !== back && ev.key !== forth)) return null;
  ev.preventDefault();
  return (at + (ev.key === forth ? 1 : -1) + n) % n;
}

/** Opens a Project by its name. */
export function SwitchDialog({ groups, onSelect, onDismiss }: { groups: Group[]; onSelect(key: string): void; onDismiss(): void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const found = matchGroups(groups, query);
  return (
    <Dialog
      label="Open a Project"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, at, found.length, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter" && found[at]) onSelect(found[at].key);
      }}
    >
      <input
        placeholder="Open a Project by name"
        value={query}
        spellCheck={false}
        onChange={(ev) => {
          setQuery(ev.target.value);
          setAt(0);
        }}
      />
      <ul className="choices">
        {found.map((g, i) => (
          <li key={g.key} className={i === at ? "selected" : ""} onMouseEnter={() => setAt(i)} onClick={() => onSelect(g.key)}>
            <StateMark state={g.state} />
            <span className="name">{g.name}</span>
            {g.sessions.length > 0 && <span className="count">{g.sessions.length}</span>}
          </li>
        ))}
        {found.length === 0 && <li className="none">No Project has this name.</li>}
      </ul>
    </Dialog>
  );
}

const allKinds: Kind[] = ["claude", "pi", "shell"];

interface NewProps {
  group: Group | null;
  /** The folder to offer first. */
  preferred?: string;
  home: string;
  /** The session is for a note: only an agent can take it. */
  forNote?: boolean;
  onStart(kind: Kind, dir: string): void;
  onDismiss(): void;
}

/** Starts a session: what it runs, and in which checkout or folder. */
export function NewDialog({ group, preferred, home, forNote, onStart, onDismiss }: NewProps) {
  const kinds = forNote ? allKinds.filter((k) => k !== "shell") : allKinds;
  const [kind, setKind] = useState(0);
  const [at, setAt] = useState(0);
  const [dir, setDir] = useState(shortDir(preferred ?? home, home));
  const places = group?.project ? placesOf(group.project, preferred) : null;
  const start = () => onStart(kinds[kind], places ? places[Math.min(at, places.length - 1)].dir : fullDir(dir, home));
  return (
    <Dialog
      label="New session"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const typing = ev.target instanceof HTMLInputElement;
        const place = moved(ev, at, places?.length ?? 0, "ArrowUp", "ArrowDown");
        const side = typing ? null : moved(ev, kind, kinds.length, "ArrowLeft", "ArrowRight");
        if (place !== null) setAt(place);
        else if (side !== null) setKind(side);
        else if (ev.key === "Tab") {
          ev.preventDefault();
          setKind((kind + (ev.shiftKey ? kinds.length - 1 : 1)) % kinds.length);
        } else if (ev.key === "Enter") start();
      }}
    >
      <h3>
        New session in {group?.name ?? "Folders"}
        {forNote ? ", with the note as its first prompt" : ""}
      </h3>
      <div className="kinds">
        {kinds.map((k, i) => (
          <button key={k} tabIndex={-1} className={i === kind ? "selected" : ""} onClick={() => setKind(i)}>
            {kindNames[k]}
          </button>
        ))}
      </div>
      {places ? (
        <ul className="choices">
          {places.map((p, i) => (
            <li key={p.dir} className={i === at ? "selected" : ""} onClick={() => setAt(i)} onDoubleClick={start}>
              <span className="name">{p.label}</span>
              <span className="path">
                <bdi>{shortDir(p.dir, home)}</bdi>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <input value={dir} spellCheck={false} placeholder="Folder" onChange={(ev) => setDir(ev.target.value)} />
      )}
      <p className="hint">Tab: what runs. {places ? "↑ ↓: the checkout. " : ""}Enter: start. Esc: cancel.</p>
      <div className="buttons">
        <button tabIndex={-1} className="btn primary" onClick={start}>
          Start
        </button>
      </div>
    </Dialog>
  );
}

/** Names a session. */
export function RenameDialog({ session, onRename, onDismiss }: { session: Session; onRename(name: string): void; onDismiss(): void }) {
  const [name, setName] = useState(session.name ?? "");
  return (
    <Dialog
      label="Rename the session"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") onRename(name);
      }}
    >
      <h3>Name of this session</h3>
      <input value={name} maxLength={80} placeholder={session.title || kindNames[session.kind]} onChange={(ev) => setName(ev.target.value)} />
      <p className="hint">Enter: save. An empty name shows the program's own title.</p>
    </Dialog>
  );
}

/** Asks before an agent that works or waits ends. */
export function CloseDialog({ session, onClose, onDismiss }: { session: Session; onClose(): void; onDismiss(): void }) {
  return (
    <Dialog
      label="End the session"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") onClose();
      }}
    >
      <h3>End “{tabTitle(session)}”?</h3>
      <p>
        {kindNames[session.kind]} is {statusText(session.status)}.
      </p>
      <div className="buttons">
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
      <div className="buttons">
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
  onDelete?(): void;
  onDismiss(): void;
}

/** Writes a note, or changes an open one. Ctrl+Enter saves; Esc closes. */
export function NoteDialog({ note, initial, projects, onChange, onSave, onDelete, onDismiss }: NoteProps) {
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
      <div className="buttons">
        {onDelete && (
          <button tabIndex={-1} className="btn danger" onClick={onDelete}>
            Delete
          </button>
        )}
        <button tabIndex={-1} className="btn primary" disabled={!ready} onClick={save}>
          Save
        </button>
      </div>
    </Dialog>
  );
}

interface SendProps {
  note: Note;
  /** The agent sessions of the note's Project. */
  sessions: Session[];
  home: string;
  onSend(session: string): void;
  onNew(): void;
  onDismiss(): void;
}

/** Sends a note to an agent session of its Project, or to a new one. */
export function SendDialog({ note, sessions, home, onSend, onNew, onDismiss }: SendProps) {
  const [at, setAt] = useState(0);
  const choose = (i: number) => (i < sessions.length ? onSend(sessions[i].id) : onNew());
  return (
    <Dialog
      label="Send the note"
      onDismiss={onDismiss}
      onKeyDown={(ev) => {
        const next = moved(ev, at, sessions.length + 1, "ArrowUp", "ArrowDown");
        if (next !== null) setAt(next);
        else if (ev.key === "Enter") choose(at);
      }}
    >
      <h3>Send the note to an agent of {note.project}</h3>
      <p className="note-quote">{note.text}</p>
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
        <li className={at === sessions.length ? "selected" : ""} onMouseEnter={() => setAt(sessions.length)} onClick={() => choose(sessions.length)}>
          <span className="name">New session…</span>
        </li>
      </ul>
      <p className="hint">↑ ↓: the session. Enter: send. Esc: cancel.</p>
    </Dialog>
  );
}
