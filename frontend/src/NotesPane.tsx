import { Plus, Send } from "lucide-react";
import { useState } from "react";
import { dayTime, plural } from "./board";
import type { Note, Project, Session } from "./core";
import { openByProject, sentNotes, sentTo } from "./notes";

interface Props {
  /** None before the first feed. */
  notes: Note[] | null;
  /** The Projects, the current one first, then in the rail's order. */
  projects: Project[];
  sessions: Session[];
  now: Date;
  onNew(): void;
  onEdit(note: string): void;
  onSend(note: string): void;
  onStart(note: Note): void;
}

/**
 * The Operator's notes, apart from kalfa's items: the open ones per Project,
 * each with when it was written and what the window showed then, and its two
 * ways out. The sent ones fold under a count.
 */
export function NotesPane({ notes, projects, sessions, now, onNew, onEdit, onSend, onStart }: Props) {
  const [showSent, setShowSent] = useState(false);
  const groups = openByProject(notes ?? [], projects);
  const sent = sentNotes(notes ?? []);
  return (
    <aside className="notes-pane" aria-label="Notes">
      <header>
        <h2>Notes</h2>
        <span className="sub">yours, apart from kalfa</span>
        <button className="icon-btn" type="button" title="Write a note (Ctrl+Shift+N)" onClick={onNew}>
          <Plus />
          <span className="visually-hidden">Write a note</span>
        </button>
      </header>
      <div className="scroll">
        {groups.length === 0 && notes !== null && (
          <div className="empty">
            <strong>No open notes.</strong>
            <span>Ctrl+Shift+N writes one from anywhere, with what the window shows.</span>
          </div>
        )}
        {groups.map((g) => (
          <section key={g.project}>
            <h3>{g.project}</h3>
            {g.notes.map((n) => (
              <div className="bnote" key={n.id}>
                <p className="text" title="Edit the note" onClick={() => onEdit(n.id)}>
                  {n.text}
                </p>
                <span className="meta">
                  {dayTime(n.created, now)}
                  {n.context ? `, with ${n.context} on screen` : ""}
                </span>
                <span className="acts">
                  <button className="btn sm" type="button" onClick={() => onSend(n.id)}>
                    <Send />
                    Send to a session
                  </button>
                  <button className="btn sm" type="button" onClick={() => onStart(n)}>
                    <Plus />
                    New session
                  </button>
                </span>
              </div>
            ))}
          </section>
        ))}
        {sent.length > 0 && (
          <button className="more" type="button" aria-expanded={showSent} onClick={() => setShowSent(!showSent)}>
            {plural(sent.length, "sent note", "sent notes")}
          </button>
        )}
        {showSent && (
          <ul className="sent-list">
            {sent.map((n) => (
              <li key={n.id}>
                <p className="text" title={n.text}>
                  {n.text}
                </p>
                <span className="meta">
                  {n.project}, to “{sentTo(n, sessions)}” {dayTime(n.sent!.at, now)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
