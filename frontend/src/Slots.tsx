import { Activity, Ellipsis, FolderTree, GitCompare, Layers, MessageCircleQuestion, Network, PanelBottomClose, PanelLeftClose, PanelRightClose, SquareKanban, SquareTerminal, type LucideIcon } from "lucide-react";
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { keepFocus } from "./input";
import { clampSize, openIn, serves, type Layout, type Sizes } from "./layout";
import type { Point } from "./popup";
import { sideOf, slotNames, titled, viewOf, type Place, type Slot, type ViewId } from "./views";

export const viewIcons: Record<ViewId, LucideIcon> = { agents: Network, projects: Layers, files: FolderTree, changes: GitCompare, activity: Activity, cards: SquareKanban, ask: MessageCircleQuestion, shells: SquareTerminal };

const foldIcons: Record<"left" | "right" | "bottom", LucideIcon> = { left: PanelLeftClose, right: PanelRightClose, bottom: PanelBottomClose };

/** Where the window is, as the slots show it. */
export interface SlotPlace {
  layout: Layout;
  place: Place;
  /** A Project is on the screen: its views serve. */
  project: boolean;
}

/** What a view's buttons do. */
export interface ViewCommands {
  onToggle(id: ViewId): void;
  /** Opens the view's menu, which moves it, at a point. */
  onMenu(id: ViewId, at: Point): void;
}

/** What a view's header needs from the frame. */
export interface FrameOf {
  slot: Slot;
  onMenu(at: Point): void;
  onFold(): void;
}

/**
 * A view in its slot: the shared header with its title, its own buttons, the
 * menu that moves it and the button that folds it, then its body.
 */
export function ViewFrame({
  view,
  of,
  frame,
  strip,
  acts,
  className,
  onKeyDown,
  children,
}: {
  view: ViewId;
  /** Whose it is, beside the title. */
  of?: string;
  frame: FrameOf;
  /** What stands between the title and the buttons, such as tabs. */
  strip?: ReactNode;
  acts?: ReactNode;
  className?: string;
  onKeyDown?(ev: KeyboardEvent): void;
  children: ReactNode;
}) {
  const v = viewOf(view);
  const Fold = foldIcons[sideOf(frame.slot) ?? "bottom"];
  return (
    <section className={className ? `slot-view ${className}` : "slot-view"} aria-label={v.title} onKeyDown={onKeyDown}>
      <header onMouseDown={keepFocus}>
        <h2>
          {v.title}
          {of && <span className="of">{of}</span>}
        </h2>
        {strip}
        <span className="acts">
          {acts}
          <button
            className="icon-btn"
            type="button"
            title="Move the view"
            onClick={(ev) => {
              const r = ev.currentTarget.getBoundingClientRect();
              frame.onMenu({ x: r.left, y: r.bottom + 4 });
            }}
          >
            <Ellipsis />
            <span className="visually-hidden">Move {v.title}</span>
          </button>
          <button className="icon-btn" type="button" aria-expanded={true} title={titled(`Fold ${v.title}`, v.keys)} onClick={frame.onFold}>
            <Fold />
            <span className="visually-hidden">Fold {v.title}</span>
          </button>
        </span>
      </header>
      {children}
    </section>
  );
}

/** For what lies under the map: it is not seen, takes no key and no click, and stays drawn, so that it is there at once when the map folds. */
export const under = (covered?: boolean): object => (covered ? { inert: "" } : {});

/**
 * The buttons of some slots' views, a group for each slot. A click opens or
 * folds the view, a drag moves its button to another slot's group, and a right
 * click opens the menu that moves it too.
 */
export function ViewKeys({ of, at, badges, commands, drag, covered }: { of: readonly Slot[]; at: SlotPlace | null; badges: Partial<Record<ViewId, number>>; commands: ViewCommands; drag: SlotDrag; covered?: boolean }) {
  return of.map((slot) => (
    <div key={slot} {...under(covered)} className="view-keys" data-drop={slot} role="group" aria-label={slotNames[slot]}>
      {at?.layout.slots[slot]
        .filter((id) => serves(id, at.project))
        .map((id) => {
          const v = viewOf(id);
          const Icon = viewIcons[id];
          const n = badges[id] ?? 0;
          return (
            <button
              key={id}
              className="glass-key"
              type="button"
              data-view={id}
              aria-pressed={openIn(at.layout, at.place, slot, at.project) === id}
              title={titled(v.title, v.keys)}
              onClick={() => !drag.justEnded() && commands.onToggle(id)}
              onContextMenu={(ev) => {
                ev.preventDefault();
                ev.stopPropagation(); // on the strip it would open the window's menu
                commands.onMenu(id, { x: ev.clientX, y: ev.clientY });
              }}
            >
              <Icon />
              {n > 0 && <span className="badge">{n}</span>}
              <span className="visually-hidden">{v.title}</span>
            </button>
          );
        })}
    </div>
  ));
}

/**
 * A side of the glass: the open views of its two slots, split by a line that
 * drags, and its inner edge, which drags to its width. With a foot it stays when
 * neither slot shows a view, as narrow as the foot; without one it goes. The
 * map covers all of it but the foot.
 */
export function Side({ side, at, view, foot, covered }: { side: "left" | "right"; at: SlotPlace | null; view(id: ViewId, slot: Slot): ReactNode; foot?: ReactNode; covered?: boolean }) {
  const [a, b] = side === "left" ? (["leftTop", "leftBottom"] as const) : (["rightTop", "rightBottom"] as const);
  const top = at && openIn(at.layout, at.place, a, at.project);
  const bottom = at && openIn(at.layout, at.place, b, at.project);
  if (!at || (!top && !bottom)) return foot ? <aside className={`glass-side on-glass folded ${side}`}>{foot}</aside> : null;
  const share = at.layout.size[side === "left" ? "leftSplit" : "rightSplit"];
  return (
    <aside className={`glass-side on-glass ${side}`} data-side={side} style={{ width: at.layout.size[side] }}>
      <div {...under(covered)} className="slot-boxes">
        {top && (
          <div className="slot-box" style={{ flexGrow: bottom ? share : 1 }}>
            {view(top, a)}
          </div>
        )}
        {top && bottom && <div className="split" data-split={side} title="Drag to share the height" />}
        {bottom && (
          <div className="slot-box" style={{ flexGrow: top ? 1 - share : 1 }}>
            {view(bottom, b)}
          </div>
        )}
      </div>
      {foot}
      <div className="edge" data-edge={side} title="Drag to change the width" />
    </aside>
  );
}

/** The bottom panel under the main area, with the line above it that drags to its height. */
export function BottomPanel({ at, view }: { at: SlotPlace | null; view(id: ViewId, slot: Slot): ReactNode }) {
  const id = at && openIn(at.layout, at.place, "bottom", at.project);
  if (!at || !id) return null;
  return (
    <>
      <div className="split" data-split="bottom" title="Drag to change the height" />
      <div className="slot-box bottom" data-bottom style={{ height: at.layout.size.bottom }}>
        {view(id, "bottom")}
      </div>
    </>
  );
}

/** The drag of a view's button to another slot's group, of a side's edge, or of a split. */
export interface SlotDrag {
  handlers: {
    onPointerDown(ev: PointerEvent<HTMLElement>): void;
    onPointerMove(ev: PointerEvent<HTMLElement>): void;
    onPointerUp(ev: PointerEvent<HTMLElement>): void;
    onPointerCancel(ev: PointerEvent<HTMLElement>): void;
  };
  /** A drag just ended: the click that follows it toggles nothing. */
  justEnded(): boolean;
}

/** How far a button moves before a press becomes a drag, in px. */
const dragThreshold = 5;

type Drag =
  | { kind: "view"; id: ViewId; x: number; y: number; moved: boolean; el: HTMLElement; ghost?: HTMLElement; over?: Slot; before?: ViewId | null }
  | { kind: "edge"; side: "left" | "right"; x: number; width: number; el: HTMLElement; target: HTMLElement; size?: number }
  | { kind: "split"; side: "left" | "right"; box: DOMRect; el: HTMLElement; boxes: HTMLElement[]; share?: number }
  | { kind: "bottom"; y: number; height: number; el: HTMLElement; target: HTMLElement; size?: number };

/**
 * The window's drag of views and sizes, on the element that holds the views'
 * buttons, the sides and the well. The sizes change on the screen while the
 * drag goes on, and the layout takes them when it ends.
 */
export function useSlotDrag(onMove: (id: ViewId, to: Slot, before: ViewId | null) => void, onResize: (size: Partial<Sizes>) => void): SlotDrag {
  const drag = useRef<Drag | null>(null);
  const ended = useRef(false);
  const root = useRef<HTMLElement | null>(null);

  const start = (ev: PointerEvent<HTMLElement>) => {
    if (ev.button !== 0) return;
    const t = ev.target as Element;
    root.current = ev.currentTarget;
    const button = t.closest<HTMLElement>("[data-drop] [data-view]");
    const edge = t.closest<HTMLElement>("[data-edge]");
    const split = t.closest<HTMLElement>("[data-split]");
    if (button) {
      drag.current = { kind: "view", id: button.dataset.view as ViewId, x: ev.clientX, y: ev.clientY, moved: false, el: button };
      return; // only a drag takes the pointer: a click must reach the button
    }
    if (edge) {
      const side = edge.dataset.edge as "left" | "right";
      const target = ev.currentTarget.querySelector<HTMLElement>(`[data-side="${side}"]`);
      if (!target) return;
      drag.current = { kind: "edge", side, x: ev.clientX, width: target.getBoundingClientRect().width, el: edge, target };
    } else if (split?.dataset.split === "bottom") {
      const target = ev.currentTarget.querySelector<HTMLElement>("[data-bottom]");
      if (!target) return;
      drag.current = { kind: "bottom", y: ev.clientY, height: target.getBoundingClientRect().height, el: split, target };
    } else if (split) {
      const box = split.parentElement!;
      drag.current = { kind: "split", side: split.dataset.split as "left" | "right", box: box.getBoundingClientRect(), el: split, boxes: [...box.querySelectorAll<HTMLElement>(":scope > .slot-box")] };
    } else return;
    ev.preventDefault();
    drag.current.el.classList.add("active");
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };

  const move = (ev: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    switch (d.kind) {
      case "edge": {
        const dx = ev.clientX - d.x;
        d.size = clampSize(d.side, d.width + (d.side === "left" ? dx : -dx));
        d.target.style.width = `${d.size}px`;
        return;
      }
      case "bottom":
        d.size = clampSize("bottom", d.height - (ev.clientY - d.y));
        d.target.style.height = `${d.size}px`;
        return;
      case "split":
        d.share = clampSize(d.side === "left" ? "leftSplit" : "rightSplit", (ev.clientY - d.box.top) / d.box.height);
        if (d.boxes.length === 2) {
          d.boxes[0].style.flexGrow = String(d.share);
          d.boxes[1].style.flexGrow = String(1 - d.share);
        }
        return;
      case "view":
        moveView(d, ev);
    }
  };

  const moveView = (d: Extract<Drag, { kind: "view" }>, ev: PointerEvent<HTMLElement>) => {
    if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < dragThreshold) return;
    if (!d.moved) {
      d.moved = true;
      ev.currentTarget.setPointerCapture(ev.pointerId);
      d.el.classList.add("dragging");
      root.current?.classList.add("moves-view"); // an empty slot shows a place to drop
      d.ghost = document.createElement("div");
      d.ghost.className = "drag-ghost";
      const icon = d.el.querySelector("svg");
      if (icon) d.ghost.append(icon.cloneNode(true));
      document.body.append(d.ghost);
    }
    d.ghost!.style.left = `${ev.clientX - 16}px`;
    d.ghost!.style.top = `${ev.clientY - 16}px`;
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-drop]") ?? null;
    for (const g of root.current?.querySelectorAll<HTMLElement>("[data-drop]") ?? []) g.classList.toggle("drop", g === over);
    d.over = (over?.dataset.drop as Slot | undefined) ?? undefined;
    if (!over) return;
    // Before the first button whose middle is past the pointer, along the way that the group runs.
    const way = getComputedStyle(over).flexDirection;
    const buttons = [...over.querySelectorAll<HTMLElement>("[data-view]")].filter((b) => b !== d.el);
    const next = buttons.find((b) => {
      const r = b.getBoundingClientRect();
      if (way.startsWith("row")) return r.left + r.width / 2 > ev.clientX;
      const middle = r.top + r.height / 2;
      return way === "column-reverse" ? middle < ev.clientY : middle > ev.clientY;
    });
    d.before = (next?.dataset.view as ViewId | undefined) ?? null;
  };

  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    d.el.classList.remove("active", "dragging");
    switch (d.kind) {
      case "edge":
        if (d.size !== undefined) onResize({ [d.side]: d.size });
        return;
      case "bottom":
        if (d.size !== undefined) onResize({ bottom: d.size });
        return;
      case "split":
        if (d.share !== undefined) onResize({ [d.side === "left" ? "leftSplit" : "rightSplit"]: d.share });
        return;
      case "view":
        d.ghost?.remove();
        root.current?.classList.remove("moves-view");
        for (const g of root.current?.querySelectorAll<HTMLElement>("[data-drop]") ?? []) g.classList.remove("drop");
        if (!d.moved) return;
        ended.current = true;
        setTimeout(() => (ended.current = false), 0);
        if (d.over) onMove(d.id, d.over, d.before ?? null);
    }
  };

  return {
    handlers: { onPointerDown: start, onPointerMove: move, onPointerUp: end, onPointerCancel: end },
    justEnded: () => ended.current,
  };
}
