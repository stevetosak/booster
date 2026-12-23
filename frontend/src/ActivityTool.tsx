import { ArrowUpRight, Check, CornerDownRight, Flag, ListFilter, Play, Workflow, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { activityOf, filters, narrowed, type Activity, type Filter, type Line, type Sign } from "./activity";
import { useToday } from "./clock";
import type { AgentsTree, Session } from "./core";
import { keepFocus } from "./input";
import { Leaves } from "./Leaves";
import { growIn } from "./motion";
import { Menu, type Point } from "./popup";
import { Skeleton } from "./Skeleton";
import { ViewFrame, type FrameOf } from "./Slots";
import { StateMark } from "./StateMark";

interface Props {
  frame: FrameOf;
  /** The core's tree, which holds the events; none before its first answer. */
  tree: AgentsTree | null;
  /** Why the core gave none. */
  error: string;
  /** The Agent whose sessions it follows; none for a Project that no Agent owns, and for Folders. */
  agent?: string;
  /** That Project. */
  project?: string;
  /** The sessions whose questions stand on top. */
  members: Session[];
  live: Session[];
  home: string;
  onSession(id: string): void;
}

const signs: Record<Sign, LucideIcon> = { start: Play, lead: Workflow, section: Flag, task: Check, sent: ArrowUpRight, got: CornerDownRight };

/**
 * The Activity feed: what the selected Agent's sessions did, a line each, the
 * newest first, with what waits for the Operator on top as a card until it is
 * answered. A click on one opens its session and leaves the keys where they are.
 */
export function ActivityTool({ frame, tree, error, agent, project, members, live, home, onSession }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const today = useToday();
  const all = useMemo(() => activityOf(tree, agent, members, live, home, today, project), [tree, agent, members, live, home, today, project]);
  const { waiting, days } = narrowed(all, filter);
  const of = agent ?? project ?? "Folders";
  const list = useRef<HTMLDivElement>(null);
  useArrivals(list, tree && all, of);

  const line = (l: Line) => {
    const Icon = l.sign && signs[l.sign];
    return (
      <button
        key={l.key}
        className={Icon ? "happening" : "happening waits"}
        type="button"
        data-key={l.key}
        data-sign={l.sign}
        disabled={!l.session}
        title={l.tip}
        onClick={() => l.session && onSession(l.session)}
      >
        {Icon ? <Icon /> : <StateMark state="waiting" bare />}
        <span className="says name-first">
          <b>{l.title}</b> {l.by && <span className="by">{l.by}</span>}
          {l.code && <code>{l.code}</code>}
        </span>
        <time>{l.time}</time>
      </button>
    );
  };

  return (
    <ViewFrame view="activity" of={filter === "all" ? of : `${of}, ${filters.find((f) => f.id === filter)!.label}`} frame={frame} className="activity-tool" acts={<Narrow by={filter} onBy={setFilter} />}>
      {/* Another Agent has a list of its own, so nothing of the last one leaves it with a movement. */}
      <div key={of} className="scroll" ref={list} onMouseDown={keepFocus}>
        {waiting.length > 0 && (
          <section className="asking" aria-label="Waits for you">
            {waiting.map((l) => (
              <Leaves key={l.key}>{line(l)}</Leaves>
            ))}
          </section>
        )}
        {days.map((d) => (
          <section key={d.name} aria-label={d.name}>
            <h3>{d.name}</h3>
            {d.lines.map(line)}
          </section>
        ))}
        {!tree && !error && <Skeleton />}
        {error && <p className="unread">The activity cannot be read: {error}</p>}
        {tree && waiting.length + days.length === 0 && (
          <div className="empty-state">
            {filter === "all" ? (
              <>
                <strong>Nothing in the last 14 days.</strong>
                <span>A started session, a closed Section or Task and a request’s move come up here.</span>
              </>
            ) : (
              <span>{filter === "waiting" ? "Nothing waits for you." : "Nothing of this kind in the last 14 days."}</span>
            )}
          </div>
        )}
      </div>
    </ViewFrame>
  );
}

/** The button that narrows the feed, with its menu. It gives the keys back to what had them. */
function Narrow({ by, onBy }: { by: Filter; onBy(f: Filter): void }) {
  const [at, setAt] = useState<Point | null>(null);
  const had = useRef<Element | null>(null);
  const close = () => {
    setAt(null);
    if (had.current instanceof HTMLElement) had.current.focus();
  };
  return (
    <>
      <button
        className="icon-btn"
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        aria-pressed={by !== "all"}
        title={`Show: ${filters.find((f) => f.id === by)!.label}`}
        onClick={(ev) => {
          had.current = document.activeElement;
          const r = ev.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <ListFilter />
        <span className="visually-hidden">What Activity shows</span>
      </button>
      {at &&
        createPortal(
          <Menu
            label="What Activity shows"
            at={at}
            items={filters.map((f) => ({
              label: f.label,
              checked: f.id === by,
              run() {
                onBy(f.id);
                close();
              },
            }))}
            onDismiss={close}
          />,
          document.getElementById("root")!,
        )}
    </>
  );
}

/** More than this at once is no news: the events were read again after a fault. */
const mostArrivals = 6;

/** Opens the place of each line that came since the last drawing. What the feed of an Agent shows at first is no news. */
function useArrivals(list: RefObject<HTMLElement>, all: Activity | null, of: string): void {
  const was = useRef<{ of: string; keys: ReadonlySet<string> } | null>(null);
  useLayoutEffect(() => {
    if (!all) return;
    const keys = [...all.waiting, ...all.days.flatMap((d) => d.lines)].map((l) => l.key);
    const last = was.current;
    was.current = { of, keys: new Set(keys) };
    const fresh = last?.of === of ? keys.filter((k) => !last.keys.has(k)) : [];
    if (fresh.length > mostArrivals) return;
    for (const key of fresh) {
      const el = list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
      if (el) growIn(el);
    }
  }, [list, all, of]);
}
