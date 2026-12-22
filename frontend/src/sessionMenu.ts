/** The menus of a session in the Agents tree, live or finished. No DOM, no React. */

import type { FinishedSession, Session } from "./core";
import { isEnded } from "./ended";
import { keyOf } from "./keys";
import { folders } from "./model";

export type SessionCommand = "bringBack" | "rename" | "close" | "new" | "removeAgent";

export type AgentCommand = "open" | "removeAgent";

export type FinishedCommand = "open" | "takeAway";

export interface SessionMenuEntry<C extends string = SessionCommand> {
  command: C;
  label: string;
  keys?: string;
  ruleAbove?: boolean;
}

export function sessionMenu(session: Session): SessionMenuEntry[] {
  return [
    ...(isEnded(session) ? [{ command: "bringBack" as const, label: "Bring it back" }] : []),
    { command: "rename", label: "Rename", keys: keyOf("rename") },
    { command: "close", label: "Close", keys: keyOf("close"), ruleAbove: true },
    { command: "new", label: session.project ? "New session in this checkout" : "New session in this folder", ruleAbove: true },
    ...(session.kalfaAgent && session.kalfaRole === "main" ? [removal(session.kalfaAgent)] : []),
  ];
}

const removal = (agent: string) => ({ command: "removeAgent" as const, label: `Remove the Agent ${agent}…`, ruleAbove: true });

export const agentMenu = (agent: string): SessionMenuEntry<AgentCommand>[] => [{ command: "open", label: "Start its main session" }, removal(agent)];

/** The menu of a finished session: there is no session to act on, only its result and its row. */
export function finishedMenu(f: FinishedSession): SessionMenuEntry<FinishedCommand>[] {
  const open = f.for ? "Open the session that got its result" : f.kalfaAgent ? `Start ${f.kalfaAgent}'s main session` : "";
  return [...(open ? [{ command: "open" as const, label: open }] : []), { command: "takeAway", label: "Take away", keys: "Delete", ruleAbove: open !== "" }];
}

/** Where a new session beside this one starts: its group, and its checkout, or in Folders its folder. */
export function beside(session: Session): { group: string; dir?: string } {
  return session.project ? { group: session.project, dir: session.worktree } : { group: folders, dir: session.dir };
}
