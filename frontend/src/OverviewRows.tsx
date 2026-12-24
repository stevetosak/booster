import { Check, ChevronDown, ChevronRight, UserRound } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { deferredKey, doneDays, doneKey, doneLines, hiddenPlans, linesOf, newDays, plural, quietText, rowKey, type OverviewView, type CardOf, type Line, type OpenTask, type Row } from "./overview";
import type { OverviewDeferred, OverviewTask } from "./core";
import { StateMark } from "./StateMark";
import { Tile } from "./Tile";

interface Props {
  view: OverviewView;
  /** A filter shows what it found, with nothing folded. */
  filtered: boolean;
  /** The keys of the rows and the lists that are open. */
  unfolded: ReadonlySet<string>;
  onFlip(key: string): void;
  onProject(name: string): void;
  /** Opens a Task's card, under the line that was clicked. */
  onCard(of: CardOf, from: HTMLElement): void;
}

const words = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");
/** A value of a style's own property. */
const own = (name: string, value: string | number) => ({ [name]: value }) as CSSProperties;

/** The headings of the Overview's columns, which stay above the rows. */
export function OverviewHeads({ view }: { view: OverviewView }) {
  const { done, plans, tasks, later, deferred } = view.totals;
  return (
    <div className="overview-cols overview-heads">
      <div className="overview-head name" />
      <Head of="done" title="Done" note={`${plural(done, "Task", "Tasks")} since ${view.days[0]}`} />
      <Head of="now" title="Now" note={`${plural(plans, "Plan", "Plans")} under way, ${plural(tasks, "open Task", "open Tasks")}`} />
      <Head of="next" title="Next" note={`${plural(later, "Plan", "Plans")} not begun, ${deferred} deferred`} />
    </div>
  );
}

/**
 * The Overview's rows, with time from left to right: what each Project did in the
 * last days, what is under way, and what comes next. What is under way is lit:
 * each Plan is a bar of light, filled as far as the Plan is.
 */
export function OverviewRows(p: Props) {
  const { view } = p;
  return (
    <>
      {view.rows.map((r) => (
        <ProjectRow key={r.project.name} row={r} {...p} />
      ))}
      <PersonalRow {...p} />
      {view.quiet.length > 0 && <p className="overview-quiet">{quietText(view.quiet)}</p>}
    </>
  );
}

function Head({ of, title, note }: { of: string; title: string; note: string }) {
  return (
    <div className={`overview-head ${of}`}>
      <h3>{title}</h3>
      <span>{note}</span>
    </div>
  );
}

function ProjectRow({ row, view, filtered, unfolded, onFlip, onProject, onCard }: { row: Row } & Props) {
  const { name } = row.project;
  const open = filtered || unfolded.has(rowKey(name));
  const flip = () => onFlip(rowKey(name));
  const card = (task: OverviewTask) => (from: HTMLElement) => onCard({ project: name, record: task.record }, from);
  const lines = linesOf(row, open);
  const hidden = open ? null : hiddenPlans(row);
  const rest = lines.length === 0 || hidden !== null || row.later.length + row.deferred.length > 0;
  const count = lines.length + (rest ? 1 : 0);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section className={words("overview-cols overview-row", open && "open")} style={own("--lines", count)} aria-label={name} aria-current={row.current}>
      <div className="overview-name">
        {filtered ? (
          <Tile name={name} project={name} />
        ) : (
          <button className="overview-fold" type="button" aria-expanded={open} title={`${open ? "Show less of" : "Show all of"} ${name}`} onClick={flip}>
            <Tile name={name} project={name} />
            <Chevron />
          </button>
        )}
        <div>
          <button type="button" title="Open the Project" onClick={() => onProject(name)}>
            {name}
          </button>
          {row.last && <span title="When a Task was last worked on">{row.last}</span>}
        </div>
      </div>
      <DoneCell row={row} view={view} open={open} all={filtered || unfolded.has(doneKey(name))} filtered={filtered} onMore={() => onFlip(doneKey(name))} onTask={card} />
      {lines.map((l, i) => (
        <Pair
          key={l.key}
          className={words(l.first && "first", l.under && "under", i === 0 && "start", i === count - 1 && "end")}
          now={<NowLine line={l} open={open} onCard={card} onFlip={filtered ? undefined : flip} />}
          next={
            l.step && (
              <p className={words("overview-step", l.under && "under")} title={l.tip}>
                {l.step}
              </p>
            )
          }
        />
      ))}
      {rest && (
        <Pair
          className={words("rest end", lines.length === 0 && "start")}
          now={
            lines.length === 0 ? (
              !filtered && <p className="overview-none">Nothing open</p>
            ) : (
              hidden && (
                <button className="overview-more" type="button" onClick={flip}>
                  {hidden.waits && <StateMark state="waiting" bare />}
                  {hidden.text}
                </button>
              )
            )
          }
          next={
            <>
              {row.later.length > 0 && (
                <p className="overview-later">
                  <span className="end-word">Not begun</span>
                  <span className="text">
                    {row.later.map((plan, i) => (
                      <span key={plan.path} title={plan.title}>
                        {i > 0 && ", "}
                        {plan.name}
                      </span>
                    ))}
                  </span>
                </p>
              )}
              <Deferred items={row.deferred} open={filtered || unfolded.has(deferredKey(name))} fixed={filtered} onFlip={() => onFlip(deferredKey(name))} />
            </>
          }
        />
      )}
      <Faults texts={row.faults} />
    </section>
  );
}

/** The personal deferred items stand in Next, as a row of no Project. */
function PersonalRow({ view, filtered, unfolded, onFlip }: Props) {
  const { deferred, faults } = view.personal;
  if (deferred.length + faults.length === 0) return null;
  return (
    <section className="overview-cols overview-row" style={own("--lines", 1)} aria-label="Personal">
      <div className="overview-name">
        <span className="tile">
          <UserRound />
        </span>
        <div>
          <strong>Personal</strong>
        </div>
      </div>
      <div className="overview-done" />
      <Pair
        className="rest start end"
        now={null}
        next={<Deferred items={deferred} open={filtered || unfolded.has(deferredKey())} fixed={filtered} onFlip={() => onFlip(deferredKey())} />}
      />
      <Faults texts={faults} />
    </section>
  );
}

/** A line of Now and, in the same line of the grid, what comes next of it. */
function Pair({ className, now, next }: { className: string; now: ReactNode; next: ReactNode }) {
  return (
    <>
      <div className={words("overview-now", className)}>{now}</div>
      <div className={words("overview-next", className)}>{next}</div>
    </>
  );
}

interface DoneProps {
  row: Row;
  view: OverviewView;
  open: boolean;
  all: boolean;
  filtered: boolean;
  onMore(): void;
  onTask(task: OverviewTask): (from: HTMLElement) => void;
}

/** The pace of the days, the Plans that ended, then the last closed Tasks with the day where it changes. */
function DoneCell({ row, view, open, all, filtered, onMore, onTask }: DoneProps) {
  const count = row.done.tasks.length;
  const { plans, tasks, more } = doneLines(row, open, all);
  const days = newDays(tasks);
  return (
    <div className="overview-done">
      {/* Where the window is narrow, Done has no column and so no heading over it. */}
      <h4>Done</h4>
      {count === 0 ? (
        !filtered && <p className="overview-none">Nothing since {view.days[0]}</p>
      ) : (
        <>
          <div className="overview-pace">
            <div role="img" aria-label={`${plural(count, "Task", "Tasks")} closed in ${doneDays} days`}>
              {row.done.perDay.map((n, i) => (
                <i key={i} className={n === 0 ? "none" : undefined} style={own("--h", n / view.most)} title={`${view.days[i]}: ${plural(n, "Task", "Tasks")}`} />
              ))}
            </div>
            <span className="end-word">{count} done</span>
          </div>
          {plans.map((name) => (
            <p className="overview-plan-done" key={name}>
              <Check />
              <span className="text">{name}</span>
              <span className="end-word">Plan finished</span>
            </p>
          ))}
          <ul>
            {tasks.map((t, i) => (
              <li key={t.task.id}>
                <button className="overview-line" type="button" title="What this Task did" onClick={(ev) => onTask(t.task)(ev.currentTarget)}>
                  <span className="text">{t.name}</span>
                </button>
                <span className="end-word">{days[i]}</span>
              </li>
            ))}
          </ul>
          {open && !filtered && more > 0 && (
            <button className="overview-more" type="button" aria-expanded={all} onClick={onMore}>
              {all ? "Show the last ones" : `${more} more`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** A Plan, a Task, or the Tasks that share a line: a click on one Task opens its card, and one on a Plan or on what a folded row cut short opens the row or folds it. */
function NowLine({ line, open, onCard, onFlip }: { line: Line; open: boolean; onCard(task: OverviewTask): (from: HTMLElement) => void; onFlip?(): void }) {
  const { task, shared, tasks } = line;
  if (!task) return <PlanLine line={line} open={open} onClick={onFlip} />;
  if (shared) return <TaskLine task={task} text={shared} tip={tasks.join("\n")} onClick={() => onFlip?.()} />;
  return <TaskLine task={task} text={task.name} tip="What this Task is about" onClick={onCard(task.task)} />;
}

/** A text with a Task's mark before it and its time after it. */
function TaskLine({ task, text, tip, onClick }: { task: OpenTask; text: string; tip: string; onClick(from: HTMLElement): void }) {
  return (
    <button className="overview-line" type="button" title={tip} onClick={(ev) => onClick(ev.currentTarget)}>
      {task.state === "none" ? <span className="overview-dot" /> : <StateMark state={task.state} bare />}
      <span className="text">{text}</span>
      <span className={words("end-word", task.state === "waiting" && "waits", task.still && "still")}>{task.when}</span>
    </button>
  );
}

/** A Plan as a bar of light in the colour of its agent's state, filled as far as the Plan is, with a bold name while one of its Tasks moves. */
function PlanLine({ line, open, onClick }: { line: Line; open: boolean; onClick?(): void }) {
  const { plan, moves, mark, still, tasks } = line;
  if (!plan) return null;
  const tip = [plan.title, ...tasks].join("\n");
  const looks = words("overview-plan", mark !== "none" && mark, moves && "moves");
  const body = (
    <>
      {plan.total > 0 && (
        <span className="overview-meter" style={own("--p", `${Math.round((100 * plan.done) / plan.total)}%`)}>
          <i />
        </span>
      )}
      {mark !== "none" && <StateMark state={mark} bare />}
      <span className="text">{plan.name}</span>
      {still && <span className="end-word still">{still}</span>}
      {plan.total > 0 && (
        <span className="count">
          {plan.done}/{plan.total}
        </span>
      )}
    </>
  );
  return onClick ? (
    <button className={looks} type="button" aria-expanded={open} title={tip} onClick={onClick}>
      {body}
    </button>
  ) : (
    <p className={looks} title={tip}>
      {body}
    </p>
  );
}

function Deferred({ items, open, fixed, onFlip }: { items: OverviewDeferred[]; open: boolean; /** Always open, as under a filter. */ fixed: boolean; onFlip(): void }) {
  if (items.length === 0) return null;
  const label = `${items.length} deferred`;
  return (
    <div className="overview-deferred">
      {fixed ? (
        <span className="end-word">{label}</span>
      ) : (
        <button className="overview-more" type="button" aria-expanded={open} title="Kept for later, on no Plan" onClick={onFlip}>
          {label}
        </button>
      )}
      {open && (
        <ul>
          {items.map((d) => (
            <li key={d.id} title={`Deferred on ${d.created}`}>
              {d.summary}
              {d.condition && <span> when {d.condition}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What kalfa could not read, in red under its Project. */
function Faults({ texts }: { texts: string[] }) {
  return texts.map((text) => (
    <p className="overview-fault" key={text}>
      {text}
    </p>
  ));
}
