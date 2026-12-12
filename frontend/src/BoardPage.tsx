import { ChevronsDownUp, ChevronsUpDown, RotateCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { allOpen, boardView, cardOf, flipped, flippedAll, isEmpty, readAgo, type CardOf } from "./board";
import { BoardCard } from "./BoardCard";
import { BoardRows } from "./BoardRows";
import { useNow } from "./clock";
import type { AgentsTree, Board, Core, Note } from "./core";
import type { Group } from "./model";
import { NotesPane } from "./NotesPane";
import type { Point } from "./popup";
import { Skeleton } from "./Skeleton";

/** How often an open Board is read again; the core reads kalfa at most as often. */
const readEvery = 60_000;

interface Props {
  core: Core;
  /** The Projects in the rail's order, then Folders; none before the first feed. */
  groups: Group[] | null;
  /** The Agents tree, which says which session works on which Task. */
  tree: AgentsTree | null;
  /** The group the Operator came from. */
  current: string;
  /** The open rows and lists, which the window keeps while the Board is away. */
  unfolded: ReadonlySet<string>;
  onUnfolded(next: ReadonlySet<string>): void;
  notes: Note[] | null;
  /** The Notes pane is open; it folds to a strip. */
  notesOpen: boolean;
  onNotesToggle(): void;
  onShow(session: string): void;
  onOpen(group: string): void;
  /** Starts a session in a group, in the given folder. */
  onStart(group: string, dir: string): void;
  /** kalfa was read again, so the tree is to be asked for too. */
  onReadAgain(): void;
  onNewNote(): void;
  onEditNote(note: string): void;
  onSendNote(note: string): void;
  onStartNote(note: Note): void;
}

/**
 * The Board of every Project, the big picture of the work: a row per Project
 * with what was done, what is under way and what comes next; the Operator's
 * notes in a pane beside it. The sessions and the threads are in the Agents tree.
 */
export function BoardPage(p: Props) {
  const { core, tree, current, unfolded, onUnfolded, onReadAgain } = p;
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [query, setQuery] = useState("");
  const [card, setCard] = useState<{ of: CardOf; at: Point } | null>(null);
  /** The line whose card shows, which gets the keys back. */
  const opener = useRef<HTMLElement | null>(null);
  const now = useNow(60_000);

  const read = useCallback(
    (refresh: boolean) => {
      setReading(true);
      core
        .board(refresh)
        .then(
          (b) => {
            setBoard(b);
            setError("");
            if (refresh) onReadAgain();
          },
          (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
        )
        .finally(() => setReading(false));
    },
    [core, onReadAgain],
  );

  useEffect(() => {
    read(false);
    const t = setInterval(() => read(false), readEvery);
    return () => clearInterval(t);
  }, [read]);

  const groups = useMemo(() => p.groups ?? [], [p.groups]);
  const live = useMemo(() => groups.flatMap((g) => g.sessions), [groups]);
  const view = useMemo(() => boardView(board, groups, tree, current, now, query), [board, groups, tree, current, now, query]);
  const shownCard = card && cardOf(board, card.of, tree, live, now);
  const projects = groups.flatMap((g) => (g.project ? [g.project] : []));
  const ordered = [...projects.filter((x) => x.name === current), ...projects.filter((x) => x.name !== current)];
  const filter = query.trim();
  const everyOpen = allOpen(view, unfolded);

  const closeCard = () => {
    setCard(null);
    opener.current?.focus({ preventScroll: true });
  };

  return (
    <section className="allboard" aria-label="The Board of every Project">
      <div className="bar-row">
        <label className="filter">
          <Search />
          <span className="visually-hidden">Filter the Board</span>
          <input type="text" value={query} placeholder="Type to filter the Board" autoComplete="off" spellCheck={false} onChange={(ev) => setQuery(ev.target.value)} />
        </label>
        {board && <ReadAgo board={board} />}
        <button className="btn" type="button" aria-pressed={everyOpen} disabled={filter !== "" || view.rows.length === 0} title="Show all of every Project, or fold them again" onClick={() => onUnfolded(flippedAll(view, unfolded))}>
          {everyOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
          <span className="label">Open or fold all</span>
        </button>
        <button className="btn" type="button" disabled={reading} title="Read kalfa again, past the core's minute" onClick={() => read(true)}>
          <RotateCw />
          {reading ? "Reading…" : "Read again"}
        </button>
      </div>
      {error && <p className="banner">The Board cannot be read: {error}</p>}
      <div className="bsplit">
        <div className="bscroll">
          {board === null && !error && <Skeleton rows={8} />}
          {board && !isEmpty(view) && (
            <BoardRows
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
          {board && isEmpty(view) && !filter && (
            <div className="empty-state whole">
              <strong>The Board is empty.</strong>
              <span>kalfa’s Tasks, Plans and deferred items of each Project show here.</span>
            </div>
          )}
          {board && isEmpty(view) && filter && <p className="board-quiet">Nothing on the Board names “{filter}”.</p>}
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
      {card && shownCard && (
        <BoardCard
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
function ReadAgo({ board }: { board: Board }) {
  return <span className="hint">Read from kalfa {readAgo(board, useNow(5000))}</span>;
}
