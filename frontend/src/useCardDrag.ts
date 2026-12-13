import { useEffect, useRef, type PointerEvent } from "react";
import { groupOf } from "./board";
import { fixedWhy, mayGo, mayPlace } from "./cards";
import type { Card, Column } from "./core";
import type { BoardWays } from "./useBoard";

/** How far a card moves before a press becomes a drag, in px. */
const threshold = 5;
/** How near the end of a list a drag scrolls it, and how fast, in px. */
const scrollEdge = 36;
const scrollStep = 9;

interface Press {
  card: Card;
  el: HTMLElement;
  x: number;
  y: number;
  /** Once it is a drag. */
  drag?: Drag;
  /** A card that no hand moves was pulled: it said why. */
  refused?: boolean;
}

interface Drag {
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
 * in Ready or to a group of Inbox. It moves elements by hand and draws nothing
 * again until the drop, so that it keeps up with the pointer. A column has its
 * name in data-column, a group that takes cards its topic in data-drop-group.
 */
export function useCardDrag(board: BoardWays) {
  const press = useRef<Press | null>(null);
  const ended = useRef(false);
  const ways = useRef(board);
  ways.current = board;

  const stop = () => {
    const d = press.current?.drag;
    if (d) {
      cancelAnimationFrame(d.frame);
      d.ghost.remove();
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
    const { state, source, root, change } = ways.current;
    const picked = state.picked.includes(p.card.id);
    const cards = picked ? source.cards.filter((c) => state.picked.includes(c.id)) : [p.card];
    const ids = picked ? [...state.picked] : [p.card.id];
    const may = (["inbox", "ready", "done"] as const).filter((to) => cards.some((c) => mayGo(c).includes(to)));
    change({ do: "card", card: null });
    const r = p.el.getBoundingClientRect();
    const ghost = p.el.cloneNode(true) as HTMLElement;
    for (const name of ["data-key", "data-card", "tabindex", "role", "aria-label"]) ghost.removeAttribute(name);
    ghost.classList.add("board-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.width = `${r.width}px`;
    if (ids.length > 1) {
      const many = document.createElement("span");
      many.className = "board-many";
      many.textContent = String(ids.length);
      ghost.append(many);
    }
    document.body.append(ghost);
    const gap = document.createElement("i");
    gap.className = "board-gap";
    p.el.classList.add("dragging");
    root.current?.classList.add("in-drag");
    for (const col of root.current?.querySelectorAll<HTMLElement>("[data-column]") ?? []) col.classList.toggle("may", (may as readonly string[]).includes(col.dataset.column!));
    ev.currentTarget.setPointerCapture(ev.pointerId); // a click that moved nothing must reach the card, so only a drag takes it
    const drag: Drag = { ids, may, places: cards.every(mayPlace), ghost, gap, dx: p.x - r.left, dy: p.y - r.top, at: { x: ev.clientX, y: ev.clientY }, frame: 0, to: null };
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
    const el = t.closest<HTMLElement>("[data-card]");
    const card = el && ways.current.find(el.dataset.card);
    if (ev.button === 0 && el && card && !t.closest("button, input")) press.current = { card, el, x: ev.clientX, y: ev.clientY };
  };
  const move = (ev: PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.refused) return;
    if (p.drag) {
      p.drag.at = { x: ev.clientX, y: ev.clientY };
      return;
    }
    if (Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < threshold) return;
    if (mayGo(p.card).length === 0) {
      p.refused = ended.current = true;
      if (p.card.made || fixedWhy(p.card)) ways.current.refuseMove(p.card);
      return;
    }
    p.drag = begin(p, ev);
  };
  const up = () => {
    const d = press.current?.drag;
    if (d) {
      ended.current = true;
      const { to, ids } = d;
      const { source, place, move } = ways.current;
      stop();
      if (to && "group" in to) {
        const topic = source.topics.find((t) => to.group === `topic:${t.id}`);
        place(ids, topic ? { to: topic.id, name: topic.name } : { to: "later", name: "Later" });
      } else if (to) move(ids, to.column, to.column === "ready" ? to.before : undefined);
    }
    press.current = null;
  };

  return {
    handlers: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: stop },
    /** The click that follows a drag opens nothing. */
    justEnded: () => ended.current,
  };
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
