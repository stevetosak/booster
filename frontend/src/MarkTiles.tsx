import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { keepFocus } from "./input";
import { useSelectedInView } from "./popup";
import { nextTile } from "./tiles";
import { useTilePlate } from "./usePlate";

interface TileProps {
  /** What stands large: a Project's mark, or a sign for what has none. */
  mark: ReactNode;
  /** A small sign at its corner: a state, a tick. */
  sign?: ReactNode;
  name: ReactNode;
  chosen: boolean;
  title?: string;
  onPoint(): void;
  onChoose(): void;
}

/** A thing as its mark, large, with its name below. */
export function MarkTile({ mark, sign, name, chosen, title, onPoint, onChoose }: TileProps) {
  return (
    <button type="button" tabIndex={-1} className="mark-tile" aria-current={chosen} title={title} onMouseMove={onPoint} onClick={onChoose}>
      <span className="m">
        {mark}
        {sign}
      </span>
      <span className="name">{name}</span>
    </button>
  );
}

/** Tiles in rows. The plate of the chosen one, with its light, goes on to the next, and stays in view. */
export function MarkTiles({ tiles, at, children }: { tiles: RefObject<HTMLDivElement>; at: number; children: ReactNode }) {
  useTilePlate(tiles);
  useSelectedInView(tiles, at);
  return (
    <div className="mark-tiles" onMouseDown={keepFocus}>
      <div ref={tiles}>{children}</div>
    </div>
  );
}

/** Moves a place among n tiles with the arrow keys; null for another key. */
export function movedInTiles(ev: KeyboardEvent, tiles: HTMLElement | null, at: number, n: number): number | null {
  if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return null;
  const next = nextTile(ev.key, at, n, columnsOf(tiles));
  if (next !== null) ev.preventDefault();
  return next;
}

/** How many tiles stand in a row, which the width of the window says. */
function columnsOf(tiles: HTMLElement | null): number {
  const all = [...(tiles?.querySelectorAll<HTMLElement>(".mark-tile") ?? [])];
  return Math.max(1, all.filter((t) => t.offsetTop === all[0].offsetTop).length);
}
