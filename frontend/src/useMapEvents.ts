import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Box } from "./islandPlace";
import type { Letter, MapLife, MapNet } from "./mapLife";
import { moveFrom, moveTime } from "./mapMotion";
import { atWork, boxesOf, sessionOf, type MapScene } from "./mapNodes";
import { isCalm } from "./motion";
import type { TreeView } from "./tree";
import { movesOf, stationsOf } from "./treeMoves";
import type { Rising } from "./useTreeMotion";

interface Events {
  /** The map stands: what it shows at first is no news. */
  open: boolean;
  net: MapNet | null;
  view: TreeView | null;
  shape: string;
  ground: RefObject<HTMLElement>;
  life: RefObject<MapLife | null>;
  rising: Rising;
  asking: Rising;
}

/** Tells the life of the map what happened, from one drawing to the next. */
export function useMapEvents({ open, net, view, shape, ground, life, rising, asking }: Events): void {
  const was = useRef<Drawn | null>(null);
  useLayoutEffect(() => {
    if (!net || !view || !open || !life.current) return void (was.current = null);
    const before = was.current;
    was.current = { net, view, shape };
    life.current.take(net);
    if (before && ground.current) tell(before, { net, view, shape }, ground.current, life.current, rising, asking);
  }, [net, open]);
}

interface Drawn {
  net: MapNet;
  view: TreeView;
  /** What says where the boxes stand: with the same one none moved. */
  shape: string;
}

export function tell(before: Drawn, after: Drawn, ground: HTMLElement, life: MapLife, rising: Rising, asking: Rising): void {
  const { scene, boxes } = after.net;
  /** The boxes that open now. An Agent that was a name at the foot gets one too. */
  const stood = new Map([...before.net.boxes].filter(([id]) => !isName(before.net.scene, id) || isName(scene, id)));
  let wait = 0;
  if (before.shape !== after.shape) {
    life.makeRoom();
    const moved = [...boxes].some(([id, b]) => isElsewhere(stood.get(id), b));
    moveFrom(ground, stood, boxes);
    wait = moved ? moveTime + 10 : 80;
    if (!isCalm()) ground.querySelector(".map-lines")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: moved ? 380 : 60, easing: "ease-in-out", fill: "backwards" });
    for (const id of boxes.keys()) if (!stood.has(id) && !isName(scene, id)) life.begins(id, wait);
  }
  const boxOf = boxesOf(scene);
  const on = (way: Rising, session: string, light: Promise<void>) => {
    way.set(session, light);
    void light.finally(() => way.delete(session));
  };
  const goOn = new Set<string>();
  for (const move of movesOf(stationsOf(before.view), stationsOf(after.view))) {
    const id = boxOf.get(move.id);
    if (id === undefined || move.kind === "start") continue;
    if (move.kind === "end") on(rising, move.id, life.finishes(id));
    else if (move.state === "waiting") on(asking, move.id, life.asks(id));
    else if (move.state === "working") goOn.add(id);
  }
  for (const [id, n] of scene.nodes) {
    const last = before.net.scene.nodes.get(id);
    const [tool, lastTool] = [sessionOf(n)?.tool, last && sessionOf(last)?.tool];
    if (last && atWork(n) && tool && JSON.stringify(tool) !== JSON.stringify(lastTool)) goOn.add(id);
  }
  goOn.forEach((id) => life.worksOn(id));
  for (const { id, thread } of scene.threads) {
    const letter = lettersOf[thread.last.verb];
    if (letter && before.net.scene.threads.find((t) => t.id === id)?.thread.last.at !== thread.last.at) life.sendLater(id, letter, wait);
  }
}

const isName = (scene: MapScene, id: string) => {
  const n = scene.nodes.get(id);
  return n?.kind === "head" && n.quiet;
};
const isElsewhere = (was: Box | undefined, now: Box) => !!was && (was.x !== now.x || was.y !== now.y);

/** The letter of what happened last on a thread; none for what is no message. */
const lettersOf: Partial<Record<string, Letter>> = { request: "request", reply: "request", release: "request", ask: "question", answer: "answer" };
