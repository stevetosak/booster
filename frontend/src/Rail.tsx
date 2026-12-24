import { FolderInput, FolderPlus, GripVertical, SquareKanban } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { keepFocus } from "./input";
import { isKey, keyOf } from "./keys";
import type { Group } from "./model";
import { OfferLine, type OfferLineProps } from "./OfferLine";
import { plural } from "./overview";
import { dragThreshold, dropAt, stepTo } from "./railOrder";
import { PlaceRows, type PlaceRowsProps } from "./PlaceRows";
import { ProjectMark } from "./ProjectMark";
import { Skeleton } from "./Skeleton";
import { ViewFrame, type FrameOf } from "./Slots";
import { StateMark } from "./StateMark";

interface Props extends PlaceRowsProps, OfferLineProps {
  frame: FrameOf;
  /** The Projects in the Operator's order, then Folders; none before the first feed. */
  groups: Group[] | null;
  /** The key of the group on the screen; null in a place of every Project. */
  current: string | null;
  /** The cards of each Project that are not done. */
  cards: Record<string, number>;
  onSelect(key: string): void;
  /** Puts a Project at a place in the list, 0 the first. */
  onMove(name: string, to: number): void;
  /** Opens Add a Project. */
  onAdd(): void;
  onImport(): void;
}

/** A press on a row that may become a drag. */
interface Press {
  from: number;
  y: number;
  moved: boolean;
}

/**
 * The Project rail: the Board and the Overview, then the Projects in the Operator's own order,
 * each with its strongest agent state and its open cards, then Folders under a
 * rule. A row moves by drag, or by Alt+Shift+Up and Down when it has the focus.
 * A click leaves the keys where they are.
 */
export function Rail({ frame, groups, current, cards, place, forYou, onPlace, offers, onOffer, onSelect, onMove, onAdd, onImport }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const press = useRef<Press | null>(null);
  /** A drag just ended: the click that follows it opens nothing. */
  const dragged = useRef(false);
  /** The row that moved by keys keeps the focus. */
  const refocus = useRef<string | null>(null);
  const [drag, setDrag] = useState<{ from: number; before: number } | null>(null);

  useLayoutEffect(() => {
    if (!refocus.current) return;
    list.current?.querySelector<HTMLElement>(`[data-name="${CSS.escape(refocus.current)}"]`)?.focus();
    refocus.current = null;
  });

  const projects = groups?.filter((g) => g.project) ?? [];
  const folders = groups?.find((g) => !g.project);

  const middles = () => [...(list.current?.children ?? [])].map((li) => {
    const r = li.getBoundingClientRect();
    return r.top + r.height / 2;
  });

  const down = (ev: PointerEvent<HTMLLIElement>, from: number) => {
    dragged.current = false;
    if (ev.button !== 0) return;
    press.current = { from, y: ev.clientY, moved: false };
  };
  const move = (ev: PointerEvent<HTMLLIElement>) => {
    const p = press.current;
    if (!p || (!p.moved && Math.abs(ev.clientY - p.y) < dragThreshold)) return;
    // Only a drag takes the pointer: a click must reach the row's button.
    if (!p.moved) ev.currentTarget.setPointerCapture(ev.pointerId);
    p.moved = true;
    setDrag({ from: p.from, before: dropAt(middles(), ev.clientY, p.from).before });
  };
  const up = (ev: PointerEvent) => {
    const p = press.current;
    press.current = null;
    setDrag(null);
    if (!p?.moved) return;
    dragged.current = true;
    const { to } = dropAt(middles(), ev.clientY, p.from);
    if (to !== p.from) onMove(projects[p.from].key, to);
  };
  const cancel = () => {
    press.current = null;
    setDrag(null);
  };
  const keys = (ev: KeyboardEvent, i: number) => {
    const up = isKey(ev, "moveUp");
    if (!up && !isKey(ev, "moveDown")) return;
    ev.preventDefault();
    const to = stepTo(i, up ? -1 : 1, projects.length);
    if (to === i) return;
    refocus.current = projects[i].key;
    onMove(projects[i].key, to);
  };

  /** The drop line: before a row, or after the last; none where the row would not move. */
  const line = (i: number) => {
    if (!drag || drag.before === drag.from || drag.before === drag.from + 1) return "";
    if (drag.before === i) return "drop-before";
    return drag.before === projects.length && i === projects.length - 1 ? "drop-after" : "";
  };

  return (
    <ViewFrame
      view="projects"
      frame={frame}
      className="rail-tool"
      acts={
        <button className="icon-btn" type="button" title="Add a Project" onClick={onAdd}>
          <FolderPlus />
          <span className="visually-hidden">Add a Project</span>
        </button>
      }
    >
      <div className="scroll" onMouseDown={keepFocus}>
        <PlaceRows place={place} forYou={forYou} onPlace={onPlace} />
        {groups === null && <Skeleton />}
        {groups !== null && projects.length === 0 && (
          <div className="empty-state">
            <strong>No Projects yet.</strong>
            <span>Import adds the repositories of a folder that you tick.</span>
            <button className="btn primary" type="button" onClick={onImport}>
              <FolderInput />
              Import Projects
            </button>
            <button className="btn" type="button" onClick={onAdd}>
              <FolderPlus />
              Add one Project
            </button>
          </div>
        )}
        {projects.length > 0 && (
          <ul className={drag ? "rail dragging" : "rail"} ref={list}>
            {projects.map((g, i) => (
              <li
                key={g.key}
                className={[drag?.from === i ? "dragging" : "", line(i)].filter(Boolean).join(" ") || undefined}
                onPointerDown={(ev) => down(ev, i)}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={cancel}
              >
                <button
                  className="row"
                  type="button"
                  data-name={g.key}
                  aria-current={current === g.key}
                  title={g.project?.error ?? g.project?.dir}
                  onClick={() => !dragged.current && onSelect(g.key)}
                  onKeyDown={(ev) => keys(ev, i)}
                >
                  <span className="grip" title={`Drag to move, or ${keyOf("moveUp")} and Down`}>
                    <GripVertical />
                  </span>
                  <StateMark state={g.state} />
                  <ProjectMark project={g.name} named />
                  <span className={g.project?.error ? "name broken" : "name"}>{g.name}</span>
                  {(cards[g.key] ?? 0) > 0 && (
                    <span className="end cards" title={plural(cards[g.key], "open card", "open cards")}>
                      <SquareKanban />
                      {cards[g.key]}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        {folders && (
          <ul className="rail">
            <li>
              <button
                className="row"
                type="button"
                aria-current={current === folders.key}
                title="The sessions in folders outside every Project"
                onClick={() => onSelect(folders.key)}
              >
                <StateMark state={folders.state} />
                <span className="name">{folders.name}</span>
                {folders.sessions.length > 0 && <span className="end">{folders.sessions.length}</span>}
              </button>
            </li>
          </ul>
        )}
        <OfferLine offers={offers} onOffer={onOffer} />
      </div>
    </ViewFrame>
  );
}
