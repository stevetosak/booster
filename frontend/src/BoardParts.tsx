import { Archive, ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { aboutColumn, archiveGroup, archiveShelves, doneGroups, inboxGroups, inColumn, isFiltered, isOpen, projectsOf, rowKey, shelfGroup, topicGroup, type BoardState, type CardGroup } from "./board";
import { fitting } from "./boardNav";
import { cardAge, columns, sessionOf } from "./cards";
import { CardTile, tileProps, type TileOf } from "./CardTile";
import type { Card, Column } from "./core";
import { keyOf } from "./keys";
import { NameField } from "./NameField";
import { plural } from "./overview";
import type { Point } from "./popup";
import { ProjectMark } from "./ProjectMark";
import type { BoardWays } from "./useBoard";

/** What the columns are drawn from. */
export interface BoardOf extends TileOf {
  board: BoardWays;
}

/* The Projects' chips ---------------------------------------------------------------------------------------------- */

/** One chip per Project with a card that is not done, on one line; those that do not fit go behind one button. */
export function Chips({ all, each, project, onChoose, onRest }: { all: number; each: readonly { project: string; count: number }[]; project: string; onChoose(project: string): void; onRest(projects: readonly string[], at: Point): void }) {
  const line = useRef<HTMLDivElement>(null);
  const rest = useRef<HTMLButtonElement>(null);
  /** The chips that fit; null while they are measured. */
  const [shown, setShown] = useState<ReadonlySet<number> | null>(null);
  const names = each.map((c) => `${c.project} ${c.count}`).join("\n");
  const pressed = each.findIndex((c) => c.project === project);
  useLayoutEffect(() => setShown(null), [names, pressed]);
  useLayoutEffect(() => {
    const el = line.current;
    if (!el) return;
    let width = el.clientWidth;
    const o = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      setShown(null);
    });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (shown || !line.current || !rest.current) return;
    const chips = [...line.current.querySelectorAll<HTMLElement>("[data-chip]")];
    const gap = parseFloat(getComputedStyle(line.current).columnGap) || 0;
    const [first, ...widths] = chips.map((c) => c.offsetWidth);
    setShown(fitting(widths, gap, line.current.clientWidth - first - gap, rest.current.offsetWidth, pressed));
    // names too: the first card of an empty Board finds nothing measured yet, so shown does not change with it.
  }, [shown, names, pressed]);
  const hidden = shown ? each.filter((_, i) => !shown.has(i)).map((c) => c.project) : [];
  if (all === 0) return <div className="board-chips" ref={line} />;
  return (
    <div className="board-chips" role="group" aria-label="Show the cards of" ref={line}>
      <button type="button" data-chip aria-pressed={project === ""} onClick={() => onChoose("")}>
        All <span className="count">{all}</span>
      </button>
      {each.map((c, i) => (
        <button key={c.project} type="button" data-chip aria-pressed={c.project === project} hidden={!!shown && !shown.has(i)} onClick={() => onChoose(c.project === project ? "" : c.project)}>
          <ProjectMark project={c.project} named />
          {c.project} <span className="count">{c.count}</span>
        </button>
      ))}
      <button
        ref={rest}
        type="button"
        className="board-rest-chip"
        hidden={!!shown && hidden.length === 0}
        aria-haspopup="dialog"
        onClick={(ev) => {
          const r = ev.currentTarget.getBoundingClientRect();
          onRest(hidden, { x: r.left, y: r.bottom + 4 });
        }}
      >
        {hidden.length || 10} more <ChevronDown />
      </button>
    </div>
  );
}

/* The columns ------------------------------------------------------------------------------------------------------ */

const infoOf = (id: Column) => columns.find((c) => c.id === id)!;

function Head({ id, list, of, onNew }: { id: Column; list: readonly Card[]; of: BoardOf; onNew?(): void }) {
  const working = id === "work" ? list.filter((c) => sessionOf(c, of.sessions)?.status?.state === "working").length : 0;
  return (
    <header className="board-head">
      <h3>
        {infoOf(id).title}
        {list.length > 0 && <span className="n">{list.length}</span>}
      </h3>
      {onNew && (
        <button className="icon-btn" type="button" title={`Write a note (${keyOf("note")})`} onClick={onNew}>
          <Plus />
          <span className="visually-hidden">Write a note</span>
        </button>
      )}
      <span className="sub">{aboutColumn(of.board.source, id, list, working, of.now) || "\u00a0"}</span>
    </header>
  );
}

const None = ({ id, state }: { id: Column; state: BoardState }) => <p className="board-none">{isFiltered(state) ? "No card names it." : infoOf(id).fills}</p>;

/** Ready, In work or For you: its cards from top to foot. */
export function PlainColumn({ id, of }: { id: "ready" | "work" | "you"; of: BoardOf }) {
  const { state, source } = of.board;
  const list = inColumn(source, id, state);
  return (
    <section className={`board-col ${id}`} data-column={id} aria-label={infoOf(id).title}>
      <Head id={id} list={list} of={of} />
      <div className="board-list" role="list" aria-label={infoOf(id).title}>
        {list.length === 0 && <None id={id} state={state} />}
        {list.map((c, i) => (
          <CardTile key={c.id} {...tileProps(c, of, id === "ready" ? i + 1 : undefined)} />
        ))}
      </div>
    </section>
  );
}

/** Inbox: each group as one row that opens in place, with the cards that stand alone among them. */
export function InboxColumn({ of, onNew }: { of: BoardOf; onNew(): void }) {
  const { state, source, change } = of.board;
  const list = useRef<HTMLDivElement>(null);
  const groups = inboxGroups(source, state, of.now);
  // With a filter the groups with a hit are open only where Inbox then needs no scroll.
  const tries = isFiltered(state) && state.hitsFit && state.flipped.length === 0;
  useLayoutEffect(() => {
    const el = list.current;
    if (tries && el && el.scrollHeight > el.clientHeight + 1) change({ do: "overflow" });
  });
  const settled = !isFiltered(state) && groups.length > 0 && groups.every((g) => g.kind === "later");
  return (
    <section className="board-col inbox" data-column="inbox" aria-label="Inbox">
      <Head id="inbox" list={inColumn(source, "inbox", state)} of={of} onNew={onNew} />
      <div className="board-list" role="list" aria-label="Inbox" ref={list}>
        {groups.length === 0 && <None id="inbox" state={state} />}
        {settled && <p className="board-none">Nothing to sort, and nothing to choose from. A new note lands here, and an agent finds its topic some minutes later.</p>}
        {groups.map((g) => (g.kind === "alone" ? <CardTile key={g.id} {...tileProps(g.cards[0], of)} /> : <Group key={g.id} g={g} of={of} />))}
      </div>
    </section>
  );
}

const rowTips: Record<CardGroup["kind"], (g: CardGroup) => string | undefined> = {
  topic: (g) => (g.yours ? "You gave it this name, so the agent keeps it" : "A topic that the agent made; rename it with F2, and the agent keeps your name"),
  new: () => "What you wrote since the last sort. An agent sorts it some minutes after your last note, and starts nothing",
  close: () => "An agent found that these are done already. They close when you say so",
  later: () => "Not for now: an agent puts a card here only where its words or the Project’s Plan say so",
  days: () => undefined,
  alone: () => undefined,
};

/** A group as one row, and its cards under it while it is open. */
function Group({ g, of }: { g: CardGroup; of: BoardOf }) {
  const { state } = of.board;
  const takes = g.kind === "topic" || g.kind === "later";
  const end =
    g.kind === "close" ? (
      <button className="board-close" type="button" tabIndex={-1} data-do="confirmAll" title="Yes to each: they go to the archive, with your words">
        {g.cards.length < g.all ? `Close ${g.cards.length}` : "Close all"}
      </button>
    ) : g.kind === "new" && !of.board.source.sort.running ? (
      <button className="board-close" type="button" tabIndex={-1} data-do="sort" title="An agent sorts them into topics now, and starts nothing">
        Sort now
      </button>
    ) : g.kind === "topic" ? (
      <span className="board-side">
        {!state.project && <Marks projects={projectsOf(g.cards)} />}
        <span className="board-age">{cardAge(new Date(g.newest).toISOString(), of.now)}</span>
      </span>
    ) : null;
  return (
    <Fold id={g.id} kind={g.kind} name={g.name} count={g.cards.length < g.all ? `${g.cards.length} of ${g.all}` : String(g.all)} about={g.about} tip={rowTips[g.kind](g)} end={end} of={of} open={isOpen(g.id, state)} drop={takes ? (g.topic ? topicGroup(g.topic) : "later") : undefined}>
      <div className="board-in" role="list" aria-label={g.name}>
        {g.cards.map((c) => (
          <CardTile key={c.id} {...tileProps(c, of)} />
        ))}
      </div>
    </Fold>
  );
}

/** The marks of several Projects: the first two, and how many more. */
function Marks({ projects }: { projects: readonly string[] }) {
  return (
    <span className="board-marks">
      {projects.slice(0, 2).map((p) => (
        <ProjectMark key={p} project={p} />
      ))}
      {projects.length > 2 && (
        <span className="board-age" title={projects.slice(2).join(", ")}>
          +{projects.length - 2}
        </span>
      )}
    </span>
  );
}

interface FoldProps {
  id: string;
  kind: string;
  name: string;
  count: string;
  about?: string;
  tip?: string;
  /** What stands at the right end of the row. */
  end?: ReactNode;
  /** What stands before the name. */
  mark?: ReactNode;
  of: BoardOf;
  open: boolean;
  /** The group that a card dropped on it goes to. */
  drop?: string;
  children: ReactNode;
}

/** A row that opens in place; its children are drawn only while it is open. */
function Fold({ id, kind, name, count, about, tip, end, mark, of, open, drop, children }: FoldProps) {
  const { renames, rename } = of.board;
  const key = rowKey(id);
  const naming = renames === id;
  return (
    <section className={["board-group", kind, open && "open"].filter(Boolean).join(" ")} aria-label={name} {...(drop ? { "data-drop-group": drop } : {})}>
      <div
        className={of.landed.has(id) ? "board-row landed" : "board-row"}
        role="button"
        aria-expanded={open}
        aria-label={naming ? undefined : [name, count && `${count} ${count === "1" ? "card" : "cards"}`, about].filter(Boolean).join(", ")}
        tabIndex={of.at === key ? 0 : -1}
        title={tip}
        data-key={key}
        data-group={id}
      >
        <ChevronRight />
        <div className="board-text">
          <p className="board-gname">
            {mark}
            {naming ? <NameField shown={name} label="The topic’s name" onEnd={rename} /> : <b>{name}</b>}
            <span className="n">{count}</span>
          </p>
          {about && <p className="board-about">{about}</p>}
        </div>
        {end}
      </div>
      {open && children}
    </section>
  );
}

/** Done: what was closed today, this week and last week, and the archive at the foot. */
export function DoneColumn({ of }: { of: BoardOf }) {
  const { state, source, archive } = of.board;
  const groups = doneGroups(source, state, of.now);
  const list = inColumn(source, "done", state);
  const open = isOpen(archiveGroup, state);
  return (
    <section className="board-col done" data-column="done" aria-label="Done">
      <Head id="done" list={list} of={of} />
      <div className="board-list" role="list" aria-label="Done">
        {groups.length === 0 && <None id="done" state={state} />}
        {groups.map((g) => (
          <Group key={g.id} g={g} of={of} />
        ))}
        <Fold id={archiveGroup} kind="archive" name="Archive" mark={<Archive />} count={open && archive ? String(archive.length) : ""} tip="The cards that left Done, by Project and topic; put one back from its menu" of={of} open={open}>
          <ArchiveList of={of} />
        </Fold>
      </div>
    </section>
  );
}

/** The archive by Project, and each Project's cards under their topics. With a filter or one Project, all that it finds is open. */
function ArchiveList({ of }: { of: BoardOf }) {
  const { state, source, archive } = of.board;
  if (!archive) return <p className="board-none">Reading the archive…</p>;
  const shelves = archiveShelves(archive, state, source.topics);
  if (shelves.length === 0) return <p className="board-none">{isFiltered(state) ? "No card of the archive names it." : "A card comes here fourteen days after it was closed."}</p>;
  const narrowed = isFiltered(state);
  return (
    <div className="board-shelves">
      {shelves.map((s) => (
        <Fold key={s.project} id={shelfGroup(s.project)} kind="shelf" name={s.project} mark={<ProjectMark project={s.project} named />} count={String(s.count)} of={of} open={narrowed || state.shelf === s.project}>
          {s.topics.map((t) => (
            <div key={t.name} className="board-in" role="list" aria-label={t.name}>
              <h4 role="presentation">{t.name}</h4>
              <Some cards={t.cards} of={of} />
            </div>
          ))}
        </Fold>
      ))}
    </div>
  );
}

/** How many cards of one topic the archive shows at once. */
const shelfStep = 30;

/** The first cards of a long list, and a button for more. */
function Some({ cards, of }: { cards: readonly Card[]; of: BoardOf }) {
  const [most, setMost] = useState(shelfStep);
  const more = useCallback(() => setMost((n) => n + shelfStep), []);
  return (
    <>
      {cards.slice(0, most).map((c) => (
        <CardTile key={c.id} {...tileProps(c, of)} />
      ))}
      {cards.length > most && (
        <button className="more" type="button" onClick={more}>
          {plural(cards.length - most, "more card", "more cards")}
        </button>
      )}
    </>
  );
}
