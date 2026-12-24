import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { clockOf } from "./activity";
import { useNow } from "./clock";
import type { AgentsTree, Changes, Core, FinishedSession, PastSession, Project, Session, TreeAgent, TreeThread, WaitingResult } from "./core";
import { FinishedMark } from "./FinishedMark";
import { Meter } from "./Meter";
import { firstTitle, kindNames, sessionState, shortDir, tabTitle } from "./model";
import { cameOf, ranAt, ranFor, whoseOf } from "./past";
import { PastMark } from "./PastMark";
import { ProjectMark } from "./ProjectMark";
import { broughtBy, resultsIn } from "./results";
import { StateMark } from "./StateMark";
import { ageOf, changesText, nowOf, receiverOf, repositoryName, starterOf, subagentLines, taskText, threadText, tokensText, type NoMain, type Starter, type TreeRow } from "./tree";
import { heldOf } from "./waiting";

/** What a card is of: a session, with its Agent when it is the main one, an Agent with no main session, a Project that no Agent owns, a thread with the session on it, or a past session. */
export interface CardOf {
  agent?: TreeAgent;
  /** Why the Agent has no main session. */
  none?: NoMain;
  thread?: TreeThread;
  row?: TreeRow;
  past?: PastSession;
  project?: Project;
  /** A click on the Project's header starts a session. */
  starts?: boolean;
}

interface Props {
  id: string;
  of: CardOf;
  /** The row that it stands beside, or a box of the map; below that one with data-beside="below". */
  at: HTMLElement;
  core: Core;
  tree: AgentsTree;
  live: Session[];
  /** The results that wait for a session. */
  results: readonly WaitingResult[];
  home: string;
}

/** The room between the card and the side bar, and the window's edges, in px. */
const gap = 8;

/**
 * The card beside a row of the Agents tree: what the row leaves out. It only
 * shows, so the pointer and the keys pass it by. Its ages count on while it
 * is open.
 */
export function TreeCard({ id, of, at, core, tree, live, results, home }: Props) {
  const card = useRef<HTMLDivElement>(null);
  const now = useNow(10_000);

  // Beside the view's box, on the side with room; as high as its row, and whole on the screen.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const row = at.getBoundingClientRect();
    const box = at.closest(".slot-box")?.getBoundingClientRect() ?? row;
    const [width, height] = [el.offsetWidth, el.offsetHeight];
    const [roomRight, roomBelow] = [window.innerWidth - gap - width, window.innerHeight - gap - height];
    const isBelow = at.dataset.beside === "below";
    const [right, below] = [box.right + gap, row.bottom + gap];
    el.style.left = `${isBelow ? Math.min(row.left, roomRight) : right <= roomRight ? right : Math.max(gap, box.left - gap - width)}px`;
    el.style.top = `${isBelow ? (below <= roomBelow ? below : Math.max(gap, row.top - gap - height)) : Math.max(gap, Math.min(row.top, roomBelow))}px`;
  });

  const { agent, none, thread, row, past, project } = of;
  return (
    <div className="tree-card" id={id} role="tooltip" ref={card}>
      {past && <PastHead of={past} />}
      {project && <ProjectHead of={project} />}
      {thread ? <ThreadHead thread={thread} /> : row ? <SessionHead agent={agent} row={row} /> : agent && <AgentHead agent={agent} />}
      <dl>
        {past && <PastFacts of={past} home={home} now={now} />}
        {project && <ProjectFacts of={project} starts={!!of.starts} home={home} />}
        {thread && <ThreadFacts thread={thread} now={now} />}
        {none && (
          <Fact name="Main">
            {none.says}
            {none.click && <i>; {none.click}</i>}
          </Fact>
        )}
        {agent && (
          <Fact name="Owns">
            {agent.repositories.map(repositoryName).join(", ") || "no repository"}
            {agent.systems.length > 0 && <i>; live systems: {agent.systems.join(", ")}</i>}
          </Fact>
        )}
        {row?.finished && <FinishedFacts row={row} f={row.finished} tree={tree} live={live} home={home} now={now} />}
        {row && !row.finished && <SessionFacts key={row.session.id} row={row} core={core} tree={tree} live={live} results={results} home={home} now={now} inThread={!!thread} />}
      </dl>
    </div>
  );
}

function SessionHead({ agent, row }: { agent?: TreeAgent; row: TreeRow }) {
  return (
    <header>
      {row.finished ? <FinishedMark /> : <StateMark state={sessionState(row.session)} bare />}
      <strong>{tabTitle(row.session)}</strong>
      <span>{agent ? `${agent.name}, main` : (row.node.role ?? (row.session.kalfaAgent ? "yours" : kindNames[row.session.kind]))}</span>
    </header>
  );
}

function ProjectHead({ of }: { of: Project }) {
  return (
    <header>
      <ProjectMark project={of.name} named />
      <strong>{of.name}</strong>
      <span>Project</span>
    </header>
  );
}

function ProjectFacts({ of, starts, home }: { of: Project; starts: boolean; home: string }) {
  return (
    <>
      <Place of={{ dir: of.dir, branch: of.worktrees?.[0]?.branch }} home={home} />
      {starts && (
        <Fact name="Sessions">
          none runs<i>; a click starts one</i>
        </Fact>
      )}
      <Fact name="Agent">
        none, and it works without one
        <i className="note">An Agent is the keeper of a repository: one main session that you talk to, which starts others for the work. “Make {of.name} an Agent”, beside its name, adds it to kalfa's list.</i>
      </Fact>
    </>
  );
}

function PastHead({ of }: { of: PastSession }) {
  return (
    <header>
      <PastMark of={of} />
      <strong>{of.label}</strong>
      <span>{whoseOf(of)}</span>
    </header>
  );
}

/** What a past session was for and what came of it; a click opens the rest. */
function PastFacts({ of: s, home, now }: { of: PastSession; home: string; now: Date }) {
  const came = cameOf(s);
  return (
    <>
      {came && (
        <Fact name="Result">
          <span className="goal lines">{came}</span>
        </Fact>
      )}
      <Fact name="Ran">
        {ranAt(s, now)}
        <i> ({ranFor(s)})</i>
      </Fact>
      <Place of={s} home={home} />
      {(s.task ?? s.thread) && (
        <Fact name={s.task ? "Task" : "Asks"}>
          <span className="goal">{s.task?.goal ?? s.thread?.summary}</span>
        </Fact>
      )}
    </>
  );
}

/** Of an Agent with no main session. */
function AgentHead({ agent }: { agent: TreeAgent }) {
  return (
    <header>
      <span className="state off" />
      <strong>{agent.name}</strong>
      <span>Agent</span>
    </header>
  );
}

function ThreadHead({ thread }: { thread: TreeThread }) {
  return (
    <header>
      <strong>
        {thread.from.agent} → {thread.to}
      </strong>
      <span>request thread</span>
    </header>
  );
}

function ThreadFacts({ thread, now }: { thread: TreeThread; now: Date }) {
  const { status, last } = threadText(thread, now);
  return (
    <>
      <Fact name="Asks">{thread.summary}</Fact>
      <Fact name="Status">{status}</Fact>
      <Fact name="Last">{last}</Fact>
    </>
  );
}

/** What is left to say of a session that finished its work: what came of it, and where the result is. */
function FinishedFacts({ row, f, tree, live, home, now }: { row: TreeRow; f: FinishedSession; tree: AgentsTree; live: Session[]; home: string; now: Date }) {
  const receiver = receiverOf(f, tree, live);
  const starter = starterOf(row, tree, live);
  const age = ageOf(f.ended, now);
  return (
    <>
      <Fact name="Result">
        <span className="goal lines">{f.finished.text}</span>
      </Fact>
      <Fact name="Finished">
        {clockOf(f.ended, now)}
        <i>, {age === "now" ? "just now" : `${age} ago`}</i>
      </Fact>
      <Fact name="Result is in">{receiver ? <Named by={receiver} /> : `no session now${f.kalfaAgent ? `; a click starts ${f.kalfaAgent}'s main session` : ""}`}</Fact>
      {f.for !== f.startedBy && (
        <Fact name="Started by">
          <Named by={starter} />
        </Fact>
      )}
      <Place of={f} home={home} />
      <Fact name="Task">
        <span className="goal">{row.node.task?.goal ?? f.finished.task}</span>
      </Fact>
    </>
  );
}

/** A session by whose it is, and what names it. */
function Named({ by }: { by: Starter }) {
  return (
    <>
      {by.who}
      {by.what && <i>: {by.what}</i>}
    </>
  );
}

function Place({ of, home }: { of: Pick<Session, "dir" | "worktree" | "branch">; home: string }) {
  return (
    <Fact name="Checkout">
      {shortDir(of.worktree ?? of.dir, home)}
      {of.branch && <i>, {of.branch}</i>}
    </Fact>
  );
}

function SessionFacts({ row, core, tree, live, results, home, now, inThread }: { row: TreeRow; core: Core; tree: AgentsTree; live: Session[]; results: readonly WaitingResult[]; home: string; now: Date; inThread: boolean }) {
  const { session: s, node } = row;
  const starter = starterOf(row, tree, live);
  const doing = nowOf(s, home, now);
  const task = node.task && taskText(node.task);
  const changes = useChanges(core, s);
  const { lines, more } = subagentLines(s.subagents, now);
  const held = heldOf(s);
  const brought = resultsIn(results, s.id);
  return (
    <>
      {inThread ? (
        s.name && <Fact name="Session">{s.name}</Fact> // its work name is what the thread asks, which stands above
      ) : (
        <Fact name="Started by">
          <Named by={starter} />
        </Fact>
      )}
      {firstTitle(s) && <Fact name="Began as">{firstTitle(s)}</Fact>}
      <Place of={s} home={home} />
      {task && (
        <Fact name="Task">
          <span className="goal">{task.goal}</span>
          {task.note && <i className="note">{task.note}</i>}
        </Fact>
      )}
      <Fact name="Now" className={sessionState(s) === "waiting" ? "waits" : undefined}>
        {doing.words}
        {doing.age && <i>, {doing.age}</i>}
        {doing.code && <code>{doing.code}</code>}
        {doing.text && <span className="goal">{doing.text}</span>}
      </Fact>
      {held && (
        <Fact name="Prompts" className={held.yours ? "waits" : undefined}>
          {held.text}
          <span className="goal">{held.first}</span>
        </Fact>
      )}
      {brought && (
        <Fact name="Results">
          {brought.text}: {broughtBy(brought)}
          <span className="goal lines">{brought.lines}</span>
        </Fact>
      )}
      {s.project && (
        <Fact name="Changes">
          {changes ? changesText(changes).text : "…"}
          {changes && changesText(changes).since && <i> {changesText(changes).since}</i>}
          {!!s.filesWritten && <i>; it wrote {s.filesWritten === 1 ? "1 file" : `${s.filesWritten} files`}</i>}
        </Fact>
      )}
      {s.usage && (
        <>
          <Fact name="Model">
            {s.usage.model}
            {s.usage.effort && <i>, {s.usage.effort} effort</i>}
          </Fact>
          <Fact name="Context">
            {s.usage.context.percent !== undefined && <Meter percent={s.usage.context.percent} />}
            {tokensText(s.usage.context.tokens)}
            {s.usage.context.percent !== undefined && <i>, {Math.round(s.usage.context.percent)}%</i>}
          </Fact>
        </>
      )}
      {lines.length > 0 && (
        <Fact name="Subagents">
          <ul>
            {lines.map((l) => (
              <li key={l.id} className={l.running ? undefined : "ended"}>
                <StateMark state={l.running ? "working" : "idle"} bare />
                <span>
                  {l.type}
                  {l.task && `: ${l.task}`}
                  {l.age && <i>, {l.age}</i>}
                </span>
              </li>
            ))}
            {more > 0 && <li className="ended">{more} more ended</li>}
          </ul>
        </Fact>
      )}
    </>
  );
}

function Fact({ name, className, children }: { name: string; className?: string; children: ReactNode }) {
  return (
    <>
      <dt>{name}</dt>
      <dd className={className}>{children}</dd>
    </>
  );
}

/** The changes of a session's checkout, read once for the open card; none until they are there. */
function useChanges(core: Core, { project, worktree }: Session): Changes | null {
  const [changes, setChanges] = useState<Changes | null>(null);
  useEffect(() => {
    if (!project || !worktree) return;
    const stop = new AbortController();
    core.changesOf(project, worktree, stop.signal).then(
      (c) => !stop.signal.aborted && setChanges(c),
      (e: unknown) => !stop.signal.aborted && setChanges({ dir: worktree, files: [], error: String(e) }),
    );
    return () => stop.abort();
  }, [core, project, worktree]);
  return changes;
}
