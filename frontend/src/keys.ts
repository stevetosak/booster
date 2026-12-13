/** The window's own keys. Every other key belongs to the program. */

import type { ViewId } from "./views";

export type Command =
  | { do: "switch" | "new" | "close" | "overview" | "search" | "nextWaiting" | "copy" | "paste" | "rename" | "deliver" | "note" | "notes" | "room" | "save" | "recent" | "everywhere" | "addProject" | "resetLayout" | "settings" | "settingsFile" }
  /** In the Shells view: opens the shell of the checkout on the screen, or sets the view to follow the session again. */
  | { do: "shell" | "followSession" }
  /** In the code room: the list of checkouts. */
  | { do: "checkout" }
  /** In Notes: sends the chosen notes to a running session or starts one with them, or edits, closes or brings back the note on the right. */
  | { do: "sendNotes" | "startNotes" | "editNote" | "noteDone" | "noteBack" }
  /** In Files and Changes: numbers the files that a session wrote or shows them as before, or opens the list of the sessions that wrote. */
  | { do: "writtenOrder" | "orderSession" }
  /** Opens a view in the place, or folds it. */
  | { do: "view"; view: ViewId }
  /** The Agent's main session, or another of its sessions, by its place from 0; in the code room, a file's tab. */
  | { do: "tab"; index: number }
  /** The session after the one on the screen, or before it; in the code room, the file. */
  | { do: "step"; step: 1 | -1 }
  /** The next change of a review, or the one before. */
  | { do: "change"; step: 1 | -1 }
  /** The review's file in the editor, at the same line. */
  | { do: "edit" }
  /** Back to the place before the last jump in the code, or forward again. */
  | { do: "travel"; step: 1 | -1 };

export type Key = Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

const withCtrlShift: Record<string, Command> = {
  KeyP: { do: "switch" },
  KeyT: { do: "new" },
  KeyW: { do: "close" },
  KeyO: { do: "overview" },
  KeyB: { do: "overview" }, // until the Board of cards takes it
  KeyF: { do: "search" },
  KeyJ: { do: "nextWaiting" },
  KeyC: { do: "copy" },
  KeyV: { do: "paste" },
  KeyR: { do: "rename" },
  KeyD: { do: "deliver" },
  KeyN: { do: "note" },
  KeyM: { do: "notes" },
  KeyE: { do: "recent" },
  Digit1: { do: "view", view: "agents" },
  Digit2: { do: "view", view: "files" },
  Digit3: { do: "view", view: "changes" },
  Digit4: { do: "view", view: "activity" },
  Digit5: { do: "view", view: "notes" },
  KeyY: { do: "view", view: "ask" },
  Backquote: { do: "view", view: "shells" },
  Space: { do: "room" },
  Tab: { do: "step", step: -1 },
};

/**
 * The command of a key, or null. The physical key counts, not its character,
 * so that the keys are the same with a Cyrillic layout.
 */
export function commandOf(k: Key): Command | null {
  if (k.metaKey) return null;
  if (k.ctrlKey && k.shiftKey && !k.altKey) return withCtrlShift[k.code] ?? null;
  if (k.ctrlKey && !k.shiftKey && !k.altKey && k.code === "Tab") return { do: "step", step: 1 };
  // The window takes them only in the code room: in a terminal they belong to the program.
  if (k.ctrlKey && !k.shiftKey && !k.altKey && k.code === "KeyS") return { do: "save" };
  if (k.ctrlKey && !k.shiftKey && !k.altKey && k.code === "KeyE") return { do: "recent" };
  // GNOME's key for Preferences; a terminal has no code for it.
  if (k.ctrlKey && !k.shiftKey && !k.altKey && k.code === "Comma") return { do: "settings" };
  // The window takes it only in a review: elsewhere it belongs to the program.
  if (k.code === "F7" && !k.ctrlKey && !k.altKey) return { do: "change", step: k.shiftKey ? -1 : 1 };
  if (k.code === "F4" && !k.ctrlKey && !k.altKey && !k.shiftKey) return { do: "edit" };
  // The window takes them only in the code room.
  if (k.ctrlKey && k.altKey && !k.shiftKey && (k.code === "ArrowLeft" || k.code === "ArrowRight")) return { do: "travel", step: k.code === "ArrowLeft" ? -1 : 1 };
  const digit = /^Digit([1-9])$/.exec(k.code);
  if (digit && k.altKey && !k.ctrlKey && !k.shiftKey) return { do: "tab", index: Number(digit[1]) - 1 };
  return null;
}

/** How soon a second Shift must follow the first, in ms. */
export const doubleShiftWithin = 400;

/**
 * Finds Shift pressed twice with no other key between, which opens Search
 * Everywhere. It reads every key down and gives true on the second Shift.
 */
export class DoubleShift {
  private last = -Infinity;

  down(k: Pick<KeyboardEvent, "key" | "repeat" | "ctrlKey" | "altKey" | "metaKey">, now: number): boolean {
    if (k.key !== "Shift" || k.ctrlKey || k.altKey || k.metaKey) {
      this.last = -Infinity;
      return false;
    }
    if (k.repeat) return false; // held down: still the same press
    const twice = now - this.last <= doubleShiftWithin;
    this.last = twice ? -Infinity : now;
    return twice;
  }
}
