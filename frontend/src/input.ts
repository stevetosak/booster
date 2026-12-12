import type { MouseEvent } from "react";

/** A click that does not take the keys from what has them. */
export function keepFocus(ev: MouseEvent): void {
  ev.preventDefault();
}

/**
 * Takes the whole key. A dialog that closes on a key gives the focus back to
 * the terminal at once, and WebKit delivers the rest of the key to what has
 * the focus then: without this, the program gets the Esc or the Enter too.
 */
export function takeKey(ev: Pick<Event, "preventDefault" | "stopPropagation">): void {
  ev.preventDefault();
  ev.stopPropagation();
}
