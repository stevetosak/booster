/**
 * The keys the shell takes before the page sees them. Wails' GTK window takes
 * Ctrl+Z and Ctrl+Shift+Z for the web view's own undo and redo of a text
 * field, which the editor reads as a new edit and which a terminal never
 * gets; booster's window hands them to the page instead (internal/window),
 * and the page sends each to what has the keys. On macOS they come from Undo
 * and Redo in the menu bar, which has Cmd+Z and Cmd+Shift+Z for what the page
 * leaves; Ctrl+Z is a key like any other there, and the terminal gets it.
 */

import type { Kind } from "./core";
import { system, type System } from "./system";

export type ShellKey = "undo" | "redo";

export const shellKeys: readonly ShellKey[] = ["undo", "redo"];

/** Something that may have the keys: it takes a key when it has them. */
export interface KeyOwner {
  take(key: ShellKey): boolean;
}

/** Sends a key to the first owner that takes it, else to the text field that has the keys. */
export function routeShellKey(key: ShellKey, owners: readonly KeyOwner[], field: (key: ShellKey) => void): void {
  if (!owners.some((o) => o.take(key))) field(key);
}

/**
 * What a terminal sends to its program for the key, or null for nothing.
 * Ctrl+Z is SUB with Shift or without, which a shell takes for job control; an
 * agent gets nothing (withheld). An undo on macOS is no key of a terminal.
 */
export function terminalInput(kind: Kind, _key: ShellKey, on: System = system): string | null {
  return on === "linux" && kind === "shell" ? "\x1a" : null;
}

/**
 * Whether a key that came to the page must not go to the program: Ctrl+Z to an
 * agent. The core runs an agent with no shell above it, and Claude Code takes
 * SUB as a suspend, leaves its screen and waits for a SIGCONT that nothing
 * sends. The terminal reads a letter by its keyCode, so this does too.
 */
export function withheld(kind: Kind, ev: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "metaKey" | "keyCode">): boolean {
  return kind !== "shell" && ev.ctrlKey && !ev.altKey && !ev.metaKey && ev.keyCode === 90;
}
