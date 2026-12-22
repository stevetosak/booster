import type { RestartHold, RestartPlan, Session } from "./core";
import { tabTitle } from "./model";
import { plural } from "./overview";

export interface HeldSession {
  id: string;
  name: string;
  why: string;
}

const whys: Record<RestartHold, string> = {
  turn: "its turn is not at its end",
  question: "it asks you something",
  draft: "it holds text that is not sent",
  panel: "a menu or another panel is open in it",
  quiet: "it goes in a moment",
  queue: "a close comes first",
  background: "background tasks run in it",
  wakeup: "it planned to wake itself",
  trial: "it goes once the first one is back",
  program: "its program is not found now",
};

const harnessNames: Record<string, string> = { claude: "Claude Code", pi: "pi" };

export const agentsOnly = (sessions: readonly Session[]) => sessions.filter((s) => s.kind !== "shell");

export const restartsDue = (sessions: readonly Session[]) => sessions.filter((s) => s.restart);

const held = (s: Session, hold: RestartHold): HeldSession => ({ id: s.id, name: tabTitle(s), why: whys[hold] ?? hold });

export const heldNow = (sessions: readonly Session[]) => sessions.flatMap((s) => (s.restart ? [held(s, s.restart)] : []));

export function heldIn(plan: RestartPlan, sessions: readonly Session[]): HeldSession[] {
  return plan.sessions.flatMap(({ session, holds }) => {
    const s = sessions.find((one) => one.id === session);
    return s && holds && holds !== "quiet" ? [held(s, holds)] : [];
  });
}

export function harnessText(plan: RestartPlan): string {
  return plan.harnesses.map((h) => `${harnessNames[h.id] ?? h.id} ${h.version ?? ""}`.trim()).join(" and ");
}

export function harnessFault(plan: RestartPlan): string {
  const missing = plan.harnesses.find((h) => !h.found);
  return missing ? (missing.fault ?? `${harnessNames[missing.id] ?? missing.id} is not found on the PATH.`) : "";
}

export function readyText(count: number, held: number): string {
  if (count === 0) return "None can restart at once.";
  if (held === 0) return count === 1 ? "It restarts at once." : `All ${count} restart at once.`;
  return `${plural(count, "session restarts", "sessions restart")} at once.`;
}
