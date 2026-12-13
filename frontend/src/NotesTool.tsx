import { Plus } from "lucide-react";
import { dayOf } from "./overview";
import { useToday } from "./clock";
import { firstLine } from "./everywhere";
import { keepFocus } from "./input";
import { keyOf } from "./keys";
import type { NoteGroup } from "./notes";
import { ProjectMark } from "./ProjectMark";
import { Skeleton } from "./Skeleton";
import { ViewFrame, type FrameOf } from "./Slots";

interface Props {
  frame: FrameOf;
  /** The open notes per Project, the current one first; none before the first feed. */
  groups: NoteGroup[] | null;
  /** Opens a note in the Notes place. */
  onOpen(note: string): void;
  onNew(): void;
}

/** The Notes view: the open notes, one line each, beside any place. A click opens the note in the Notes place. */
export function NotesTool({ frame, groups, onOpen, onNew }: Props) {
  const today = useToday();
  return (
    <ViewFrame
      view="notes"
      frame={frame}
      className="notes-tool"
      acts={
        <button className="icon-btn" type="button" title={`Write a note (${keyOf("note")})`} onClick={onNew}>
          <Plus />
          <span className="visually-hidden">Write a note</span>
        </button>
      }
    >
      <div className="scroll" onMouseDown={keepFocus}>
        {groups === null && <Skeleton />}
        {groups?.length === 0 && (
          <div className="empty-state">
            <strong>No open notes.</strong>
            <span>{keyOf("note")} writes one from anywhere, with what the window shows.</span>
          </div>
        )}
        {groups && <NoteLines groups={groups} today={today} onOpen={onOpen} />}
      </div>
    </ViewFrame>
  );
}

/** The open notes, one line each, under their Projects. */
export function NoteLines({ groups, today, onOpen }: { groups: NoteGroup[]; today: Date; onOpen(note: string): void }) {
  return groups.map((g) => (
    <section key={g.project} aria-label={g.project}>
      <h3>
        <ProjectMark project={g.project} named />
        {g.project}
      </h3>
      {g.notes.map((n) => (
        <button key={n.id} className="nline" type="button" title="Open in Notes" onClick={() => onOpen(n.id)}>
          <span className="t">{firstLine(n.text)}</span>
          <span className="when">{dayOf(new Date(n.created), today)}</span>
        </button>
      ))}
    </section>
  ));
}
