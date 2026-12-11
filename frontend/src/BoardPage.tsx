import { RotateCw, Search } from "lucide-react";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { agentsBand } from "./agents";
import { AgentsBand } from "./AgentsBand";
import { boardView, lastSection, plural, quietText, readAgo, sessionsOf, taskState, whenOf, type Block, type Line, type Rest, type Tile } from "./board";
import { useNow } from "./clock";
import type { Board, BoardDeferred, Core, Note, Session } from "./core";
import { NotesPane } from "./NotesPane";
import type { Group } from "./model";
import { Skeleton } from "./Skeleton";
import { StateMark } from "./StateMark";

/** How often an open Board is read again; the core reads kalfa at most as often. */
const readEvery = 60_000;

interface Props {
  core: Core;
  /** The Projects in the rail's order, then Folders; none before the first feed. */
  groups: Group[] | null;
  /** The group the Operator came from. */
  current: string;
  notes: Note[] | null;
  /** The Notes pane is open; it folds to a strip. */
  notesOpen: boolean;
  onNotesToggle(): void;
  home: string;
  onShow(session: string): void;
  onOpen(group: string): void;
  /** Starts a session in a group, in the given folder. */
  onStart(group: string, dir: string): void;
  onNewNote(): void;
  onEditNote(note: string): void;
  onSendNote(note: string): void;
  onStartNote(note: Note): void;
}

/**
 * The Board of every Project: kalfa's Agents with their sessions and request
 * threads, Now, the live work as tiles, then each Project with open work, one
 * line per Plan and Task; the notes in a pane beside it.
 */
export function BoardPage(p: Props) {
  const { core, groups, current, home } = p;
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [query, setQuery] = useState("");
  const now = useNow(5000);

  const read = useCallback(
    (refresh: boolean) => {
      setReading(true);
      core
        .board(refresh)
        .then(
          (b) => {
            setBoard(b);
            setError("");
          },
          (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
        )
        .finally(() => setReading(false));
    },
    [core],
  );

  useEffect(() => {
    read(false);
    const t = setInterval(() => read(false), readEvery);
    return () => clearInterval(t);
  }, [read]);

  const live = groups?.flatMap((g) => g.sessions) ?? [];
  const view = boardView(board, groups ?? [], current, home, query);
  const band = groups === null ? null : agentsBand(board?.agents, live, home, now, query);
  const projects = groups?.flatMap((g) => (g.project ? [g.project] : [])) ?? [];
  const ordered = [...projects.filter((x) => x.name === current), ...projects.filter((x) => x.name !== current)];
  const nothing = board !== null && band === null && view.blocks.length + view.rest.deferred.length + view.rest.quiet.length + view.rest.personal.length === 0;

  return (
    <section className="allboard" aria-label="The Board of every Project">
      <div className="bar-row">
        <label className="filter">
          <Search />
          <span className="visually-hidden">Filter the Board</span>
          <input type="text" value={query} placeholder="Type to filter the Board" autoComplete="off" spellCheck={false} onChange={(ev) => setQuery(ev.target.value)} />
        </label>
        {board && <span className="hint">Read from kalfa {readAgo(board, now)}</span>}
        <button className="btn" type="button" disabled={reading} title="Read kalfa again, past the core's minute" onClick={() => read(true)}>
          <RotateCw />
          {reading ? "Reading…" : "Read again"}
        </button>
      </div>
      {error && <p className="banner">The Board cannot be read: {error}</p>}
      <div className="bsplit">
        <div className="bscroll">
          {band && (
            <>
              <h3>Agents</h3>
              <AgentsBand band={band} onShow={p.onShow} />
            </>
          )}
          <h3>Now</h3>
          <NowStrip tiles={view.tiles} loading={groups === null} onShow={p.onShow} />
          {board === null && !error && <Skeleton rows={8} />}
          {view.blocks.length > 0 && (
            <div className="plists">
              {view.blocks.map((b) => (
                <ProjectBlock key={b.project.name} block={b} live={live} now={now} filtered={query.trim() !== ""} onShow={p.onShow} onOpen={p.onOpen} onStart={p.onStart} />
              ))}
            </div>
          )}
          <BoardRest rest={view.rest} />
          {nothing && !query.trim() && (
            <div className="empty-state whole">
              <strong>The Board is empty.</strong>
              <span>kalfa’s Tasks, Plans and deferred items of each Project show here.</span>
            </div>
          )}
          {nothing && query.trim() && <p className="board-rest">Nothing on the Board names “{query.trim()}”.</p>}
        </div>
        <NotesPane
          notes={p.notes}
          projects={ordered}
          sessions={live}
          now={now}
          open={p.notesOpen}
          onToggle={p.onNotesToggle}
          onNew={p.onNewNote}
          onEdit={p.onEditNote}
          onSend={p.onSendNote}
          onStart={p.onStartNote}
        />
      </div>
    </section>
  );
}

function NowStrip({ tiles, loading, onShow }: { tiles: Tile[]; loading: boolean; onShow(id: string): void }) {
  if (loading) return <Skeleton rows={2} />;
  if (tiles.length === 0) return <p className="now-none">No agent works or waits now.</p>;
  return (
    <div className="now-strip">
      {tiles.map((t) => (
        <button key={t.session.id} className={`ntile ${t.state}`} type="button" title="Go to the session" onClick={() => onShow(t.session.id)}>
          <span className="np">{t.place}</span>
          <span className="nt">
            <StateMark state={t.state} />
            <span className="tt">{t.title}</span>
          </span>
          {t.line && <span className="last">{t.line}</span>}
        </button>
      ))}
    </div>
  );
}

interface BlockProps {
  block: Block;
  live: Session[];
  now: Date;
  /** A filter shows what it found, unfolded. */
  filtered: boolean;
  onShow(id: string): void;
  onOpen(group: string): void;
  onStart(group: string, dir: string): void;
}

function ProjectBlock({ block, live, now, filtered, onShow, onOpen, onStart }: BlockProps) {
  const [open, setOpen] = useState(false);
  const [showDeferred, setShowDeferred] = useState(false);
  const { project } = block;
  const lines = open || filtered ? block.all : block.lines;
  const go = (l: Line) => {
    const first = l.task && sessionsOf(l.task, live)[0];
    if (first) onShow(first.id);
    else if (l.task) onStart(project.name, l.task.worktree ?? project.dir);
    else onOpen(project.name);
  };
  return (
    <section className="plist" aria-current={block.current}>
      <header>
        <button className="proj" type="button" title="Open the Project" onClick={() => onOpen(project.name)}>
          {project.name}
        </button>
        {project.deferred.length > 0 && (
          <button className="more meta" type="button" aria-expanded={showDeferred} onClick={() => setShowDeferred(!showDeferred)}>
            {plural(project.deferred.length, "deferred item", "deferred items")}
          </button>
        )}
      </header>
      {block.faults.map((f) => (
        <p className="fault" key={f}>
          {f}
        </p>
      ))}
      {showDeferred && <Deferred items={project.deferred} />}
      <ul>
        {lines.map((l) => (
          <li key={l.key}>
            <PlanLine line={l} live={live} now={now} onClick={() => go(l)} />
          </li>
        ))}
      </ul>
      {block.more && !filtered && (
        <button className="more" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Fold" : block.more}
        </button>
      )}
    </section>
  );
}

/** A Plan's title and meter on its first line, then the Task with its state and when it was last worked on. */
function PlanLine({ line, live, now, onClick }: { line: Line; live: Session[]; now: Date; onClick(): void }) {
  const { plan, task, first } = line;
  const head = plan && first;
  const done = plan ? Math.round((100 * plan.progress.done) / Math.max(plan.progress.total, 1)) : 0;
  const tip = task
    ? [task.goal, lastSection(task) ? `Last: ${lastSection(task)}` : "", task.next ? `Next: ${task.next}` : "", task.worktree ?? ""]
    : [plan?.next ? `Next: ${plan.next.label}` : ""];
  return (
    <button className="prow" type="button" title={tip.filter(Boolean).join("\n")} onClick={onClick}>
      <span className={plan ? "pt" : "pt none"}>{head ? `${plan.title}${plan.status === "proposed" ? " (proposed)" : ""}` : plan ? "" : "no Plan"}</span>
      {head ? (
        <span className="mini" style={{ "--p": `${done}%` } as CSSProperties}>
          <i />
        </span>
      ) : (
        <span />
      )}
      <span className="num">{head ? `${plan.progress.done} of ${plan.progress.total}` : ""}</span>
      {task ? (
        <span className="ptask">
          <StateMark state={taskState(task, live)} />
          <span className="tt">{task.goal}</span>
          <span className="when">{whenOf(task, live, now)}</span>
        </span>
      ) : (
        <span className="ptask none">no Task</span>
      )}
    </button>
  );
}

/** The Projects with nothing open share one line, with their deferred items and the personal ones to unfold. */
function BoardRest({ rest }: { rest: Rest }) {
  const [open, setOpen] = useState("");
  const toggle = (key: string) => setOpen(open === key ? "" : key);
  const lists: { key: string; label: string; items: BoardDeferred[] }[] = [
    ...rest.deferred.map((d) => ({ key: d.project, label: `${d.project} has ${plural(d.items.length, "deferred item", "deferred items")}.`, items: d.items })),
    ...(rest.personal.length > 0 ? [{ key: " personal", label: `${plural(rest.personal.length, "personal deferred item", "personal deferred items")}.`, items: rest.personal }] : []),
  ];
  if (lists.length + rest.quiet.length + rest.faults.length === 0) return null;
  const shown = lists.find((l) => l.key === open);
  return (
    <>
      <p className="board-rest">
        {lists.map((l) => (
          <button key={l.key} className="more" type="button" aria-expanded={open === l.key} onClick={() => toggle(l.key)}>
            {l.label}
          </button>
        ))}
        {quietText(rest.quiet)}
      </p>
      {rest.faults.map((f) => (
        <p className="fault" key={f}>
          {f}
        </p>
      ))}
      {shown && <Deferred items={shown.items} />}
    </>
  );
}

function Deferred({ items }: { items: BoardDeferred[] }) {
  return (
    <ul className="items">
      {items.map((d) => (
        <li key={d.id}>
          <span>{d.summary}</span>
          {d.condition && <span className="cond">when: {d.condition}</span>}
          <span className="when">{d.created}</span>
        </li>
      ))}
    </ul>
  );
}

