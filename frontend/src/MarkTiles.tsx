import { Check, X } from "lucide-react";
import type { AriaRole, KeyboardEvent, ReactNode, RefObject } from "react";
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
  /** A word beside the name, quieter. */
  small?: string;
  chosen: boolean;
  /** It is lit as one that gets the yes too, stands back as one that gets none now, or has its colour since the yes. */
  look?: "ticked" | "away" | "here";
  title?: string;
  /** For one that is a box to tick: what a screen reader says of it. */
  role?: AriaRole;
  "aria-checked"?: boolean;
  "aria-disabled"?: boolean;
  "aria-label"?: string;
  /** The pointer moves over it; where a click alone chooses, none. */
  onPoint?(): void;
  onChoose(): void;
}

/** A thing as its mark, large, with its name below. */
export function MarkTile({ mark, sign, name, small, chosen, look, onPoint, onChoose, ...button }: TileProps) {
  return (
    <button type="button" tabIndex={-1} className={look ? `mark-tile ${look}` : "mark-tile"} aria-current={chosen} onMouseMove={onPoint} onClick={onChoose} {...button}>
      <span className="m">
        {mark}
        {sign}
      </span>
      <span className="name">
        {name}
        {small && <small> {small}</small>}
      </span>
    </button>
  );
}

/** The sign of a tile that gets the yes too. */
export const Tick = () => (
  <span className="tick">
    <Check />
  </span>
);

/** The sign of a tile that cannot get it, or did not. */
export const No = () => (
  <span className="tick no">
    <X />
  </span>
);

interface TilesProps {
  tiles: RefObject<HTMLDivElement>;
  at: number;
  /** They have the keys themselves, where no field above them has. */
  haveKeys?: boolean;
  children: ReactNode;
}

/** Tiles in lines. The plate of the chosen one, with its light, goes on to the next, and stays in view. */
export function MarkTiles({ tiles, at, haveKeys, children }: TilesProps) {
  useTilePlate(tiles);
  useSelectedInView(tiles, at);
  return (
    <div className="mark-tiles" onMouseDown={keepFocus}>
      <div ref={tiles} {...(haveKeys && { tabIndex: -1, "data-first": true })}>
        {children}
      </div>
    </div>
  );
}

/**
 * Moves a place among what can be chosen in a box with the arrow keys; null for
 * another key. How many stand in a line the width of the window says. With a
 * field above them -1 is that field.
 */
export function movedInTiles(ev: KeyboardEvent, box: HTMLElement | null, at: number, field = false): number | null {
  if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return null;
  const places = [...(box?.querySelectorAll("[aria-current]") ?? [])].map((el) => el.getBoundingClientRect());
  const next = nextTile(ev.key, at, places, field);
  if (next !== null) ev.preventDefault();
  return next;
}
