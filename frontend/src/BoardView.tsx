import { useCallback, useEffect, useState, type ReactNode } from "react";
import { sectionsOf, sessionsOf, type BoardSection } from "./board";
import type { Board, BoardDeferred, BoardTask, Core, Session } from "./core";
import { shortDir, statusText, tabTitle } from "./model";
import { Dot } from "./Sidebar";

/** How often an open Board is read again; the core reads kalfa at most as often. */
const readEvery = 60_000;

interface Props {
  core: Core;
  sessions: Session[];
  home: string;
  onShow(session: string): void;
  /** Starts a session in a group, in the given folder. */
  onStart(group: string, dir: string): void;
}

/**
 * The work of every Project. The open Tasks show; the Plans, the deferred
 * items and the closed Tasks are folded. A Task leads to its session, or to a
 * new one in its checkout.
 */
export function BoardView({ core, sessions, home, onShow, onStart }: Props) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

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

  return (
    <div className="board">
      <header>
        <h1>Board</h1>
        <button onClick={() => read(true)} disabled={reading}>
          {reading ? "Reading…" : "Read again"}
        </button>
      </header>
      {error && <p className="banner">{error}</p>}
      {board && sectionsOf(board).map((s) => <Section key={s.project.name} section={s} sessions={sessions} home={home} onShow={onShow} onStart={onStart} />)}
      {board && board.personal.deferred.length + board.personal.errors.length > 0 && (
        <section>
          <h2>Personal</h2>
          <Faults texts={[...board.personal.errors, ...board.personal.problems]} />
          <Deferred items={board.personal.deferred} />
        </section>
      )}
    </div>
  );
}

function Section({ section, sessions, home, onShow, onStart }: { section: BoardSection } & Omit<Props, "core">) {
  const { project, open, closed, faults } = section;
  return (
    <section>
      <h2>{project.name}</h2>
      <Faults texts={faults} />
      {open.map((t) => (
        <OpenTask key={t.id} task={t} live={sessionsOf(t, sessions)} home={home} onShow={onShow} onStart={() => onStart(project.name, t.worktree ?? project.dir)} />
      ))}
      <Fold title="Plans" count={project.plans.length}>
        {project.plans.map((p) => (
          <li key={p.path}>
            <b>{p.title}</b> <span className="muted">{`${p.status}, ${p.progress.done} of ${p.progress.total}`}</span>
            {p.next && <p className="next">{p.next.label}</p>}
          </li>
        ))}
      </Fold>
      <Deferred items={project.deferred} />
      <Fold title="Closed Tasks" count={closed.length}>
        {closed.map((t) => (
          <li key={t.id}>
            {t.goal} <span className="muted">{t.closed}</span>
          </li>
        ))}
      </Fold>
    </section>
  );
}

function OpenTask({ task, live, home, onShow, onStart }: { task: BoardTask; live: Session[]; home: string; onShow(id: string): void; onStart(): void }) {
  const first = live[0];
  const where = task.worktree ? shortDir(task.worktree, home) : "no checkout has its branch";
  return (
    <button className="task" onClick={() => (first ? onShow(first.id) : onStart())} title={first ? "Go to its session" : `Start a session (${where})`}>
      <span className="line">
        <b>{task.id}</b>
        {task.branch && <span className="branch">{task.branch}</span>}
        {live.map((s) => (
          <span className="live" key={s.id}>
            {s.status && <Dot state={s.status.state} />} {tabTitle(s)} <span className="muted">{statusText(s.status)}</span>
          </span>
        ))}
      </span>
      <span className="goal">{task.goal}</span>
      {task.next && <span className="next">{task.next}</span>}
    </button>
  );
}

function Deferred({ items }: { items: BoardDeferred[] }) {
  return (
    <Fold title="Deferred" count={items.length}>
      {items.map((d) => (
        <li key={d.id}>
          {d.summary} <span className="muted">{d.created}</span>
          {d.condition && <p className="next">when: {d.condition}</p>}
        </li>
      ))}
    </Fold>
  );
}

function Fold({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <details>
      <summary>
        {title} <span className="count">{count}</span>
      </summary>
      <ul>{children}</ul>
    </details>
  );
}

function Faults({ texts }: { texts: string[] }) {
  return texts.map((t) => (
    <p className="fault" key={t}>
      {t}
    </p>
  ));
}
