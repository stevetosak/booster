import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { agentsOf } from "./ask";
import { branchWay, type BranchWay } from "./branchWay";
import type { Session } from "./core";
import type { StartPlaces } from "./crew";
import { keepFocus } from "./input";
import { sessionState, shortDir } from "./model";
import { ProjectMark } from "./ProjectMark";
import { StateMark } from "./StateMark";

interface Props {
  from: StartPlaces;
  /** The checkout that is chosen, by its place in the list. */
  at: number;
  /** Every running session, for the marks of those that run in a checkout. */
  sessions: Session[];
  home: string;
  onChoose(at: number): void;
  /** What stands at the end of the branch: what the session should do, and who starts it. */
  children: ReactNode;
}

/** So many marks stand at a checkout; more are a number. */
const marksShown = 4;
/** The line runs under the middle of the Agent's mark, which is 20 px wide. */
const trunkIn = 10;
/** How far it goes on after the words of a checkout. */
const gap = 9;

/**
 * A new session as the branch that it becomes: its Agent with the checkouts
 * below it, as in the Agents tree, and a lit line through the chosen one to
 * the dot where the session begins.
 */
export function StartBranches({ from, at, sessions, home, onChoose, children }: Props) {
  const agent = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLElement>(null);
  const [way, setWay] = useState<BranchWay | null>(null);
  /** Measures the line. By the layout and not by what the window shows, since the island still grows then. */
  const trace = () => {
    const rows = list.current!;
    const row = rows.querySelector<HTMLElement>('[aria-pressed="true"]')!;
    const words = row.lastElementChild as HTMLElement;
    const y = rows.offsetTop + row.offsetTop + row.offsetHeight / 2 - rows.scrollTop;
    const seen = y > rows.offsetTop && y < rows.offsetTop + rows.clientHeight;
    const to = seen
      ? branchWay({
          trunk: { x: agent.current!.offsetLeft + trunkIn, top: rows.offsetTop },
          row: { y, start: rows.offsetLeft + row.offsetLeft, end: rows.offsetLeft + row.offsetLeft + words.offsetLeft + words.offsetWidth + gap },
          dot: { x: dot.current!.offsetLeft + dot.current!.offsetWidth / 2, y: dot.current!.offsetTop + dot.current!.offsetHeight / 2 },
        })
      : null;
    setWay((now) => (now?.down === to?.down && now?.on === to?.on ? now : to));
  };
  useLayoutEffect(() => {
    list.current!.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);
  useLayoutEffect(trace); // after each drawing, since the marks in a row come and go

  return (
    <div className="branches">
      <div className="from">
        <h2 ref={agent}>
          <ProjectMark project={from.project} named />
          <span className="name">{from.name}</span>
        </h2>
        <div className="starts" ref={list} role="group" aria-label="Checkout" onMouseDown={keepFocus} onScroll={trace}>
          {from.places.map((p, i) => {
            const here = agentsOf(p.dir, sessions);
            return (
              <button key={p.dir} type="button" tabIndex={-1} aria-pressed={i === at} title={shortDir(p.dir, home)} onClick={() => onChoose(i)}>
                {p.repository && <span className="of">{p.repository}</span>}
                <span className="name">{p.label}</span>
                {here.length > 0 && (
                  <span className="run">
                    {here.slice(0, marksShown).map((s) => (
                      <StateMark key={s.id} state={sessionState(s)} />
                    ))}
                    {here.length > marksShown && `+${here.length - marksShown}`}
                  </span>
                )}
                {i !== at && i === (at + 1) % from.places.length && <kbd title="Tab picks the next checkout">Tab</kbd>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="begins">
        <i className="dot" ref={dot} />
        {children}
      </div>
      <svg className="way" aria-hidden="true">
        {way && (
          <>
            <path d={way.down} pathLength={1} />
            <path key={at} d={way.on} pathLength={1} />
          </>
        )}
      </svg>
    </div>
  );
}
