import { ArrowRight, BotMessageSquare, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CloudDownload, FolderGit2, History, Inbox, Plus, RotateCw } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clockOf } from "./activity";
import { useToday } from "./clock";
import type { AgentsTree, Core, FinishedSession, PastSession, Session, TreeAgent, TreeRepository, WaitingResult } from "./core";
import { isEnded } from "./ended";
import { FinishedMark } from "./FinishedMark";
import { keepFocus, takeKey } from "./input";
import { sessionState, shownOf, tabTitle } from "./model";
import { SessionNameField } from "./NameField";
import { OfferLine, type OfferLineProps } from "./OfferLine";
import { cameOf } from "./past";
import { PastMark } from "./PastMark";
import { PlaceRows, type PlaceRowsProps } from "./PlaceRows";
import type { Point } from "./popup";
import { ProjectMark } from "./ProjectMark";
import { newIn, newOf, type Results } from "./results";
import { Skeleton } from "./Skeleton";
import { ViewFrame, type FrameOf } from "./Slots";
import { StateMark } from "./StateMark";
import { footOf, isHeld, listedProjects, liveIn, noMain, onlyRepository, projectOfAgent, repositoryName, rowsOf, type Count, type ProjectGroup, type ThreadLine, type TreeBranch, type TreeGroup, type TreeRow, type TreeView } from "./tree";
import { TreeCard, type CardOf } from "./TreeCard";
import { useHoverCard } from "./useHoverCard";
import { heldOf } from "./waiting";

/** The key of the Folders group among the folded ones; an Agent's name has no space. */
export const foldersGroup = " folders";
const projectGroup = (project: string) => `project ${project}`;

/** The session has a row or a header on the screen, where its name can be a field; one on a thread has only the thread's heading. */
export function hasRow(view: TreeView | null, folded: ReadonlySet<string>, id: string): boolean {
  const among = (rows: readonly TreeRow[]) => rows.some((r) => r.session.id === id);
  const inGroup = (g: TreeGroup) => g.main?.session.id === id || (!folded.has(g.agent.name) && (among(g.line) || g.branches.some((b) => among(rowsOf(b)))));
  const inProject = ({ project, rows }: ProjectGroup) => !folded.has(projectGroup(project.name)) && among(rows);
  return !!view && (view.groups.some(inGroup) || view.projects.some(inProject) || (!folded.has(foldersGroup) && among(view.folders.rows)));
}

interface Props extends PlaceRowsProps, OfferLineProps {
  frame: FrameOf;
  core: Core;
  /** The core's tree; none before its first answer. */
  tree: AgentsTree | null;
  /** The tree with what the feed says of its sessions. */
  view: TreeView | null;
  /** Why the core gave none. */
  error: string;
  live: Session[];
  /** The results that wait for a session. */
  results: readonly WaitingResult[];
  home: string;
  /** The session on the screen. */
  current: string | null;
  /** The Project on the screen, in either room. */
  onScreen: string | null;
  /** The folded groups, by their Agents' names; foldersGroup for Folders. */
  folded: ReadonlySet<string>;
  onFolded(groups: ReadonlySet<string>): void;
  /** The view is to take the keys now; it says when it has them. */
  wantsKeys: boolean;
  onKeysTaken(): void;
  /** Esc gives the keys back to the program. */
  onLeave(): void;
  onSession(id: string): void;
  /** A click on a finished session, which has no terminal any more. */
  onFinished(f: FinishedSession): void;
  /** The tree shows the recent past sessions. */
  past: boolean;
  onPast(on: boolean): void;
  /** The past session that is open in the main area. */
  pastSession: string | null;
  /** Opens a past session, to read what it did. */
  onPastSession(id: string): void;
  /** Opens the list of an Agent's past sessions. */
  onAllPast(agent: string): void;
  /** Takes the row of a finished session out of the tree. */
  onTakeAway(id: string): void;
  /** Starts the main session of an Agent that has none, and shows it. */
  onOpenAgent(name: string): void;
  /** The Agents whose main session starts now. */
  opening: ReadonlySet<string>;
  /** The session whose name is a field in its row. */
  renaming: string | null;
  /** The rename ends: the new name, or null to keep the old one. */
  onRenamed(id: string, name: string | null): void;
  /** A right click on a session, at that point. */
  onMenu(id: string, at: Point): void;
  onFinishedMenu(id: string, at: Point): void;
  onAgentMenu(name: string, at: Point): void;
  onMakeAgent(project: string): void;
  onNewAgent(): void;
  /** Opens a repository's main checkout in the code room. */
  onRepository(project: string): void;
  /** Shows a Project that no Agent owns. */
  onProject(project: string): void;
  onNewIn(project: string): void;
  onProjects(): void;
  /** Reads kalfa again. */
  onRefresh(): void;
}

/**
 * The Agents tree: a group per kalfa Agent, whose header is its main session,
 * or starts one when the Agent has none; with no session at all the Agent is
 * that one line. The mark of the Agent's Project stands in the header, and gives
 * its place to the arrow that folds the group, where there is something to fold.
 * At the header's end is the way to the Agent's one repository.
 * The spine runs from there through the sessions it started; each orchestrator
 * with its workers and the threads it sent, each thread the Agent received and
 * the Operator's own sessions branch off at their heading.
 * A group ends with the Agent's repositories when they are several. After the
 * Agents come the Projects that no Agent owns, and last Folders. A repository that is no Project here leads to its offer, as
 * does the header of an Agent whose store is one: no session can start in it.
 * What a row does not say is in its card, on hover and on focus. A click leaves the
 * keys where they are, and a right click opens the session's menu. A session
 * that finished its work keeps its row after it ended: a click on it goes to
 * the session that got its result, and Delete takes it away.
 */
export function AgentsTool(p: Props) {
  const { frame, tree, view, live, results, current, onScreen, folded, renaming } = p;
  const root = useRef<HTMLDivElement>(null);
  const cardId = useId();
  const card = useHoverCard(root);
  const today = useToday();
  const [everyProject, setEveryProject] = useState(false);

  const { wantsKeys, onKeysTaken } = p;
  useEffect(() => {
    if (!wantsKeys) return;
    (root.current?.querySelector<HTMLElement>('[data-nav][aria-current="true"]') ?? root.current?.querySelector<HTMLElement>("[data-nav]"))?.focus();
    onKeysTaken();
  }, [wantsKeys, onKeysTaken]);

  const fold = (group: string, yes = !folded.has(group)) => {
    const next = new Set(folded);
    if (yes) next.add(group);
    else next.delete(group);
    p.onFolded(next);
  };
  const keys = [...(view?.groups.map((g) => g.agent.name) ?? []), ...(view?.projects.filter((g) => g.rows.length > 0).map((g) => projectGroup(g.project.name)) ?? []), ...(view && view.folders.rows.length > 0 ? [foldersGroup] : [])];
  const allFolded = keys.length > 0 && keys.every((k) => folded.has(k));

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
    const target = ev.target as HTMLElement;
    const header = target.closest(".gh")?.querySelector<HTMLElement>("[data-group]");
    const at = target.closest<HTMLElement>("[data-nav]") ?? header; // the repository in a header is on the header's line
    const acts = [...(header?.closest(".gh")?.querySelectorAll<HTMLElement>(".grepo") ?? [])];
    const all = [...(root.current?.querySelectorAll<HTMLElement>("[data-nav]:not(:disabled)") ?? [])]; // a repository that is no Project takes no keys
    const go = (i: number) => all[Math.max(0, Math.min(i, all.length - 1))]?.focus();
    const group = at?.dataset.group;
    const open = at?.getAttribute("aria-expanded"); // none where there is nothing to fold
    switch (ev.key) {
      case "ArrowDown":
        go(all.indexOf(at!) + 1);
        break;
      case "ArrowUp":
        go(all.indexOf(at!) - 1);
        break;
      case "Home":
        go(0);
        break;
      case "End":
        go(all.length - 1);
        break;
      case "ArrowLeft":
        if (header && target !== header) (acts[acts.indexOf(target) - 1] ?? header).focus();
        else if (group) {
          if (open === "true") fold(group, true);
        } else at?.closest(".ag-group")?.querySelector<HTMLElement>("[data-group]")?.focus(); // from a row to its header
        break;
      case "ArrowRight":
        if (group && open === "false") fold(group, false);
        else if (header) acts[acts.indexOf(target) + 1]?.focus();
        break;
      case "Delete": {
        const finished = at?.dataset.finished;
        if (!finished) return;
        const i = all.indexOf(at);
        (all[i + 1] ?? all[i - 1])?.focus(); // the keys stay in the tree when the row goes
        p.onTakeAway(finished);
        break;
      }
      case "p":
        p.onPast(!p.past);
        break;
      case "Escape":
        p.onLeave();
        break;
      default:
        return;
    }
    takeKey(ev);
  };

  const ways: RepositoryWays = { offers: p.offers, onOpen: p.onRepository, onOffer: p.onOffer };
  const isOffered = (key: string | undefined) => p.offers.some((o) => o.key === key);
  const none = (agent: TreeAgent) => noMain(agent, { offered: isOffered(agent.store), starts: p.opening.has(agent.name) });

  /** What the card of a row says; none once its session is gone. */
  const cardOf = (key: string): CardOf | null => {
    const [kind, id] = [key.slice(0, 1), key.slice(2)];
    if (kind === "t") {
      const lines = view?.groups.flatMap((g) => g.branches).flatMap((b) => [b, ...b.sent]);
      const thread = lines?.find((l) => l.key === id)?.thread;
      if (!thread) return null;
      const session = thread.session ? live.find((s) => s.id === thread.session) : undefined;
      return { thread, row: session && { session, node: { id: session.id, role: session.kalfaRole, started: [] }, end: "", done: false } };
    }
    const groups = view?.groups ?? [];
    if (kind === "p") {
      const past = groups.flatMap((g) => [...(g.past?.rows ?? []), ...g.branches.flatMap((b) => b.past)]).find((s) => s.id === id);
      return past ? { past } : null;
    }
    if (kind === "a") {
      const g = groups.find((g) => g.agent.name === id && !g.main);
      return g ? { agent: g.agent, none: none(g.agent) } : null;
    }
    if (kind === "g") {
      const g = view?.projects.find((g) => g.project.name === id);
      return g ? { project: g.project, starts: liveIn(g.rows).length === 0 } : null;
    }
    const agent = groups.find((g) => g.main?.session.id === id);
    const row = agent?.main ?? [...groups.flatMap((g) => [...g.line, ...g.branches.flatMap(rowsOf)]), ...(view?.projects.flatMap((g) => g.rows) ?? []), ...(view?.folders.rows ?? [])].find((r) => r.session.id === id);
    return row ? { agent: agent?.agent, row } : null;
  };
  const shown = card.at && tree && cardOf(card.at.key);

  const menu = (id: string | undefined, open = p.onMenu) => (ev: MouseEvent) => {
    if (!id) return;
    ev.preventDefault();
    open(id, { x: ev.clientX, y: ev.clientY });
  };
  const field = (s: Session) => <SessionNameField session={s} onEnd={(name) => p.onRenamed(s.id, name)} />;

  /** A session's row: on the spine, or a step in on a branch; there an orchestrator's is the heading. */
  const row = (r: TreeRow, on: "spine" | "branch" | "lead", last: boolean): ReactNode => {
    const where = words("gr", on !== "spine" && "d1", on === "lead" && "lead", last && "last");
    if (r.finished) return finishedRow(r.finished, where);
    const state = sessionState(r.session);
    const here = r.session.id === current;
    const place = words(where, state === "waiting" && "waits", here && "here");
    if (r.session.id === renaming) {
      return (
        <div key={r.session.id} className={place}>
          <StateMark state={state} bare />
          {field(r.session)}
        </div>
      );
    }
    return (
      <button
        key={r.session.id}
        type="button"
        className={words(place, r.done && "done")}
        data-nav
        data-card={`s:${r.session.id}`}
        aria-current={here}
        aria-describedby={card.at?.key === `s:${r.session.id}` ? cardId : undefined}
        onClick={() => p.onSession(r.session.id)}
        onContextMenu={menu(r.session.id)}
      >
        <StateMark state={state} bare />
        <span className="name">{tabTitle(r.session)}</span>
        <ResultMark of={newIn(results, r.session.id)} />
        {isEnded(r.session) ? ended : isStuck(r.session) ? stuck : (inBackground(r.session) ?? (r.end && <span className="end">{r.end}</span>))}
      </button>
    );
  };

  /** The row of a session that finished its work and ended: what came of it, and when. */
  const finishedRow = (f: FinishedSession, className: string): ReactNode => (
    <button
      key={f.id}
      type="button"
      className={words(className, "finished")}
      data-nav
      data-card={`s:${f.id}`}
      data-finished={f.id}
      aria-describedby={card.at?.key === `s:${f.id}` ? cardId : undefined}
      onClick={() => p.onFinished(f)}
      onContextMenu={menu(f.id, p.onFinishedMenu)}
    >
      <FinishedMark />
      <span className="name">{tabTitle(f)}</span>
      <span className="came">{f.finished.text}</span>
      <span className="end">{clockOf(f.ended, today)}</span>
    </button>
  );

  /** The row of a session that ended: how its Task was closed, what came of it, and when. */
  const pastRow = (s: PastSession, last: boolean): ReactNode => {
    const came = cameOf(s);
    return (
      <button
        key={s.id}
        type="button"
        className={words("gr past d1", last && "last", s.id === p.pastSession && "here")}
        aria-current={s.id === p.pastSession}
        data-nav
        data-card={`p:${s.id}`}
        aria-describedby={card.at?.key === `p:${s.id}` ? cardId : undefined}
        onClick={() => p.onPastSession(s.id)}
      >
        <PastMark of={s} />
        <span className="name">{s.label}</span>
        {came && <span className="came">{came}</span>}
        <span className="end">{clockOf(s.ended, today)}</span>
      </button>
    );
  };

  /** The last past sessions that stand under nothing that lives, at the foot of their Agent's group; the heading leads to all of them. */
  const pastBranch = (agent: string, rows: PastSession[], all: number): ReactNode => (
    <div className="gbranch last">
      <button type="button" className="gsub thread pasts" data-nav title={`All past sessions of ${agent}`} onClick={() => p.onAllPast(agent)}>
        <span className="t">Past</span>
        <span className="end">{all} in all</span>
      </button>
      {rows.map((s, i) => pastRow(s, i === rows.length - 1))}
    </div>
  );

  const threadButton = ({ key, target }: ThreadLine, className: string, here: boolean, says: ReactNode) => (
    <button
      key={key}
      type="button"
      className={className}
      data-nav
      data-card={`t:${key}`}
      aria-current={here}
      aria-describedby={card.at?.key === `t:${key}` ? cardId : undefined}
      onClick={() => target && p.onSession(target.id)}
      onContextMenu={menu(target?.id)}
    >
      {says}
    </button>
  );

  /** The heading of a thread that the Agent received, which stands for the session on it. */
  const threadHead = (l: ThreadLine, alone: boolean): ReactNode => {
    const { thread, session } = l;
    const here = !!thread.session && thread.session === current;
    return threadButton(
      l,
      words("gsub thread", alone && "alone", here && "here"),
      here,
      <>
        <span className="t">
          <b>{thread.from.agent}</b> {thread.summary}
        </span>
        {thread.session && <ResultMark of={newIn(results, thread.session)} />}
        {isHeld(thread) ? held : session && isEnded(session) ? ended : session && (sessionState(session) === "waiting" ? asks : isStuck(session) ? stuck : inBackground(session))}
      </>,
    );
  };

  /** A thread that an orchestrator sent: only a way there. The session on it, and what it says of itself, is under its own Agent. */
  const sentLine = (l: ThreadLine, last: boolean): ReactNode =>
    threadButton(
      l,
      words("gsent", last && "last"),
      false,
      <>
        <ArrowRight />
        <span className="t">
          <span className="visually-hidden">Asked </span>
          <b>{l.thread.to}</b> {l.thread.summary}
        </span>
        {isHeld(l.thread) && held}
      </>,
    );

  const branch = (b: TreeBranch, last: boolean): ReactNode => {
    const { thread, lead, rows, past, sent } = b;
    const after = past.length + sent.length;
    return (
      <div key={b.key} className={words("gbranch", lead && "led", last && "last")}>
        {lead && row(lead, "lead", rows.length + after === 0)}
        {thread && threadHead({ ...b, thread }, rows.length + after === 0)}
        {!lead && !thread && (
          <div className="gsub">
            <span className="t">Yours</span>
          </div>
        )}
        {rows.map((r, i) => row(r, "branch", after === 0 && i === rows.length - 1))}
        {past.map((s, i) => pastRow(s, sent.length === 0 && i === past.length - 1))}
        {sent.map((l, i) => sentLine(l, i === sent.length - 1))}
      </div>
    );
  };

  /** The header of a group: open is null where there is nothing to fold, and main is its second line. */
  const header = (
    { group, name, open, count, waiting = null, main }: { group: string; name: string; open: boolean | null; count: Count | null; waiting?: Results | null; main?: { mark: ReactNode; title: ReactNode } },
    button: { project?: string; card?: string; here?: boolean; onMenu?(ev: MouseEvent): void; none?: { says: string; word: string }; says?: string; field?: ReactNode; onClick(): void },
    end?: ReactNode,
  ) => (
    <div className={words("gh", !main && "single", button.none && "quiet", button.here && "here")} onContextMenu={button.onMenu}>
      <button
        type="button"
        className="to-main"
        data-nav
        data-group={group}
        data-card={button.card}
        aria-current={button.here ?? false}
        aria-expanded={open ?? undefined}
        aria-describedby={button.card && card.at?.key === button.card ? cardId : undefined}
        onClick={button.onClick}
      >
        <ProjectMark project={button.project} named={button.project === name} />
        <span className="gname">{name}</span>
        {(button.none?.says ?? button.says) && <span className="visually-hidden">{button.none?.says ?? button.says}</span>}
        {(waiting || count || button.none?.word) && (
          <span className="gside">
            <ResultMark of={waiting} />
            {button.none?.word && <span className="gsum">{button.none.word}</span>}
            {count && <span className={count.kind === "waits" ? "gwaits" : "gsum"}>{count.text}</span>}
          </span>
        )}
        {main?.mark}
        {!button.field && main?.title}
      </button>
      {button.field && <div className="gfield">{button.field}</div>}
      {open !== null && (
        <button type="button" className="gfold" tabIndex={-1} title={`${open ? "Fold" : "Open"} ${name}`} onClick={() => fold(group)}>
          {open ? <ChevronDown /> : <ChevronRight />}
          <span className="visually-hidden">{`${open ? "Fold" : "Open"} ${name}`}</span>
        </button>
      )}
      {end}
    </div>
  );

  const group = (g: TreeGroup): ReactNode => {
    const { agent, main, line, branches } = g;
    const past = g.past?.rows ?? [];
    const runs = line.length + branches.length > 0;
    const only = onlyRepository(agent);
    const foot = agent.repositories.length > 1;
    const open = runs || foot || past.length > 0 ? !folded.has(agent.name) : null;
    const quiet = !main && !runs;
    const start = () => {
      if (!agent.store) {
        if (open !== null) fold(agent.name);
      } else if (isOffered(agent.store)) p.onOffer(agent.store);
      else p.onOpenAgent(agent.name);
    };
    return (
      <section key={agent.name} className={words("ag-group", open !== null && (open ? "open" : "folded"), !runs && "bare")} aria-label={`The Agent ${agent.name}`}>
        {header(
          {
            group: agent.name,
            name: agent.name,
            open,
            count: g.count,
            waiting: newOf(results, agent.name),
            main: quiet
              ? undefined
              : {
                  mark: main ? <StateMark state={sessionState(main.session)} bare /> : <span className="state off" />,
                  title: (
                    <span className={main ? "gtopic" : "gtopic off"}>
                      <span className="name">{main ? tabTitle(main.session) : none(agent).says}</span>
                      {main && (isEnded(main.session) ? ended : isStuck(main.session) ? stuck : inBackground(main.session))}
                    </span>
                  ),
                },
          },
          {
            project: projectOfAgent(agent),
            card: main ? `s:${main.session.id}` : `a:${agent.name}`,
            here: !!main && main.session.id === current,
            onMenu: main ? menu(main.session.id) : menu(agent.name, p.onAgentMenu),
            none: quiet ? none(agent) : undefined,
            field: main && main.session.id === renaming && field(main.session),
            onClick: main ? () => p.onSession(main.session.id) : start,
          },
          only && <RepositoryWay to={only} inHeader {...ways} />,
        )}
        {open && (
          <div className="grows">
            {line.map((r, i) => row(r, "spine", branches.length + past.length === 0 && i === line.length - 1))}
            {branches.map((b, i) => branch(b, past.length === 0 && i === branches.length - 1))}
            {g.past && past.length > 0 && pastBranch(agent.name, past, g.past.all)}
            {foot && <Repositories list={agent.repositories} {...ways} />}
          </div>
        )}
      </section>
    );
  };

  const projectSection = ({ project, rows, count }: ProjectGroup): ReactNode => {
    const { name, dir } = project;
    const key = projectGroup(name);
    const open = rows.length > 0 ? !folded.has(key) : null;
    const says = "no Agent";
    const starts = `New session in ${name}`;
    const makes = `Make ${name} an Agent`;
    return (
      <section key={key} className={words("ag-group plain", open !== null && (open ? "open" : "folded"))} aria-label={`The Project ${name}, which has no Agent`}>
        {header(
          { group: key, name, open, count },
          { project: name, card: `g:${name}`, here: name === onScreen && !current, none: open === null ? { says, word: "" } : undefined, says, onClick: () => p.onProject(name) },
          <span className="gacts">
            <button className="grepo" type="button" title={makes} aria-label={makes} onClick={() => p.onMakeAgent(name)}>
              <BotMessageSquare />
            </button>
            <button className="grepo" type="button" title={starts} aria-label={starts} onClick={() => p.onNewIn(name)}>
              <Plus />
            </button>
            <RepositoryWay to={{ key: name, project: name, dir }} inHeader {...ways} />
          </span>,
        )}
        {open && <div className="grows">{rows.map((r) => row(r, "spine", false))}</div>}
      </section>
    );
  };

  const projects = (view: TreeView): ReactNode => {
    const { shown, more } = listedProjects(view, onScreen, everyProject);
    return (
      shown.length > 0 && (
        <>
          <h3 className="gpart">Projects with no Agent</h3>
          {shown.map(projectSection)}
          {(more > 0 || everyProject) && (
            <button type="button" className="gmore" data-nav aria-expanded={everyProject} onClick={() => setEveryProject(!everyProject)}>
              {everyProject ? "Fewer Projects" : `${more} more Projects`}
            </button>
          )}
        </>
      )
    );
  };

  /** A group at the foot that is of no Agent, so it has no spine. */
  const folders = ({ folders: { rows, count } }: TreeView): ReactNode =>
    rows.length > 0 && (
      <section className={words("ag-group folders plain", folded.has(foldersGroup) ? "folded" : "open")} aria-label="Folders: the sessions in no Project">
        {header({ group: foldersGroup, name: "Folders", open: !folded.has(foldersGroup), count }, { onClick: () => fold(foldersGroup) })}
        {!folded.has(foldersGroup) && <div className="grows">{rows.map((r) => row(r, "spine", false))}</div>}
      </section>
    );

  return (
    <ViewFrame
      view="agents"
      frame={frame}
      className="agents-tool"
      acts={
        <>
          <button className="icon-btn" type="button" title="New Agent" onClick={p.onNewAgent}>
            <Plus />
            <span className="visually-hidden">New Agent</span>
          </button>
          {keys.length > 0 && (
            <>
              <button className="icon-btn" type="button" aria-pressed={p.past} title={`${p.past ? "Hide" : "Show"} the recent past sessions (P)`} onClick={() => p.onPast(!p.past)}>
                <History />
                <span className="visually-hidden">Show the recent past sessions</span>
              </button>
              <button className="icon-btn" type="button" title={allFolded ? "Open every group" : "Fold every group"} onClick={() => p.onFolded(new Set(allFolded ? [] : keys))}>
                {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
                <span className="visually-hidden">{allFolded ? "Open every group" : "Fold every group"}</span>
              </button>
            </>
          )}
        </>
      }
    >
      <div className="scroll atree" ref={root} onMouseDown={keepFocus} onKeyDown={onKeyDown} {...card.handlers}>
        <PlaceRows place={p.place} forYou={p.forYou} onPlace={p.onPlace} past={p.past} />
        {!view && !p.error && <Skeleton />}
        {p.error && <p className="gfault">The Agents cannot be read: {p.error}</p>}
        {view && view.groups.length + view.projects.length === 0 && (
          <div className="empty-state">
            <strong>No Agents and no Projects yet.</strong>
            <span>An Agent that you make stands here with its sessions, and so does a Project that you add.</span>
            <button className="btn primary" type="button" onClick={p.onNewAgent}>
              New Agent
            </button>
            <button className="btn" type="button" onClick={p.onProjects}>
              Open Projects
            </button>
          </div>
        )}
        {view && view.projects.length + keys.length > 0 && (
          <div className="ag-groups">
            {view.groups.map(group)}
            {projects(view)}
            {folders(view)}
          </div>
        )}
        {view && <OfferLine offers={p.offers} onOffer={p.onOffer} />}
        {view && view.faults.length > 0 && (
          <p className="gfault" title={view.faults.join("\n")}>
            <span>{view.faults[0]}</span>
            <button className="btn sm" type="button" onClick={p.onRefresh}>
              <RotateCw />
              Read again
            </button>
          </p>
        )}
        {/* It stands over the well, whose colours it has, so it is no part of the glass. */}
        {shown && createPortal(<TreeCard id={cardId} of={shown} at={card.at!.row} core={p.core} tree={tree} live={live} results={results} home={p.home} />, document.getElementById("root")!)}
      </div>
    </ViewFrame>
  );
}

/** A prompt waits in the session until the Operator sends or clears their text, or closes a menu. */
const isStuck = (s: Session) => !!heldOf(s)?.yours;
const ended = <span className="end held">ended</span>;
const stuck = <span className="end held">prompt waits</span>;
/** A thread waits for the Operator's release. */
const held = <span className="end held">waits</span>;
/** The session on a thread waits for them; its heading has no mark to say so. */
const asks = <span className="end held">asks you</span>;
/** How many background tasks run on in a session whose agent has ended its turn. */
const inBackground = (s: Session) => (sessionState(s) === "background" ? <span className="end">{shownOf(s)!.background} in background</span> : null);

/** Results that the Operator has not seen, with their number when there are more. */
function ResultMark({ of }: { of: Results | null }) {
  return (
    of && (
      <span className="gresult" title={`${of.text}:\n${of.lines}`}>
        <Inbox />
        {of.count > 1 && <span aria-hidden="true">{of.count}</span>}
        <span className="visually-hidden">{of.text}</span>
      </span>
    )
  );
}

interface RepositoryWays extends OfferLineProps {
  /** Opens a Project in the code room. */
  onOpen(project: string): void;
}

/** A repository as a way into the code room, or to its offer when it is no Project here: by its name, or in a header by a mark. */
function RepositoryWay({ to, inHeader = false, offers, onOpen, onOffer }: RepositoryWays & { to: TreeRepository; inHeader?: boolean }) {
  const offered = !to.project && offers.some((o) => o.key === to.key);
  const says = to.project ? `Open ${to.project} in the code room` : offered ? `${to.key} is not here: clone or add it` : `${to.key} is not a Project in booster`;
  const Mark = offered ? CloudDownload : FolderGit2;
  return (
    <button
      className={words(inHeader ? "grepo" : "rp", offered && "offered")}
      type="button"
      data-nav={inHeader ? undefined : true}
      disabled={!to.project && !offered}
      title={says}
      aria-label={inHeader ? says : undefined}
      onClick={() => (to.project ? onOpen(to.project) : onOffer(to.key))}
    >
      {inHeader ? <Mark /> : repositoryName(to)}
    </button>
  );
}

/** The repositories of an Agent that has several, on one line. */
function Repositories({ list, ...ways }: RepositoryWays & { list: TreeRepository[] }) {
  const [all, setAll] = useState(false);
  const { named, more } = footOf(list, all);
  return (
    <div className="grepos">
      <FolderGit2 />
      <span className="rps">
        {named.map((r) => (
          <RepositoryWay key={r.key} to={r} {...ways} />
        ))}
        {more > 0 && (
          <button className="rp" type="button" data-nav title={list.slice(named.length).map(repositoryName).join(", ")} onClick={() => setAll(true)}>
            {more} more
          </button>
        )}
      </span>
    </div>
  );
}

/** The class names that hold. */
function words(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}
