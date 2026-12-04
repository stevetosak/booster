/**
 * The keys the shell takes before the page sees them. Wails' GTK window takes
 * Ctrl+Z and Ctrl+Shift+Z for the web view's own undo and redo of a text
 * field, which the editor reads as a new edit and which a terminal never
 * gets; booster's window hands them to the page instead (internal/window),
 * and the page sends each to what has the keys.
 */

import type { Kind } from "./core";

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
 * Ctrl+Z is SUB with Shift or without, which a shell takes for job control.
 * An agent gets nothing: the core runs it with no shell above it, and Claude
 * Code takes SUB as a suspend, leaves its screen and waits for a SIGCONT that
 * nothing sends.
 */
export function terminalInput(kind: Kind, _key: ShellKey): string | null {
  return kind === "shell" ? "\x1a" : null;
}
