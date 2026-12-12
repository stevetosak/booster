/** The menu of a session in the Agents tree. No DOM, no React. */

import type { Session } from "./core";
import { folders } from "./model";

export type SessionCommand = "rename" | "close" | "new";

export interface SessionMenuEntry {
  command: SessionCommand;
  label: string;
  keys?: string;
  ruleAbove?: boolean;
}

export function sessionMenu(session: Session): SessionMenuEntry[] {
  return [
    { command: "rename", label: "Rename", keys: "Ctrl+Shift+R" },
    { command: "close", label: "Close", keys: "Ctrl+Shift+W", ruleAbove: true },
    { command: "new", label: session.project ? "New session in this checkout" : "New session in this folder", ruleAbove: true },
  ];
}

/** Where a new session beside this one starts: its group, and its checkout, or in Folders its folder. */
export function beside(session: Session): { group: string; dir?: string } {
  return session.project ? { group: session.project, dir: session.worktree } : { group: folders, dir: session.dir };
}
