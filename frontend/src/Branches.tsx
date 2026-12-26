import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { branchWay, type BranchWay } from "./branchWay";
import { keepFocus } from "./input";

export interface BranchRow {
  key: string;
  title?: string;
  className?: string;
  /** How many rows of another one stand between it and the row that its line comes from. */
  below?: number;
  /** What stands in it. The line goes on after the last element of the chosen one. */
  says: ReactNode;
}

interface Props {
  /** What the rows hang from: a mark or a sign of 20 px, and a name. */
  head: ReactNode;
  /** What the rows are. */
  label: string;
  rows: readonly BranchRow[];
  /** The chosen one, by its place in the list. */
  at: number;
  onChoose(at: number): void;
  /** The light runs along the line: what was chosen is on its way. */
  runs?: boolean;
  /** What stands at the end of the line. */
  children: ReactNode;
}

/** The line runs under the middle of the mark, which is 20 px wide. */
const trunkIn = 10;
/** How far it goes on after the words of a row. */
const gap = 9;

/**
 * Rows that hang from a head as in the Agents tree, and a lit line through the
 * chosen one to the dot where a session begins.
 */
export function Branches({ head, label, rows, at, onChoose, runs, children }: Props) {
  const from = useRef<HTMLHeadingElement>(null);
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
          trunk: { x: from.current!.offsetLeft + trunkIn, top: rows.offsetTop },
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
        <h2 ref={from}>{head}</h2>
        <div className="starts" ref={list} role="group" aria-label={label} onMouseDown={keepFocus} onScroll={trace}>
          {rows.map((r, i) => (
            <button key={r.key} type="button" tabIndex={-1} className={r.className} style={r.below ? ({ "--below": r.below } as CSSProperties) : undefined} aria-pressed={i === at} title={r.title} onClick={() => onChoose(i)}>
              {r.says}
            </button>
          ))}
        </div>
      </div>
      <div className="begins">
        <i className="dot" ref={dot} />
        {children}
      </div>
      <svg className={runs ? "way runs" : "way"} aria-hidden="true">
        {way && (
          <>
            <path d={way.down} pathLength={1} />
            <path key={at} d={way.on} pathLength={1} />
            {runs && (
              <g className="light">
                <path d={way.down} pathLength={1} />
                <path d={way.on} pathLength={1} />
              </g>
            )}
          </>
        )}
      </svg>
    </div>
  );
}
