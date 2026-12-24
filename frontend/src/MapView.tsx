import { Minimize2 } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type MutableRefObject, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { AgentsToolProps } from "./AgentsTool";
import { useNow } from "./clock";
import type { TreeAgent } from "./core";
import { keepFocus, takeKey } from "./input";
import { keyOf } from "./keys";
import { Letters, linesOf, MapDrawing, words } from "./MapDrawing";
import { MapLife, type MapNet } from "./mapLife";
import { Unfolding } from "./mapMotion";
import { boxesOf, kinOf, mapScene, sessionOf, shapeOf, type MapNode } from "./mapNodes";
import { boxTowards, mapPlaces, type Direction, type MapPlaces, type MapRoom } from "./mapPlaces";
import { noMain, type TreeView } from "./tree";
import { TreeCard } from "./TreeCard";
import { cardOf } from "./treeCards";
import { useHoverCard } from "./useHoverCard";
import { useMapEvents } from "./useMapEvents";
import type { Rising } from "./useTreeMotion";

/** What the map has in common with the tree that unfolds into it. */
type OfTheTree = Pick<
  AgentsToolProps,
  "core" | "tree" | "view" | "error" | "rising" | "live" | "results" | "home" | "current" | "onSession" | "onFinished" | "onOpenAgent" | "opening" | "onMenu" | "onFinishedMenu" | "onAgentMenu" | "onProject" | "offers" | "onOffer" | "onNewAgent"
>;

export interface MapViewProps extends OfTheTree {
  /** It covers the window. When it does no more it folds back into the tree, and then it is gone. */
  open: boolean;
  onFold(): void;
  /** The lights of questions on their way up, for the island, which opens after them. */
  asking: Rising;
  /** Gives the keys to the map. */
  focus: MutableRefObject<(() => void) | null>;
}

/**
 * The map: each Agent with its sessions and the threads between the Agents, all
 * at once on the glass of the whole window. The Agents tree unfolds into it and
 * folds back. A click on a box goes where a click on its row in the tree goes.
 */
export function MapView(p: MapViewProps) {
  const [stands, setStands] = useState(p.open);
  if (p.open && !stands) setStands(true);
  const onFolded = useCallback(() => setStands(false), []);
  return stands ? <OpenMap {...p} onFolded={onFolded} /> : null;
}

/** How long the pointer rests on a box before its card opens, in ms: later than in the tree, since the family of the box shows first. */
const cardAfter = 700;
/** How long it rests before what belongs together is alone in the light, in ms. */
const kinAfter = 160;
/** When the first lights go out, after the tree began to unfold, in ms. */
const lifeAfter = 760;

function OpenMap(p: MapViewProps & { onFolded(): void }) {
  const { open, live, home, current, offers, opening, onFold, onFolded, rising, asking } = p;
  const root = useRef<HTMLElement>(null);
  const ground = useRef<HTMLDivElement>(null);
  const room = useRoom(root);
  const now = useNow(10_000);

  // While the names fly the map stays as it was: a box that moved meanwhile would take its name out of its way.
  const [flies, setFlies] = useState(true);
  const held = useRef<TreeView | null>(null);
  if ((!flies && open) || !held.current) held.current = p.view;
  const view = held.current;
  const scene = useMemo(() => view && mapScene(view), [view]);
  const shape = scene ? shapeOf(scene) : "";
  const places = useMemo(() => scene && room && mapPlaces(scene.trees, room), [shape, room]);
  const lines = useMemo(() => scene && places && linesOf(scene, places), [shape, places]);
  const net = useMemo((): MapNet | null => scene && places && lines && { scene, boxes: places.boxes, ...lines }, [scene, places, lines]);

  const life = useRef<MapLife | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const lights = (life.current = new MapLife(root.current!));
    return () => {
      life.current = null;
      lights.end();
    };
  }, [open]);

  const unfolding = useRef<Unfolding | null>(null);
  const isThere = net !== null;
  useLayoutEffect(() => {
    if (!net) return open ? undefined : onFolded();
    let stays = true;
    const names = (unfolding.current ??= new Unfolding(ground.current!));
    if (open) {
      setFlies(true);
      life.current!.take(net);
      life.current!.begin(lifeAfter);
    }
    const flight = open ? names.out(net.scene, net.boxes) : names.back(net.scene, net.boxes);
    void flight.then(() => stays && (open ? setFlies(false) : onFolded()));
    return () => void (stays = false);
  }, [open, isThere]);
  useLayoutEffect(() => () => unfolding.current?.stop(), []);

  useMapEvents({ open: open && !flies, net, view, shape, ground, life, rising, asking });

  const { focus } = p;
  useLayoutEffect(() => {
    if (!open) return;
    focus.current = () => root.current?.focus({ preventScroll: true });
    focus.current();
    return () => void (focus.current = null);
  }, [open, focus]);

  const [pointed, setPointed] = useState<string | null>(null);
  const kin = useMemo(() => (scene && pointed && open ? kinOf(scene, pointed) : null), [scene, pointed, open]);
  const pointing = useRef<ReturnType<typeof setTimeout>>();
  const point = (id: string | null, delay = kinAfter) => {
    clearTimeout(pointing.current);
    if (id === null) setPointed(null);
    else pointing.current = setTimeout(() => setPointed(id), delay);
  };
  useEffect(() => () => clearTimeout(pointing.current), []);
  useShine(open, ground, places);

  const cardId = useId();
  const card = useHoverCard(root, cardAfter);
  const none = (agent: TreeAgent) => noMain(agent, { offered: offers.some((o) => o.key === agent.store), starts: opening.has(agent.name) });
  const shown = open && card.at && p.tree && cardOf(card.at.key, view, live, none);

  const wayOf = (n: MapNode): (() => void) | undefined => {
    if (n.kind === "session") return () => (n.row.finished ? p.onFinished(n.row.finished) : p.onSession(n.row.session.id));
    if (n.kind === "thread") return n.line.target && (() => p.onSession(n.line.target!.id));
    if (n.project) return () => p.onProject(n.project!.name);
    if (!n.group) return undefined;
    const { agent, main } = n.group;
    if (main) return () => p.onSession(main.session.id);
    if (!agent.store) return undefined;
    return () => (offers.some((o) => o.key === agent.store) ? p.onOffer(agent.store!) : p.onOpenAgent(agent.name));
  };
  const onMenu = (n: MapNode, ev: MouseEvent) => {
    const session = sessionOf(n) ?? (n.kind === "thread" ? n.line.target : undefined);
    const agent = n.kind === "head" ? n.group?.agent : undefined;
    if (!session && !agent) return;
    ev.preventDefault();
    card.close();
    const at = { x: ev.clientX, y: ev.clientY };
    if (!session) p.onAgentMenu(agent!.name, at);
    else (n.state === "finished" ? p.onFinishedMenu : p.onMenu)(session.id, at);
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey || !places || !scene) return;
    const names = (id: string | null | undefined) => (id ? root.current?.querySelector<HTMLElement>(`.map-name[data-id="${CSS.escape(id)}"]`) : null);
    const at = (ev.target as Element).closest<HTMLElement>(".map-name")?.dataset.id;
    const all = [...scene.nodes.keys()];
    const arrow = /^Arrow(Up|Down|Left|Right)$/.exec(ev.key)?.[1] as Direction | undefined;
    if (ev.key === "Escape") onFold();
    else if (arrow) names(at ? boxTowards(places.boxes, at, arrow) : (boxesOf(scene).get(current ?? "") ?? all[0]))?.focus();
    else if (ev.key === "Home") names(all[0])?.focus();
    else if (ev.key === "End") names(all[all.length - 1])?.focus();
    else return;
    takeKey(ev);
  };

  return (
    <section
      ref={root}
      className={words("map on-glass", open && "open", open && flies && "opens", places?.scrolls && "scrolls", places && !places.roomy && "flat", kin && "points")}
      aria-label="The map of every Agent"
      tabIndex={-1}
      onMouseDown={keepFocus}
      onKeyDown={onKeyDown}
      {...card.handlers}
      onPointerOver={(ev) => {
        card.handlers.onPointerOver(ev);
        const id = (ev.target as Element).closest<HTMLElement>(".map-name:not(.quiet)")?.dataset.id;
        point(id ?? null);
      }}
      onPointerLeave={() => {
        card.handlers.onPointerLeave();
        point(null);
      }}
      onFocus={(ev) => {
        card.handlers.onFocus(ev);
        if (ev.target.matches(".map-name:focus-visible")) point(ev.target.dataset.id!, 0);
      }}
    >
      <header>
        <h2>Agents</h2>
        <button className="map-key" type="button" title={`Fold the map into the tree (${keyOf("map")})`} onClick={onFold}>
          <Minimize2 />
          Fold
        </button>
      </header>
      {p.error && !p.view && <p className="map-says">The Agents cannot be read: {p.error}</p>}
      {scene?.nodes.size === 0 && (
        <div className="map-says">
          <p>No Agents yet. An Agent that you make stands here with its sessions.</p>
          <button className="btn primary" type="button" onClick={p.onNewAgent}>
            New Agent
          </button>
        </div>
      )}
      <div className="map-room">
        <div className="map-ground" ref={ground} style={{ height: places?.height }}>
          {scene && places && lines && (
            <MapDrawing
              scene={scene}
              places={places}
              lines={lines}
              kin={kin}
              current={current}
              home={home}
              now={now}
              noneOf={(agent) => none(agent).says}
              wayOf={wayOf}
              onMenu={onMenu}
              card={card.at && { id: cardId, key: card.at.key }}
            />
          )}
        </div>
      </div>
      <div className="map-sky" />
      <Letters />
      {shown && createPortal(<TreeCard id={cardId} of={shown} at={card.at!.row} core={p.core} tree={p.tree!} live={live} results={p.results} home={home} />, document.getElementById("root")!)}
    </section>
  );
}

/** Reads the room of the map and where the dock lies in it. */
function useRoom(root: RefObject<HTMLElement>): MapRoom | null {
  const [room, setRoom] = useState<MapRoom | null>(null);
  useLayoutEffect(() => {
    const el = root.current!;
    const read = () => {
      const side = document.querySelector<HTMLElement>(".glass-side.left");
      const next: MapRoom = { width: el.offsetWidth, height: el.offsetHeight, dock: { width: side?.offsetWidth ?? 0, column: !!side?.matches(".folded") } };
      setRoom((r) => (JSON.stringify(r) === JSON.stringify(next) ? r : next));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [root]);
  return room;
}

/** The light of the pointer on the glass of the boxes near it. */
function useShine(open: boolean, ground: RefObject<HTMLElement>, places: MapPlaces | null): void {
  useEffect(() => {
    if (!open || !places) return;
    let next = 0;
    const shine = ({ clientX, clientY }: PointerEvent) => {
      cancelAnimationFrame(next);
      next = requestAnimationFrame(() => {
        const o = ground.current?.getBoundingClientRect();
        if (!o) return;
        const [x, y] = [clientX - o.x, clientY - o.y];
        for (const el of ground.current!.querySelectorAll<HTMLElement>(".map-box")) {
          const b = places.boxes.get(el.dataset.id!);
          const near = b && x > b.x - 110 && x < b.x + b.width + 110 && y > b.y - 90 && y < b.y + b.height + 90;
          el.toggleAttribute("data-near", !!near);
          if (!b || !near) continue;
          el.style.setProperty("--x", `${x - b.x}px`);
          el.style.setProperty("--y", `${y - b.y}px`);
        }
      });
    };
    addEventListener("pointermove", shine, { passive: true });
    return () => {
      removeEventListener("pointermove", shine);
      cancelAnimationFrame(next);
    };
  }, [open, ground, places]);
}
