import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { aboutOf } from "./about";
import { useNow } from "./clock";
import type { Core, Session } from "./core";
import { FinishedMark } from "./FinishedMark";
import { shownOf } from "./model";
import { StateMark } from "./StateMark";
import type { CardOf } from "./treeCards";

interface Props {
  id: string;
  of: CardOf;
  /** The row that it stands beside, or a box of the map; below that one with data-beside="below". */
  at: HTMLElement;
  core: Core;
  home: string;
}

/** The room between the card and the side bar, and the window's edges, in px. */
const gap = 8;
/** How much higher than its row it begins, so that its first line stands beside the row's, in px. */
const rise = 6;

/**
 * The card at a row of the Agents tree or at a box of the map: what the work is
 * for, then where it stands. It only shows, so the pointer and the keys pass it
 * by. Its age counts on while it is open.
 */
export function TreeCard({ id, of, at, core, home }: Props) {
  const card = useRef<HTMLDivElement>(null);
  const now = useNow(10_000);
  const { task, status, state, age } = aboutOf(of, home, now);
  const comes = useNewWords(core, of.row?.finished ? undefined : of.row?.session);

  // Beside the view's box, on the side with room; as high as its row, and whole on the screen.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const row = at.getBoundingClientRect();
    const box = at.closest(".slot-box")?.getBoundingClientRect() ?? row;
    const [width, height] = [el.offsetWidth, el.offsetHeight];
    const [roomRight, roomBelow] = [window.innerWidth - gap - width, window.innerHeight - gap - height];
    const isBelow = at.dataset.beside === "below";
    const [right, below] = [box.right + gap, row.bottom + gap];
    el.style.left = `${isBelow ? Math.min(row.left, roomRight) : right <= roomRight ? right : Math.max(gap, box.left - gap - width)}px`;
    el.style.top = `${isBelow ? (below <= roomBelow ? below : Math.max(gap, row.top - gap - height)) : Math.max(gap, Math.min(row.top - rise, roomBelow))}px`;
  });

  return (
    <div className={`tree-card ${state}${comes ? " comes" : ""}`} id={id} role="tooltip" ref={card}>
      <p>{task}</p>
      <div>
        {state === "finished" ? <FinishedMark /> : <StateMark state={state} bare />}
        <p>
          {status}
          {age && <i> · {age}</i>}
        </p>
      </div>
    </div>
  );
}

/** How long new words may take, in ms; a run of the model that fails brings none. */
const longest = 15_000;

/**
 * Looks at a session as its card opens and at each change of its state, since the
 * agent can have gone on after its words were written. True while new ones are on
 * their way.
 */
function useNewWords(core: Core, session: Session | undefined): boolean {
  const [old, setOld] = useState<string | null>(null);
  const [id, since, at] = [session?.id, session && shownOf(session)?.since, session?.brief?.at ?? ""];
  const last = useRef(at);
  last.current = at;
  useEffect(() => {
    if (!id) return;
    let isOver = false;
    let late: ReturnType<typeof setTimeout> | undefined;
    const before = last.current;
    core.look(id).then(
      (come) => {
        if (isOver || !come) return;
        setOld(before);
        late = setTimeout(() => setOld(null), longest);
      },
      () => {}, // the words that are there stay
    );
    return () => {
      isOver = true;
      clearTimeout(late);
      setOld(null);
    };
  }, [core, id, since]);
  return old !== null && old === at;
}
