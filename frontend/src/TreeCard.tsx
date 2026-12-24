import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { aboutOf } from "./about";
import { cardPlace, type Side } from "./cardPlace";
import { useNow } from "./clock";
import type { Core, Session } from "./core";
import { FinishedMark } from "./FinishedMark";
import { shownOf } from "./model";
import { StateMark } from "./StateMark";
import type { CardOf } from "./treeCards";
import type { WindowGlass } from "./windowGlass";

interface Props {
  id: string;
  of: CardOf;
  /** The row that it stands beside, or a box of the map, which says in data-sides where it may stand. */
  at: HTMLElement;
  core: Core;
  /** The glass of the window, which the card is a piece of. */
  glass: WindowGlass;
  home: string;
}

/**
 * The card at a row of the Agents tree or at a box of the map: what the work is
 * for, then where it stands. It only shows, so the pointer and the keys pass it
 * by. Its age counts on while it is open.
 */
export function TreeCard({ id, of, at, core, glass, home }: Props) {
  const card = useRef<HTMLDivElement>(null);
  const now = useNow(10_000);
  const { task, status, state, age } = aboutOf(of, home, now);
  const comes = useNewWords(core, of.row?.finished ? undefined : of.row?.session);
  const picture = useGlass(glass, at);

  // At each render, since the row can move and the words can change.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const sides = (at.dataset.sides ?? "right left").split(" ") as Side[];
    const place = cardPlace(at.getBoundingClientRect(), { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, sides);
    el.dataset.side = place.side;
    el.style.left = `${place.left}px`;
    el.style.top = `${place.top}px`;
    el.style.setProperty("--line", `${place.line}px`);
    // The picture is of the whole window, and lies where the glass itself is.
    el.style.setProperty("--at", `${-place.left}px ${-place.top}px`);
    el.style.setProperty("--picture", picture ? `url("${picture}")` : "none");
  });

  return (
    <div className={`tree-card on-glass ${state}${comes ? " comes" : ""}`} id={id} role="tooltip" ref={card} style={picture === undefined ? { visibility: "hidden" } : undefined}>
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

/** The picture of the window's glass, asked for again at each row: what lies behind the window changes. None before the first answer, which takes some ms. */
function useGlass(glass: WindowGlass, at: HTMLElement): string | undefined {
  const [picture, setPicture] = useState(glass.picture);
  useEffect(() => {
    let isOver = false;
    void glass.renew().then((newest) => isOver || setPicture(newest));
    return () => {
      isOver = true;
    };
  }, [glass, at]);
  return picture;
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
