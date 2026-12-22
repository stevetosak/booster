import type { RestartHold, RestartPlan, Session } from "./core";
import { sessionState, tabTitle } from "./model";

export interface RestartRow {
  id: string;
  name: string;
  state: string;
  when: string;
}

const whens: Record<RestartHold, string> = {
  turn: "when its turn ends",
  question: "after your answer",
  draft: "after you send or clear its text",
  panel: "after you close its menu or panel",
  quiet: "in a moment",
  queue: "after the close that waits",
  background: "after its background tasks",
  wakeup: "after its planned wakeup",
  trial: "once the first one is back",
  program: "once its program is found",
};

const harnessNames: Record<string, string> = { claude: "Claude Code", pi: "pi" };

export const agentsOnly = (sessions: readonly Session[]) => sessions.filter((s) => s.kind !== "shell");

export const restartsDue = (sessions: readonly Session[]) => sessions.filter((s) => s.restart);

const row = (s: Session, hold?: RestartHold): RestartRow => ({ id: s.id, name: tabTitle(s), state: sessionState(s), when: hold ? (whens[hold] ?? hold) : "" });

export const heldNow = (sessions: readonly Session[]) => sessions.flatMap((s) => (s.restart ? [row(s, s.restart)] : []));

export function rowsOf(plan: RestartPlan, sessions: readonly Session[]): { held: RestartRow[]; ready: RestartRow[] } {
  const rows = plan.sessions.flatMap(({ session, holds }) => {
    const s = sessions.find((one) => one.id === session);
    return s ? [row(s, holds === "quiet" ? undefined : holds)] : [];
  });
  return { held: rows.filter((r) => r.when), ready: rows.filter((r) => !r.when) };
}

export function harnessText(plan: RestartPlan): string {
  return plan.harnesses.map((h) => `${harnessNames[h.id] ?? h.id} ${h.version ?? ""}`.trim()).join(" and ");
}

export function harnessFault(plan: RestartPlan): string {
  const missing = plan.harnesses.find((h) => !h.found);
  return missing ? (missing.fault ?? `${harnessNames[missing.id] ?? missing.id} is not found on the PATH.`) : "";
}
