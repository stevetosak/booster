import { Check, CornerDownRight, Folder, Mail, MessageCircleQuestion } from "lucide-react";
import { memo, useLayoutEffect, useRef, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import type { TreeAgent } from "./core";
import { FinishedMark } from "./FinishedMark";
import { Leaves } from "./Leaves";
import type { Letter } from "./mapLife";
import { boxesOf, sessionOf, wordsOf, type HeadNode, type MapNode, type MapScene, type MapWords, type ThreadNode } from "./mapNodes";
import type { MapPlaces } from "./mapPlaces";
import { arrowPath, branchPath, threadWays } from "./mapWays";
import { tabTitle } from "./model";
import { fadeOut, isCalm } from "./motion";
import { StateMark } from "./StateMark";
import { Tile } from "./Tile";
import { projectOfAgent } from "./tree";
import { roundPath } from "./treeWay";

/** The names of the classes that hold. */
export const words = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

interface Props {
  scene: MapScene;
  places: MapPlaces;
  lines: MapLines;
  /** What belongs to the box under the pointer. */
  kin: ReadonlySet<string> | null;
  /** The session that the map covers. */
  current: string | null;
  home: string;
  now: Date;
  /** Why an Agent has no main session, in a few words. */
  noneOf(agent: TreeAgent): string;
  /** What a click on a box does; none where it does nothing. */
  wayOf(n: MapNode): (() => void) | undefined;
  onMenu(n: MapNode, ev: MouseEvent): void;
  /** The card that is open, by the key of its row in the tree. */
  card: { id: string; key: string } | null;
}

/**
 * The drawing of the map, in planes over each other: the glass of the boxes,
 * the light on it, the lines, the lights that go along them, the words, the
 * names and the letters. The planes of lights are empty here (mapLife.ts). Tab
 * stops at one box, and the arrows go on from there.
 */
export function MapDrawing({ scene, places, lines, kin, current, home, now, noneOf, wayOf, onMenu, card }: Props) {
  const isHere = (n: MapNode) => !!current && sessionOf(n)?.id === current;
  const isQuiet = (n: MapNode) => n.kind === "head" && n.quiet;
  const boxOf = (n: MapNode): OfABox => {
    const { x, y, width, height } = places.boxes.get(n.id)!;
    const className = words(n.kind, n.state, n.kind === "session" && n.leads && "leads", n.kind === "session" && n.row.done && "done", isQuiet(n) && "quiet", isHere(n) && "here", kin?.has(n.id) && "kin");
    return { id: n.id, className, place: { left: x, top: y, width, height } };
  };
  const nodes = [...scene.nodes.values()].map((n) => ({ n, box: boxOf(n) }));
  const stop = (current && boxesOf(scene).get(current)) ?? nodes[0]?.n.id;
  return (
    <>
      <div className="map-boxes">{nodes.map(({ n, box }) => !isQuiet(n) && <MapBox key={n.id} {...box} />)}</div>
      <div className="map-flares" />
      <div className="map-lines">
        <Lines scene={scene} lines={lines} kin={kin} />
      </div>
      <div className="map-lights" />
      <div className="map-words" aria-hidden="true">
        {places.roomy && nodes.map(({ n, box }) => n.kind !== "head" && <Says key={n.id} {...box} words={wordsOf(n, home, now)} />)}
      </div>
      <div className="map-names">
        {nodes.map(({ n, box }) => {
          const [go, key] = [wayOf(n), cardKey(n)];
          return (
            <Leaves key={n.id} by={fades}>
              <button
                type="button"
                tabIndex={n.id === stop ? 0 : -1}
                className={words("map-name", box.className)}
                style={box.place}
                data-id={n.id}
                data-card={key}
                data-sides={n.kids.length > 0 ? "below above" : "right below above"}
                aria-current={isHere(n) || undefined}
                aria-disabled={go ? undefined : true}
                aria-describedby={card && card.key === key ? card.id : undefined}
                onClick={go}
                onContextMenu={(ev) => onMenu(n, ev)}
              >
                <NameOf node={n} none={n.kind === "head" && n.group && !n.group.main && !n.quiet ? noneOf(n.group.agent) : undefined} />
              </button>
            </Leaves>
          );
        })}
      </div>
      <div className="map-letters" />
    </>
  );
}

/** What a letter on a thread shows, which the lights take from here (mapLife.ts). */
const letters: [Letter, typeof Mail][] = [
  ["request", Mail],
  ["question", MessageCircleQuestion],
  ["answer", Check],
];

export const Letters = () => (
  <div hidden>
    {letters.map(([letter, Icon]) => (
      <i key={letter} className="map-letter" data-letter={letter}>
        <Icon />
      </i>
    ))}
  </div>
);

/** The key of a box's card, which is that of its row in the tree. */
function cardKey(n: MapNode): string | undefined {
  if (n.kind === "session") return `s:${n.row.session.id}`;
  if (n.kind === "thread") return `t:${n.line.key}`;
  if (n.project) return `g:${n.name}`;
  return n.group && (n.group.main ? `s:${n.group.main.session.id}` : `a:${n.name}`);
}

export interface MapLines {
  /** The line to each box that hangs from another one. */
  branches: ReadonlyMap<string, string>;
  /** The line of each thread, by its box. */
  threads: ReadonlyMap<string, string>;
  arrows: ReadonlyMap<string, string>;
}

export function linesOf(scene: MapScene, { boxes, lanes }: MapPlaces): MapLines {
  const branches = new Map([...scene.over].map(([id, above]) => [id, branchPath(boxes.get(above)!, boxes.get(id)!)]));
  const ways = threadWays(scene.threads, { boxes, lanes }, (id) => !!scene.nodes.get(id)?.kids.length);
  return { branches, threads: new Map([...ways].map(([id, way]) => [id, roundPath(way, 9)])), arrows: new Map([...ways].map(([id, way]) => [id, arrowPath(way)])) };
}

/** The lines below the lights: a branch in the light of the session that it leads to, and a thread as dots with an arrow. */
const Lines = memo(function Lines({ scene, lines, kin }: { scene: MapScene; lines: MapLines; kin: ReadonlySet<string> | null }) {
  const isKin = (id: string) => (kin?.has(id) ? "kin" : undefined);
  return (
    <svg aria-hidden="true">
      {[...lines.branches].map(([id, d]) => (
        <g key={id} className={isKin(id)}>
          <path className={words("branch", "glow", scene.nodes.get(id)!.state)} d={d} />
          <path className={words("branch", scene.nodes.get(id)!.state)} d={d} />
        </g>
      ))}
      {[...lines.threads].map(([id, d]) => (
        <g key={id} className={words(isKin(id), scene.nodes.get(id)!.state === "waiting" && "waits")}>
          <path className="thread" d={d} />
          <path className="arrow" d={lines.arrows.get(id)} />
        </g>
      ))}
    </svg>
  );
});

interface OfABox {
  id: string;
  className: string;
  place: CSSProperties;
}
const isSame = (a: OfABox, b: OfABox) => JSON.stringify(a) === JSON.stringify(b);

/** The glass of a box. */
const MapBox = memo(function MapBox({ id, className, place }: OfABox) {
  return (
    <Leaves by={fades}>
      <div className={words("map-box", className)} style={place} data-id={id}>
        <i className="map-shine" />
      </div>
    </Leaves>
  );
}, isSame);

/** What the session of a box does, as its second line. Words that change roll on; an agent that thinks says nothing new (null), so the last ones stay. */
const Says = memo(function Says({ id, className, place, words: now }: OfABox & { words: MapWords | null }) {
  const last = useRef<MapWords>({ text: "works" });
  if (now) last.current = now;
  const { asks, text, code, age } = last.current;
  const el = useRef<HTMLSpanElement>(null);
  const picture = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const line = el.current!;
    if (picture.current && !isCalm()) rollOn(line, picture.current);
    picture.current = line.cloneNode(true) as HTMLElement;
  }, [asks, text, code]);
  return (
    <Leaves by={fades}>
      <span className={words("map-now", className)} style={place} data-id={id}>
        <span ref={el}>
          {asks && <b>{asks}</b>}
          {text && <span>{text}</span>}
          {code && <code>{code}</code>}
          {age && <span>{age}</span>}
        </span>
      </span>
    </Leaves>
  );
}, isSame);

function rollOn(line: Element, was: HTMLElement): void {
  line.after(was);
  const goes = was.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-10px)", opacity: 0 }], { duration: 240, fill: "both" });
  const end = () => was.remove();
  goes.finished.then(end, end);
  line.animate([{ transform: "translateY(11px)", opacity: 0, easing: "cubic-bezier(0.2, 0.6, 0.3, 1)" }, { transform: "none", opacity: 1 }], { duration: 320, delay: 70, fill: "backwards" });
}

/** The name of a box over its glass, with its mark: what stands in the tree's row, and what goes the way between the two. */
function NameOf({ node: n, none }: { node: MapNode; none?: string }) {
  if (n.kind === "head") return <HeadName node={n} none={none} />;
  return (
    <>
      <span className="map-mark">{n.kind === "thread" ? <CornerDownRight className="sign" /> : n.state === "finished" ? <FinishedMark /> : <StateMark state={n.state} bare />}</span>
      <span className="map-text">{n.kind === "thread" ? <Asks thread={n} /> : tabTitle(n.row.session)}</span>
    </>
  );
}

const Asks = ({ thread: { line } }: { thread: ThreadNode }): ReactNode => (
  <>
    <b>{line.thread.from.agent}</b> {line.thread.summary}
  </>
);

function HeadName({ node: { name, group, project, state, quiet }, none }: { node: HeadNode; none?: string }) {
  const says = none ?? (group?.main ? tabTitle(group.main.session) : project ? "no Agent" : "in no Project");
  return (
    <>
      <span className="map-mark">
        {group || project ? (
          <Tile name={name} project={group ? projectOfAgent(group.agent) : name} state={state === "none" ? undefined : state} />
        ) : (
          <span className="tile">
            <Folder />
          </span>
        )}
      </span>
      <span className="map-text">{name}</span>
      {!quiet && <span className={none ? "map-topic off" : "map-topic"}>{says}</span>}
    </>
  );
}

/** What goes from the map while it stands fades where it stood. */
const fades = (el: HTMLElement) => {
  if (el.closest(".map.open")) fadeOut(el, el.parentElement);
};
