import { ChevronsDownUp, ChevronsUpDown, RotateCw, Search } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { allOpen, overviewOf, cardOf, flipped, flippedAll, isEmpty, readAgo, type CardOf } from "./overview";
import { OverviewCard } from "./OverviewCard";
import { OverviewHeads, OverviewRows } from "./OverviewRows";
import { useNow } from "./clock";
import type { AgentsTree, Overview, Core } from "./core";
import type { Group } from "./model";
import { runIn } from "./motion";
import type { Point } from "./popup";
import { Skeleton } from "./Skeleton";

/** How often an open Overview is read again; the core reads kalfa at most as often. */
const readEvery = 60_000;

interface Props {
  core: Core;
  /** The Projects in the rail's order, then Folders; none before the first feed. */
  groups: Group[] | null;
  /** The Agents tree, which says which session works on which Task. */
  tree: AgentsTree | null;
  /** The group the Operator came from. */
  current: string;
  /** What kalfa told last, which the window keeps while the Overview is away, so that it opens with that and not empty. */
  last: MutableRefObject<Overview | null>;
  /** The open rows and lists, which the window keeps too. */
  unfolded: ReadonlySet<string>;
  onUnfolded(next: ReadonlySet<string>): void;
  onShow(session: string): void;
  onOpen(group: string): void;
  /** Starts a session in a group, in the given folder. */
  onStart(group: string, dir: string): void;
  /** kalfa was read again, so the tree is to be asked for too. */
  onReadAgain(): void;
}

/**
 * The Overview of every Project, the big picture of the work: a row per Project
 * with what was done, what is under way and what comes next. The sessions and
 * the threads are in the Agents tree, and the Operator's notes in Notes.
 */
export function OverviewPage(p: Props) {
  const { core, tree, current, last, unfolded, onUnfolded, onReadAgain } = p;
  const [overview, setOverview] = useState(last.current);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [query, setQuery] = useState("");
  const [card, setCard] = useState<{ of: CardOf; at: Point } | null>(null);
  /** The line whose card shows, which gets the keys back. */
  const opener = useRef<HTMLElement | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const now = useNow(60_000);

  const read = useCallback(
    (refresh: boolean) => {
      setReading(true);
      core
        .overview(refresh)
        .then(
          (b) => {
            last.current = b;
            setOverview(b);
            setError("");
            if (refresh) onReadAgain();
          },
          (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
        )
        .finally(() => setReading(false));
    },
    [core, last, onReadAgain],
  );

  useEffect(() => {
    read(false);
    const t = setInterval(() => read(false), readEvery);
    return () => clearInterval(t);
  }, [read]);

  // The light runs into the bars of the Plans when they come, and once only: a filter or an open row draws them again.
  const isRead = overview !== null;
  useLayoutEffect(() => {
    if (isRead) table.current!.querySelectorAll(".overview-meter > i").forEach(runIn);
  }, [isRead]);

  const groups = useMemo(() => p.groups ?? [], [p.groups]);
  const live = useMemo(() => groups.flatMap((g) => g.sessions), [groups]);
  const view = useMemo(() => overviewOf(overview, groups, tree, current, now, query), [overview, groups, tree, current, now, query]);
  const shownCard = card && cardOf(overview, card.of, tree, live, now);
  const filter = query.trim();
  const everyOpen = allOpen(view, unfolded);

  const closeCard = () => {
    setCard(null);
    opener.current?.focus({ preventScroll: true });
  };

  return (
    <section className="overview" aria-label="The Overview of every Project">
      <div className="bar-row">
        <label className="filter">
          <Search />
          <span className="visually-hidden">Filter the Overview</span>
          <input type="text" value={query} placeholder="Type to filter the Overview" autoComplete="off" spellCheck={false} onChange={(ev) => setQuery(ev.target.value)} />
        </label>
        {overview && <ReadAgo overview={overview} />}
        <button className="btn" type="button" aria-pressed={everyOpen} disabled={filter !== "" || view.rows.length === 0} title="Show all of every Project, or fold them again" onClick={() => onUnfolded(flippedAll(view, unfolded))}>
          {everyOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
          <span className="label">Open or fold all</span>
        </button>
        <button className="btn" type="button" disabled={reading} title="Read kalfa again, past the core's minute" onClick={() => read(true)}>
          <RotateCw />
          {reading ? "Reading…" : "Read again"}
        </button>
      </div>
      {error && <p className="banner">The Overview cannot be read: {error}</p>}
      <div className="overview-table" ref={table}>
        {overview && !isEmpty(view) && <OverviewHeads view={view} />}
        <div className="overview-scroll">
          {overview === null && !error && <Skeleton rows={8} />}
          {overview && !isEmpty(view) && (
            <OverviewRows
              view={view}
              filtered={filter !== ""}
              unfolded={unfolded}
              onFlip={(key) => onUnfolded(flipped(unfolded, key))}
              onProject={p.onOpen}
              onCard={(of, from) => {
                const box = from.getBoundingClientRect();
                opener.current = from;
                setCard({ of, at: { x: box.left, y: box.bottom + 4 } });
              }}
            />
          )}
          {overview && isEmpty(view) && !filter && (
            <div className="empty-state whole">
              <strong>The Overview is empty.</strong>
              <span>kalfa’s Tasks, Plans and deferred items of each Project show here.</span>
            </div>
          )}
          {overview && isEmpty(view) && filter && <p className="overview-quiet">Nothing on the Overview names “{filter}”.</p>}
        </div>
      </div>
      {card && shownCard && (
        <OverviewCard
          card={shownCard}
          at={card.at}
          onDismiss={closeCard}
          onSession={p.onShow}
          onStart={(dir) => {
            setCard(null);
            p.onStart(card.of.project, dir);
          }}
        />
      )}
    </section>
  );
}

/** Counts on by itself, so that the rows are not drawn again with it. */
function ReadAgo({ overview }: { overview: Overview }) {
  return <span className="hint">Read from kalfa {readAgo(overview, useNow(5000))}</span>;
}
