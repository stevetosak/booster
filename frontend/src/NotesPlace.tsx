import { CircleCheck, Pencil, Send, SquarePlus, Trash2, Undo2 } from "lucide-react";
import { useLayoutEffect, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { dayAndTime } from "./overview";
import type { Note, Session } from "./core";
import { firstLine } from "./everywhere";
import { takeKey } from "./input";
import { keyOf } from "./keys";
import { closedAt, closedText, isOpenNote, sentTo } from "./notes";
import { rowKey, type NotesChange, type NotesList, type NotesState } from "./notesList";
import { ProjectMark } from "./ProjectMark";

/** The ways out of the notes, which Search Everywhere's actions have too. */
export interface NoteWays {
  /** Sends the chosen notes to a running session. */
  onSend(): void;
  /** Starts a session with the chosen notes as its first prompt. */
  onStart(): void;
  onEdit(note: string): void;
  /** Takes a note out of the open ones; onReopen brings it back. */
  onDone(note: string): void;
  onReopen(note: string): void;
  /** Deletes a done note for good. */
  onDelete(note: string): void;
}

interface Props extends NoteWays {
  /** None before the first feed. */
  list: NotesList | null;
  state: NotesState;
  sessions: Session[];
  now: Date;
  /** The place, which takes the keys through focusNotes. */
  root: RefObject<HTMLElement>;
  onChange(c: NotesChange): void;
}

/** Gives the keys to the row of the note on the right; an empty list has the place itself take them. */
export function focusNotes(root: HTMLElement | null): void {
  (root?.querySelector<HTMLElement>('[data-note][tabindex="0"]') ?? root)?.focus();
}

/** The keys of the place: Esc ends a choice of several; the arrows go to another row and Space picks the note of a row. */
export function notesKey(ev: KeyboardEvent<HTMLElement>, list: NotesList, root: HTMLElement | null, onChange: Props["onChange"]): void {
  if (ev.key === "Escape" && list.picked.length > 0) {
    takeKey(ev);
    focusNotes(root);
    return onChange({ do: "clear" });
  }
  // After a click beside the rows the place itself has the keys.
  const at = ev.target === root ? list.shown?.id : (ev.target as HTMLElement).dataset.note;
  const key = at === undefined ? null : rowKey(ev, list.rows.map((n) => n.id), at);
  if (!key) return;
  takeKey(ev);
  if ("pick" in key) return onChange({ do: "pick", note: key.pick });
  [...(root?.querySelectorAll<HTMLElement>("[data-note]") ?? [])].find((row) => row.dataset.note === key.go)?.focus();
  if (key.show && key.go !== at) onChange({ do: "show", note: key.go });
}

/**
 * The Notes place, the Operator's notes apart from kalfa's items: the list on
 * the left, the current Project first, and the selected note whole on the
 * right with its ways out, or what several picked notes can do together.
 */
export function NotesPlace(p: Props) {
  const { list, state, root, onChange } = p;
  const onRight = [list?.shown?.id, list?.shown?.done, list?.undo?.id].join();
  // Another note is on the right: its row takes the keys from the row that had them, or when what had them went away.
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (at === document.body || (at instanceof HTMLElement && at.dataset.note !== undefined)) focusNotes(root.current);
  }, [root, onRight]);

  return (
    <section className="notes-place" aria-label="Notes" ref={root} tabIndex={-1} onKeyDown={(ev) => list && notesKey(ev, list, root.current, onChange)}>
      {list && (
        <div className="np-cols">
          <NoteList list={list} state={state} now={p.now} sessions={p.sessions} onChange={onChange} />
          <NoteReader
            {...p}
            list={list}
            onDone={(note) => {
              focusNotes(root.current); // a second press must not close the next note
              p.onDone(note);
            }}
          />
        </div>
      )}
    </section>
  );
}

/** The chips, the open notes per Project, and the sent and done ones folded under their count. */
export function NoteList({ list, state, sessions, now, onChange }: { list: NotesList; state: NotesState; sessions: Session[]; now: Date; onChange(c: NotesChange): void }) {
  const row = (n: Note, about: ReactNode) => (
    <NoteRow key={n.id} note={n} about={about} shown={list.picked.length === 0 && n.id === list.shown?.id} picked={list.picked.includes(n)} first={n.id === list.shown?.id} onChange={onChange} />
  );
  const chip = (project: string | null, label: string, count: number) => (
    <button key={label} type="button" aria-pressed={state.only === project} onClick={() => onChange({ do: "narrow", project })}>
      <ProjectMark project={project ?? undefined} named />
      {label} <span className="count">{count}</span>
    </button>
  );
  return (
    <div className="np-list">
      {list.chips.length > 0 && (
        <div className="np-chips" role="group" aria-label="Show the notes of">
          {chip(null, "All", list.chips.reduce((n, c) => n + c.count, 0))}
          {list.chips.map((c) => chip(c.project, c.project, c.count))}
        </div>
      )}
      <div className="np-rows">
        {list.groups.map((g) => (
          <section key={g.project} aria-label={g.project}>
            <h3>
              <ProjectMark project={g.project} named />
              {g.project}
            </h3>
            {g.notes.map((n) => row(n, dayAndTime(n.created, now)))}
          </section>
        ))}
        {list.closed.length > 0 && (
          <button className="more" type="button" aria-expanded={state.unfolded} onClick={() => onChange({ do: "unfold" })}>
            {state.unfolded ? "Fold the sent and done notes" : closedText(list.closed)}
          </button>
        )}
        {state.unfolded &&
          list.closed.map((n) =>
            row(
              n,
              <>
                <ProjectMark project={n.project} named />
                {`${n.project}, ${n.sent ? `sent to “${sentTo(n, sessions)}”` : "done"} ${dayAndTime(closedAt(n), now)}`}
              </>,
            ),
          )}
      </div>
    </div>
  );
}

/** A note in the list: its first line, the start of the rest, and when it was written. Ctrl+click picks it with the others. */
export function NoteRow({ note, about, shown, picked, first, onChange }: { note: Note; about: ReactNode; shown: boolean; picked: boolean; first: boolean; onChange(c: NotesChange): void }) {
  const [line, ...rest] = note.text.split("\n").filter((l) => l.trim());
  return (
    <button
      className={picked ? "np-item picked" : "np-item"}
      type="button"
      data-note={note.id}
      tabIndex={first ? 0 : -1}
      aria-current={shown}
      aria-pressed={picked || undefined}
      onClick={(ev: MouseEvent) => onChange({ do: ev.ctrlKey || ev.metaKey ? "pick" : "show", note: note.id })}
    >
      <span className="t1">{line}</span>
      {rest.length > 0 && <span className="t2">{rest.join(" ")}</span>}
      <span className="about">{about}</span>
    </button>
  );
}

/** The right side: the note on the screen whole, or the picked ones together. */
export function NoteReader({ list, sessions, now, onChange, onSend, onStart, onEdit, onDone, onReopen, onDelete }: Omit<Props, "list" | "state" | "root"> & { list: NotesList }) {
  const { shown, picked, undo } = list;
  return (
    <div className="np-read">
      {undo && (
        <p className="np-undo" role="status">
          <span>“{firstLine(undo.text)}” is done.</span>
          <button className="btn sm" type="button" onClick={() => onReopen(undo.id)}>
            <Undo2 />
            Undo
          </button>
        </p>
      )}
      {picked.length > 0 ? (
        <>
          <h2>{picked.length} notes picked</h2>
          <ul className="np-picked">
            {picked.map((n) => (
              <li key={n.id}>{firstLine(n.text)}</li>
            ))}
          </ul>
          <div className="acts">
            <button className="btn primary" type="button" onClick={onStart}>
              <SquarePlus />
              New session with these notes
            </button>
            <button className="btn" type="button" onClick={onSend}>
              <Send />
              Send them to a session
            </button>
            <button className="btn" type="button" title="Clear the choice (Esc)" onClick={() => onChange({ do: "clear" })}>
              Clear the choice
            </button>
          </div>
          <p className="about">An agent gets them as one first prompt, for example to shape them into a Plan.</p>
        </>
      ) : shown ? (
        <>
          <p className="about">
            {shown.sent && `Sent to “${sentTo(shown, sessions)}” ${dayAndTime(shown.sent.at, now)}. `}
            {shown.done && `Done ${dayAndTime(shown.done, now)}. `}
            Written {dayAndTime(shown.created, now)} in {shown.project}
            {shown.context ? `, while the window showed ${shown.context}` : ""}.
          </p>
          <div className="text">{shown.text}</div>
          {isOpenNote(shown) && (
            <div className="acts">
              <button className="btn primary" type="button" onClick={onSend}>
                <Send />
                Send to a session
              </button>
              <button className="btn" type="button" onClick={onStart}>
                <SquarePlus />
                New session with it
              </button>
              <button className="btn" type="button" onClick={() => onEdit(shown.id)}>
                <Pencil />
                Edit
              </button>
              <button className="btn" type="button" onClick={() => onDone(shown.id)}>
                <CircleCheck />
                Done
              </button>
            </div>
          )}
          {shown.done && (
            <div className="acts">
              <button className="btn primary" type="button" onClick={() => onReopen(shown.id)}>
                <Undo2 />
                Put it back
              </button>
              <button className="btn danger" type="button" onClick={() => onDelete(shown.id)}>
                <Trash2 />
                Delete it for good
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="empty-state">
          <strong>No open notes.</strong>
          <span>{keyOf("note")} writes one from anywhere, with what the window shows.</span>
        </div>
      )}
    </div>
  );
}
