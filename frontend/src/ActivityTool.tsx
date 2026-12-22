import { Check, CircleCheck, Route, SquarePlus, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { activityOf, filters, narrowed, type Filter, type Line } from "./activity";
import { useToday } from "./clock";
import type { AgentsTree, Session } from "./core";
import { keepFocus } from "./input";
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

const icons: Record<Exclude<Line["kind"], "waiting">, LucideIcon> = { start: SquarePlus, section: Check, task: CircleCheck, thread: Route };

/**
 * The Activity feed: what the selected Agent's sessions did, a line each, the
 * newest first, with what waits for the Operator on top until it is answered.
 * A click on a line opens its session and leaves the keys where they are.
 */
export function ActivityTool({ frame, tree, error, agent, project, members, live, home, onSession }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const today = useToday();
  const all = useMemo(() => activityOf(tree, agent, members, live, home, today, project), [tree, agent, members, live, home, today, project]);
  const { waiting, days } = narrowed(all, filter);

  const line = (l: Line) => {
    const Icon = l.kind === "waiting" ? null : icons[l.kind];
    return (
      <button
        key={l.key}
        className={l.kind === "waiting" ? "happening waits" : "happening"}
        type="button"
        disabled={!l.session}
        title={[l.what ?? l.code, l.more, !l.session && "Its session ended"].filter(Boolean).join("\n")}
        onClick={() => l.session && onSession(l.session)}
      >
        <time>{l.time}</time>
        <span className="mark">{Icon ? <Icon /> : <StateMark state="waiting" bare />}</span>
        <span className="says">
          <b>{l.who}</b> {l.words} {l.what && <span className="about">{l.what}</span>}
          {l.code && <code>{l.code}</code>}
        </span>
      </button>
    );
  };

  return (
    <ViewFrame view="activity" of={agent ?? project ?? "Folders"} frame={frame} className="activity-tool">
      <div className="narrow-by" role="group" aria-label="Show" onMouseDown={keepFocus}>
        {filters.map((f) => (
          <button key={f.id} type="button" aria-pressed={f.id === filter} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="scroll" onMouseDown={keepFocus}>
        {waiting.length > 0 && (
          <section aria-label="Waits for you">
            <h3 className="yours">Waits for you</h3>
            {waiting.map(line)}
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
