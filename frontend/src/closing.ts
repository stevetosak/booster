/** What the window asks before it ends a session. No DOM, no React. */

import type { Core, Session, ShellCommand } from "./core";
import { isEnded } from "./ended";
import { shownOf } from "./model";

/** The question before a session ends, as the dialog has it. */
export interface CloseQuestion {
  kind: "close";
  session: string;
  /** What runs in a shell, which its end would stop; null when the core cannot tell. */
  commands?: ShellCommand[] | null;
}

/**
 * The end of an agent that works or whose program asks would lose its turn, its
 * background tasks would stop, and the prompts that wait in it would never reach
 * it. A question in its last text is no loss: its turn ended.
 */
const losesWork = (s: Session) => (isEnded(s) ? !!s.waiting : works(s));
const works = (s: Session) => s.status?.state === "working" || s.status?.state === "waiting" || !!shownOf(s)?.background || !!s.waiting;

/**
 * The question for the end of a session, or null when it ends at once: an
 * agent that has no turn and no prompt waiting, and a shell at its prompt. The
 * core reads a shell's commands now. When it cannot, as a core from before
 * this request, the window asks too, since a command that ended does not come
 * back.
 */
export async function closeQuestion(s: Session, core: Pick<Core, "commands">): Promise<CloseQuestion | null> {
  if (s.kind !== "shell") return losesWork(s) ? { kind: "close", session: s.id } : null;
  const commands = await core.commands(s.id).catch(() => null);
  return commands?.length === 0 ? null : { kind: "close", session: s.id, commands };
}
