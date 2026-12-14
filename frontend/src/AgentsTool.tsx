import { ArrowRight, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, FolderGit2, Inbox, RotateCw } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { clockOf } from "./activity";
import { useToday } from "./clock";
import type { AgentsTree, Core, FinishedSession, Session, TreeRepository, WaitingResult } from "./core";
import { FinishedMark } from "./FinishedMark";
import { keepFocus, takeKey } from "./input";
import { sessionState, tabTitle } from "./model";
import { SessionNameField } from "./NameField";
import { OfferLine, type OfferLineProps } from "./OfferLine";
import { PlaceRows, type PlaceRowsProps } from "./PlaceRows";
import type { Point } from "./popup";
import { ProjectMark } from "./ProjectMark";
import { newIn, newOf, type Results } from "./results";
import { Skeleton } from "./Skeleton";
import { ViewFrame, type FrameOf } from "./Slots";
import { StateMark } from "./StateMark";
import { footOf, isHeld, projectOfAgent, repositoryName, rowsOf, type Count, type ThreadLine, type TreeBranch, type TreeGroup, type TreeRow, type TreeView } from "./tree";
import { TreeCard, type CardOf } from "./TreeCard";
import { useHoverCard } from "./useHoverCard";
import { heldOf } from "./waiting";

/** The key of the Folders group among the folded ones; an Agent's name has no space. */
export const foldersGroup = " folders";

/** The session has a row or a header on the screen, where its name can be a field; one on a thread has only the thread's heading. */
export function hasRow(view: TreeView | null, folded: ReadonlySet<string>, id: string): boolean {
  const among = (rows: readonly TreeRow[]) => rows.some((r) => r.session.id === id);
  const inGroup = (g: TreeGroup) => g.main?.session.id === id || (!folded.has(g.agent.name) && (among(g.line) || g.branches.some((b) => among(rowsOf(b)))));
  return !!view && (view.groups.some(inGroup) || (!folded.has(foldersGroup) && among(view.folders.rows)));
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
  /** Opens a repository's main checkout in the code room. */
  onRepository(project: string): void;
  onProjects(): void;
  /** Reads kalfa again. */
  onRefresh(): void;
}

/**
 * The Agents tree: a group per kalfa Agent, whose header is its main session,
 * or starts one when the Agent has none. The mark of the Agent's Project stands
 * in the header, and gives its place to the arrow that folds the group.
 * The spine runs from there through the sessions it started; each orchestrator
 * with its workers and the threads it sent, each thread the Agent received and
 * the Operator's own sessions branch off at their heading.
 * A group ends with the Agent's repositories, and the tree with Folders. A
 * repository that is no Project here leads to its offer, as does the header of
 * an Agent whose store is one: no session can start in it. What
 * a row does not say is in its card, on hover and on focus. A click leaves the
 * keys where they are, and a right click opens the session's menu. A session
 * that finished its work keeps its row after it ended: a click on it goes to
 * the session that got its result, and Delete takes it away.
 */
export function AgentsTool(p: Props) {
  const { frame, tree, view, live, results, current, folded, renaming } = p;
  const root = useRef<HTMLDivElement>(null);
  const cardId = useId();
  const card = useHoverCard(root);
  const today = useToday();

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
  const keys = [...(view?.groups.map((g) => g.agent.name) ?? []), ...(view && view.folders.rows.length > 0 ? [foldersGroup] : [])];
  const allFolded = keys.length > 0 && keys.every((k) => folded.has(k));

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
    const at = (ev.target as HTMLElement).closest<HTMLElement>("[data-nav]");
    const all = [...(root.current?.querySelectorAll<HTMLElement>("[data-nav]:not(:disabled)") ?? [])]; // a repository that is no Project takes no keys
    const go = (i: number) => all[Math.max(0, Math.min(i, all.length - 1))]?.focus();
    const group = at?.dataset.group;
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
        if (group) fold(group, true);
        else at?.closest(".ag-group")?.querySelector<HTMLElement>("[data-group]")?.focus(); // from a row to its header
        break;
      case "ArrowRight":
        if (group) fold(group, false);
        break;
      case "Delete": {
        const finished = at?.dataset.finished;
        if (!finished) return;
        const i = all.indexOf(at);
        (all[i + 1] ?? all[i - 1])?.focus(); // the keys stay in the tree when the row goes
        p.onTakeAway(finished);
        break;
      }
      case "Escape":
        p.onLeave();
        break;
      default:
        return;
    }
    takeKey(ev);
  };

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
    const agent = groups.find((g) => g.main?.session.id === id);
    const row = agent?.main ?? [...groups.flatMap((g) => [...g.line, ...g.branches.flatMap(rowsOf)]), ...(view?.folders.rows ?? [])].find((r) => r.session.id === id);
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
        {isStuck(r.session) ? stuck : r.end && <span className="end">{r.end}</span>}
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
    const { thread, target } = l;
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
        {isHeld(thread) ? held : thread.session && target && isStuck(target) && stuck}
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
    const { thread, lead, rows, sent } = b;
    return (
      <div key={b.key} className={words("gbranch", lead && "led", last && "last")}>
        {lead && row(lead, "lead", rows.length + sent.length === 0)}
        {thread && threadHead({ ...b, thread }, rows.length === 0)}
        {!lead && !thread && (
          <div className="gsub">
            <span className="t">Yours</span>
          </div>
        )}
        {rows.map((r, i) => row(r, "branch", sent.length === 0 && i === rows.length - 1))}
        {sent.map((l, i) => sentLine(l, i === sent.length - 1))}
      </div>
    );
  };

  const header = (group: string, name: string, open: boolean, count: Count | null, waiting: Results | null, main: { mark: ReactNode; title: ReactNode } | null, button: { project?: string; card?: string; here?: boolean; session?: string; tip?: string; field?: ReactNode; onClick(): void }) => (
    <div className={words("gh", !main && "single", button.here && "here")} onContextMenu={menu(button.session)}>
      <button
        type="button"
        className="to-main"
        data-nav
        data-group={group}
        data-card={button.card}
        aria-current={button.here ?? false}
        aria-expanded={open}
        title={button.tip}
        aria-describedby={button.card && card.at?.key === button.card ? cardId : undefined}
        onClick={button.onClick}
      >
        <ProjectMark project={button.project} named={button.project === name} />
        <span className="gname">{name}</span>
        {(waiting || count) && (
          <span className="gside">
            <ResultMark of={waiting} />
            {count && <span className={count.kind === "waits" ? "gwaits" : "gsum"}>{count.text}</span>}
          </span>
        )}
        {main?.mark}
        {!button.field && main?.title}
      </button>
      {button.field && <div className="gfield">{button.field}</div>}
      <button type="button" className="gfold" tabIndex={-1} title={`${open ? "Fold" : "Open"} ${name}`} onClick={() => fold(group)}>
        {open ? <ChevronDown /> : <ChevronRight />}
        <span className="visually-hidden">{`${open ? "Fold" : "Open"} ${name}`}</span>
      </button>
    </div>
  );

  const group = (g: TreeGroup): ReactNode => {
    const { agent, main, line, branches } = g;
    const open = !folded.has(agent.name);
    const stations = line.length + branches.length;
    const starts = !main && p.opening.has(agent.name);
    const offered = !main && p.offers.some((o) => o.key === agent.store) ? agent.store : undefined;
    const none = !agent.store ? "no store, so no main session" : offered ? "its repository is not here" : starts ? "its main session starts" : "no main session runs";
    return (
      <section key={agent.name} className={words("ag-group", open ? "open" : "folded", stations === 0 && "bare")} aria-label={`The Agent ${agent.name}`}>
        {header(
          agent.name,
          agent.name,
          open,
          g.count,
          newOf(results, agent.name),
          {
            mark: main ? <StateMark state={sessionState(main.session)} bare /> : <span className="state off" />,
            title: (
              <span className={main ? "gtopic" : "gtopic off"}>
                <span className="name">{main ? tabTitle(main.session) : none}</span>
                {main && isStuck(main.session) && stuck}
              </span>
            ),
          },
          {
            project: projectOfAgent(agent),
            card: main && `s:${main.session.id}`,
            here: !!main && main.session.id === current,
            session: main?.session.id,
            tip: offered ? `Add or clone ${offered}` : !main && agent.store && !starts ? `Start ${agent.name}'s main session` : undefined,
            field: main && main.session.id === renaming && field(main.session),
            onClick: () => (main ? p.onSession(main.session.id) : offered ? p.onOffer(offered) : agent.store ? p.onOpenAgent(agent.name) : fold(agent.name)),
          },
        )}
        {open && (
          <div className="grows">
            {line.map((r, i) => row(r, "spine", branches.length === 0 && i === line.length - 1))}
            {branches.map((b, i) => branch(b, i === branches.length - 1))}
            {agent.repositories.length > 0 && <Repositories list={agent.repositories} offers={p.offers} onOpen={p.onRepository} onOffer={p.onOffer} />}
          </div>
        )}
      </section>
    );
  };

  /** A group at the foot that is of no Agent, so it has no spine. */
  const folders = ({ folders: { rows, count } }: TreeView): ReactNode =>
    rows.length > 0 && (
      <section className={words("ag-group folders", folded.has(foldersGroup) ? "folded" : "open")} aria-label="Folders: the sessions that no Agent owns">
        {header(foldersGroup, "Folders", !folded.has(foldersGroup), count, null, null, { onClick: () => fold(foldersGroup) })}
        {!folded.has(foldersGroup) && <div className="grows">{rows.map((r) => row(r, "spine", false))}</div>}
      </section>
    );

  return (
    <ViewFrame
      view="agents"
      frame={frame}
      className="agents-tool"
      acts={
        keys.length > 0 && (
          <button className="icon-btn" type="button" title={allFolded ? "Open every group" : "Fold every group"} onClick={() => p.onFolded(new Set(allFolded ? [] : keys))}>
            {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
            <span className="visually-hidden">{allFolded ? "Open every group" : "Fold every group"}</span>
          </button>
        )
      }
    >
      <div className="scroll atree" ref={root} onMouseDown={keepFocus} onKeyDown={onKeyDown} {...card.handlers}>
        <PlaceRows place={p.place} forYou={p.forYou} onPlace={p.onPlace} />
        {!view && !p.error && <Skeleton />}
        {p.error && <p className="gfault">The Agents cannot be read: {p.error}</p>}
        {view && view.groups.length === 0 && (
          <div className="empty-state">
            <strong>kalfa has no Agents.</strong>
            <span>The tree groups the sessions by the Agent they work for. The Projects view lists your Projects.</span>
            <button className="btn" type="button" onClick={p.onProjects}>
              Open Projects
            </button>
          </div>
        )}
        {keys.length > 0 && (
          <div className="ag-groups">
            {view?.groups.map(group)}
            {view && folders(view)}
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
        {shown && <TreeCard id={cardId} of={shown} at={card.at!.row} core={p.core} tree={tree} live={live} results={results} home={p.home} />}
      </div>
    </ViewFrame>
  );
}

/** A prompt waits in the session until the Operator sends or clears their text, or closes a menu. */
const isStuck = (s: Session) => !!heldOf(s)?.yours;
const stuck = <span className="end held">prompt waits</span>;
/** A thread waits for the Operator's release. */
const held = <span className="end held">waits</span>;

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

/** The repositories of an Agent on one line, each a way into the code room, or to its offer when it is no Project here. */
function Repositories({ list, offers, onOpen, onOffer }: OfferLineProps & { list: TreeRepository[]; onOpen(project: string): void }) {
  const [all, setAll] = useState(false);
  const { named, more } = footOf(list, all);
  return (
    <div className="grepos">
      <FolderGit2 />
      <span className="rps">
        {named.map((r) => {
          const offered = !r.project && offers.some((o) => o.key === r.key);
          return (
            <button
              key={r.key}
              className={offered ? "rp offered" : "rp"}
              type="button"
              data-nav
              disabled={!r.project && !offered}
              title={r.project ? `Open ${r.project} in the code room` : offered ? `${r.key} is not here: add or clone it` : `${r.key} is not a Project in booster`}
              onClick={() => (r.project ? onOpen(r.project) : onOffer(r.key))}
            >
              {repositoryName(r)}
            </button>
          );
        })}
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
