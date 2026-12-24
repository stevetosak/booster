import { useEffect, useRef, type PointerEvent } from "react";
import { groupOf, topicCards, topicGroup } from "./board";
import { fixedWhy, mayGo, mayPlace } from "./cards";
import type { LetGo } from "./CardGlide";
import type { Card, Column } from "./core";
import type { BoardWays } from "./useBoard";

/** How far a card moves before a press becomes a drag, in px. */
const threshold = 5;
/** How near the end of a list a drag scrolls it, and how fast, in px. */
const scrollEdge = 36;
const scrollStep = 9;
/** How long a card stands where the hand let go of it, in ms, when the core does not move it: it answers much sooner. */
const standsFor = 600;

interface Press {
  /** The card, or the topic whose row was pressed. */
  of: { card: Card } | { topic: string };
  el: HTMLElement;
  x: number;
  y: number;
  /** Once it is a drag. */
  drag?: Drag;
  /** A card that no hand moves was pulled: it said why. */
  refused?: boolean;
}

interface Drag {
  /** The cards that move; none for a whole topic. */
  ids: string[];
  may: readonly Column[];
  places: boolean;
  ghost: HTMLElement;
  gap: HTMLElement;
  /** Where the pointer is in the ghost. */
  dx: number;
  dy: number;
  at: { x: number; y: number };
  frame: number;
  to: Drop | null;
}

type Drop = { el: HTMLElement } & ({ group: string } | { column: Column; before: string });

/**
 * The drag of a card, or of all the picked ones, to another column, to a place
 * in Ready or to a group of Inbox; and of a topic's row to Ready, as one Plan. It moves elements by hand and draws nothing
 * again until the drop, so that it keeps up with the pointer. A column has its
 * name in data-column, a group that takes cards its topic in data-drop-group.
 */
export function useCardDrag(board: BoardWays) {
  const press = useRef<Press | null>(null);
  const ended = useRef(false);
  /** Where the last drag let go of its cards: they glide from there to their places. */
  const letGo = useRef<LetGo | null>(null);
  const ways = useRef(board);
  ways.current = board;

  /** Ends the drag; what the hand held goes too, unless it stands there. */
  const stop = (stands = false) => {
    const d = press.current?.drag;
    if (d) {
      cancelAnimationFrame(d.frame);
      if (!stands) d.ghost.remove();
      d.gap.remove();
      clearMarks();
      press.current!.el.classList.remove("dragging");
      const root = ways.current.root.current;
      root?.classList.remove("in-drag");
      for (const col of root?.querySelectorAll("[data-column]") ?? []) col.classList.remove("may");
    }
    press.current = null;
  };
  const clearMarks = () => {
    for (const el of ways.current.root.current?.querySelectorAll(".drop") ?? []) el.classList.remove("drop");
  };
  useEffect(() => {
    // Esc ends a drag and leaves the card where it was.
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !press.current?.drag) return;
      ev.preventDefault();
      ev.stopPropagation();
      ended.current = true;
      stop();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      stop();
    };
  }, []);

  const begin = (p: Press, ev: PointerEvent<HTMLElement>): Drag => {
    const { root, change } = ways.current;
    const { ids, count, may, places } = whatMoves(p.of, ways.current);
    change({ do: "card", card: null });
    const r = p.el.getBoundingClientRect();
    const ghost = p.el.cloneNode(true) as HTMLElement;
    for (const name of ["data-key", "data-card", "data-group", "tabindex", "role", "aria-label", "aria-expanded"]) ghost.removeAttribute(name);
    ghost.classList.add("board-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.width = `${r.width}px`;
    if (count > 1) {
      const many = document.createElement("span");
      many.className = "board-many";
      many.textContent = String(count);
      ghost.append(many);
    }
    (root.current ?? document.body).append(ghost); // in the Board, whose colours it has
    const gap = document.createElement("i");
    gap.className = "board-gap";
    p.el.classList.add("dragging");
    root.current?.classList.add("in-drag");
    for (const col of root.current?.querySelectorAll<HTMLElement>("[data-column]") ?? []) col.classList.toggle("may", (may as readonly string[]).includes(col.dataset.column!));
    ev.currentTarget.setPointerCapture(ev.pointerId); // a click that moved nothing must reach the card, so only a drag takes it
    const drag: Drag = { ids, may, places, ghost, gap, dx: p.x - r.left, dy: p.y - r.top, at: { x: ev.clientX, y: ev.clientY }, frame: 0, to: null };
    const follow = () => {
      scrollNear(drag.at);
      show(p, drag);
      drag.frame = requestAnimationFrame(follow);
    };
    drag.frame = requestAnimationFrame(follow);
    return drag;
  };

  /** Moves the ghost and marks where a drop would go. */
  const show = (p: Press, d: Drag) => {
    d.ghost.style.transform = `translate(${d.at.x - d.dx}px, ${d.at.y - d.dy}px)`;
    const to = dropAt(p, d);
    if (to?.el !== d.to?.el) {
      clearMarks();
      to?.el.classList.add("drop");
    }
    d.to = to;
    if (!to || !("column" in to) || to.column !== "ready") return d.gap.remove();
    const next = to.before && to.el.querySelector(`[data-key="${CSS.escape(to.before)}"]`);
    const list = to.el.querySelector(".board-list")!;
    if (next) {
      if (d.gap.nextSibling !== next) next.before(d.gap);
    } else if (d.gap.parentElement !== list || d.gap.nextSibling) list.append(d.gap);
  };

  /** A group of Inbox that takes the cards, else a column that does. */
  const dropAt = (p: Press, d: Drag): Drop | null => {
    const under = document.elementFromPoint(d.at.x, d.at.y);
    const { source } = ways.current;
    const group = d.places && under?.closest<HTMLElement>("[data-drop-group]");
    if (group) {
      const id = group.dataset.dropGroup!;
      const there = source.cards.filter((c) => d.ids.includes(c.id)).every((c) => groupOf(c, source) === id);
      if (!there) return { el: group, group: id };
    }
    const el = under?.closest<HTMLElement>("[data-column]");
    const column = el?.dataset.column as Column | undefined;
    if (!el || !column || !d.may.includes(column)) return null;
    const below = column === "ready" ? [...el.querySelectorAll<HTMLElement>("[data-card]")].filter((x) => !d.ids.includes(x.dataset.card!)) : [];
    const next = below.find((x) => {
      const r = x.getBoundingClientRect();
      return d.at.y < r.top + r.height / 2;
    });
    return { el, column, before: next?.dataset.card ?? "" };
  };

  const down = (ev: PointerEvent<HTMLElement>) => {
    ended.current = false;
    const t = ev.target as Element;
    if (ev.button !== 0 || t.closest("button, input")) return;
    const el = t.closest<HTMLElement>("[data-card], [data-group]");
    const card = ways.current.find(el?.dataset.card);
    const topic = ways.current.source.topics.find((x) => topicGroup(x.id) === el?.dataset.group);
    if (el && (card || topic)) press.current = { of: card ? { card } : { topic: topic!.id }, el, x: ev.clientX, y: ev.clientY };
  };
  const move = (ev: PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.refused) return;
    if (p.drag) {
      p.drag.at = { x: ev.clientX, y: ev.clientY };
      return;
    }
    if (Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < threshold) return;
    const card = "card" in p.of && p.of.card;
    if (card && mayGo(card).length === 0) {
      p.refused = ended.current = true;
      if (card.made || fixedWhy(card)) ways.current.refuseMove(card);
      return;
    }
    p.drag = begin(p, ev);
  };
  const up = (ev: PointerEvent<HTMLElement>) => {
    const p = press.current;
    const d = p?.drag;
    if (p && d) {
      ended.current = true;
      const { ids, ghost } = d;
      d.at = { x: ev.clientX, y: ev.clientY };
      letGo.current = { ids, box: ghost.getBoundingClientRect(), at: performance.now(), clear: () => ghost.remove() };
      const to = dropAt(p, d); // not d.to: a busy page has not drawn the last moves, and a card let go past Ready must not start
      const { source, place, move, topicToReady } = ways.current;
      stop(to !== null);
      setTimeout(letGo.current.clear, standsFor);
      if ("topic" in p.of) {
        if (to && "column" in to) topicToReady(p.of.topic, to.before);
      } else if (to && "group" in to) {
        const topic = source.topics.find((t) => to.group === `topic:${t.id}`);
        place(ids, topic ? { to: topic.id, name: topic.name } : { to: "later", name: "Deferred" });
      } else if (to) move(ids, to.column, to.column === "ready" ? to.before : undefined);
    }
    press.current = null;
  };

  return {
    handlers: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: () => stop() },
    letGo,
    /** The click that follows a drag opens nothing. */
    justEnded: () => ended.current,
  };
}

/** What a press takes along once it is a drag, how many cards that is, and where these may go. */
function whatMoves(of: Press["of"], { state, source }: BoardWays): { ids: string[]; count: number; may: readonly Column[]; places: boolean } {
  if ("topic" in of) return { ids: [], count: topicCards(of.topic, source.cards).go.length, may: ["ready"], places: false };
  const picked = state.picked.includes(of.card.id);
  const cards = picked ? source.cards.filter((c) => state.picked.includes(c.id)) : [of.card];
  const ids = picked ? [...state.picked] : [of.card.id];
  return { ids, count: ids.length, may: (["inbox", "ready", "done"] as const).filter((to) => cards.some((c) => mayGo(c).includes(to))), places: cards.every(mayPlace) };
}

/** Scrolls the list under the pointer while the pointer is near one of its ends. */
function scrollNear({ x, y }: { x: number; y: number }): void {
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight || getComputedStyle(el).overflowY !== "auto") continue;
    const r = el.getBoundingClientRect();
    const by = y < r.top + scrollEdge ? -scrollStep : y > r.bottom - scrollEdge ? scrollStep : 0;
    if (by) el.scrollTop += by;
    return;
  }
}
