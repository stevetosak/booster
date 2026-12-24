import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cardWay, type Point } from "./cardWay";
import { ProjectMark } from "./ProjectMark";

interface PaperProps {
  name?: string;
  /** Whose it is. */
  projects?: readonly string[];
  children: ReactNode;
}

/** A card of the Board in the island: its name, its words, and its Project at the foot. */
export function Paper({ name, projects = [], children }: PaperProps) {
  return (
    <article className="paper">
      {name && <h3>{name}</h3>}
      <div className="words">{children}</div>
      {projects.length > 0 && (
        <p className="whose">
          {projects.map((p) => (
            <span key={p}>
              <ProjectMark project={p} />
              {p}
            </span>
          ))}
        </p>
      )}
    </article>
  );
}

interface Props {
  /** What goes. */
  paper: ReactNode;
  /** What stands over those that can take it. */
  head?: ReactNode;
  /** The place of the one that takes it: the line to it is lit, and comes anew with each other one. */
  at: number;
  /** Those that can take it, each with data-takes: true for the one that does. */
  children: ReactNode;
}

/** The lines of a card: to the one that takes it, from where to where, and to the others in one path. */
interface Ways {
  lit: string;
  from: number;
  to: number;
  others: string;
}

/** A card at the left, and at the right those that can take it, with a line to each. The lit one goes from the cream of the card to the light of the action. */
export function CardWays({ paper, head, at, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [ways, setWays] = useState<Ways | null>(null);
  const trace = () => {
    const next = waysIn(box.current!);
    setWays((now) => (now?.lit === next.lit && now.others === next.others ? now : next));
  };
  useLayoutEffect(trace);
  const light = useId();
  return (
    <div className="card-ways" ref={box}>
      {paper}
      <div className="takers">
        {head}
        <div onScrollCapture={trace}>{children}</div>
      </div>
      {ways && (
        <svg className="way" aria-hidden="true">
          <defs>
            <linearGradient id={light} gradientUnits="userSpaceOnUse" x1={ways.from} x2={ways.to} y1="0" y2="0">
              <stop />
              <stop offset="1" />
            </linearGradient>
          </defs>
          <path className="others" d={ways.others} />
          <path key={at} className="lit" d={ways.lit} pathLength={1} stroke={`url(#${light})`} />
        </svg>
      )}
    </div>
  );
}

/** Reads the lines off the page; one that the list has scrolled away gets none. */
function waysIn(box: HTMLElement): Ways {
  const paper = box.querySelector<HTMLElement>(".paper")!;
  const corner = placeIn(paper, box);
  const from = { x: corner.x + paper.offsetWidth, y: corner.y + paper.offsetHeight / 2 };
  const others: string[] = [];
  const ways: Ways = { lit: "", from: from.x, to: from.x, others: "" };
  for (const el of box.querySelectorAll<HTMLElement>("[data-takes]")) {
    const place = placeIn(el, box);
    const to = { x: place.x, y: place.y + el.offsetHeight / 2 };
    const list = el.closest<HTMLElement>(".results");
    const below = list ? to.y - placeIn(list, box).y : 0;
    if (below < 0 || below > (list?.clientHeight ?? 0)) continue;
    if (el.dataset.takes === "true") Object.assign(ways, { lit: cardWay(from, to), to: to.x });
    else others.push(cardWay(from, to));
  }
  return { ...ways, others: others.join("") };
}

/** Where an element stands in a box, with the lists between them scrolled as they are: by the layout and not by what the window shows, since the island still grows then. */
function placeIn(el: HTMLElement, box: HTMLElement): Point {
  const at = { x: el.offsetLeft, y: el.offsetTop };
  for (let e = el.offsetParent as HTMLElement | null; e && e !== box; e = e.offsetParent as HTMLElement | null) {
    at.x += e.offsetLeft;
    at.y += e.offsetTop - e.scrollTop;
  }
  return at;
}
