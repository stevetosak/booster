import type { MouseEvent } from "react";

/** A click that does not take the keys from what has them. */
export function keepFocus(ev: MouseEvent): void {
  ev.preventDefault();
}

/**
 * Whether the keys that copy and paste in every field are the web view's: a text
 * field of the page has the keys, or text of the page is selected. A terminal is
 * neither, since its field is the terminal's own.
 */
export function textHasKeys(): boolean {
  const at = document.activeElement;
  if (at?.closest(".xterm")) return false;
  return !!at?.matches("input, textarea, [contenteditable]") || document.getSelection()?.isCollapsed === false;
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
