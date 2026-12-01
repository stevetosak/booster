import type { Note, Project, Session } from "./core";
import { clock, openByProject, sentNotes, sentTo } from "./notes";

interface Props {
  notes: Note[];
  projects: Project[];
  sessions: Session[];
  onNew(): void;
  onEdit(note: string): void;
  onSend(note: string): void;
}

/**
 * The Operator's notes: the open ones per Project, each to edit or to send to
 * an agent, and the sent ones folded.
 */
export function NotesView({ notes, projects, sessions, onNew, onEdit, onSend }: Props) {
  const groups = openByProject(notes, projects);
  const sent = sentNotes(notes);
  return (
    <div className="board notes">
      <header>
        <h1>Notes</h1>
        <button onClick={onNew} title="Ctrl+Shift+N, from anywhere in the window">
          New note
        </button>
      </header>
      {groups.length === 0 && <p className="muted">No open notes. Ctrl+Shift+N writes one, from anywhere in the window.</p>}
      {groups.map((g) => (
        <section key={g.project}>
          <h2>{g.project}</h2>
          {g.notes.map((n) => (
            <div key={n.id} className="task note">
              <p className="note-body" onClick={() => onEdit(n.id)} title="Edit">
                {n.text}
              </p>
              <div className="line">
                <span className="muted">
                  {clock(n.created)}
                  {n.context ? `, in ${n.context}` : ""}
                </span>
                <span className="note-actions">
                  <button onClick={() => onEdit(n.id)}>Edit</button>
                  <button className="primary" onClick={() => onSend(n.id)}>
                    Send…
                  </button>
                </span>
              </div>
            </div>
          ))}
        </section>
      ))}
      {sent.length > 0 && (
        <section>
          <details>
            <summary>
              Sent <span className="count">{sent.length}</span>
            </summary>
            <ul>
              {sent.map((n) => (
                <li key={n.id}>
                  <span className="note-first">{n.text}</span>
                  <span className="muted">
                    {n.project}, to “{sentTo(n, sessions)}” at {clock(n.sent!.at)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
    </div>
  );
}
