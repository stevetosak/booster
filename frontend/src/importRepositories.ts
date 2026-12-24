import type { FolderRow } from "./folders";
import type { AgentChange, ImportPlan, ImportReport, Importable } from "./core";
import { refusalText } from "./kalfa";
import { plural } from "./overview";

/** What can be chosen in the folder on the screen: a repository that is no Project yet, or a folder to go into. */
export type ImportRow = { kind: "repository"; repository: Importable } | { kind: "folder"; folder: FolderRow };

export const canTick = (r: Importable): boolean => !r.project && !r.refused;

/** Those that were added while the island is open keep their places. */
export const importRows = (plan: ImportPlan | undefined, found: readonly FolderRow[], added: readonly string[]): ImportRow[] => [
  ...(plan?.repositories ?? []).filter((r) => !r.project || added.includes(r.project)).map((repository): ImportRow => ({ kind: "repository", repository })),
  ...found.filter((f) => !f.repo).map((folder): ImportRow => ({ kind: "folder", folder })),
];

/** The Projects whose repositories lay in the folder before. */
export const hereAlready = (plan: ImportPlan | undefined, added: readonly string[]): string[] => (plan?.repositories ?? []).flatMap((r) => (r.project && !added.includes(r.project) ? r.project : []));

export function toggled(ticked: readonly string[], id: string): string[] {
  return ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id];
}

/** Only what the folder on the screen shows counts, so a tick of another folder is never added unseen. */
export function pickedIn(plan: ImportPlan | undefined, ticked: readonly string[]): string[] {
  return (plan?.repositories ?? []).filter((r) => canTick(r) && ticked.includes(r.dir)).map((r) => r.dir);
}

export interface ImportResult {
  added: string[];
  /** Why a repository was not added, by its folder. */
  failed: Record<string, string>;
  agents: string[];
  said: string[];
}

export const noResult: ImportResult = { added: [], failed: {}, agents: [], said: [] };

export function withAgent(before: ImportResult, project: string, answer: AgentChange | string): ImportResult {
  const why = typeof answer === "string" ? answer : answer.refused && refusalText(answer.refused, project);
  if (typeof answer === "string" || why) return { ...before, said: [...before.said, `${project} is a Project and has no Agent: ${why}`] };
  return { ...before, agents: [...before.agents, answer.agent.name], said: [...before.said, ...answer.notes.map((n) => `${answer.agent.name}: ${n}`)] };
}

export function withReport(before: ImportResult, report: ImportReport): ImportResult {
  return {
    ...before,
    added: [...before.added, ...report.added.map((p) => p.name)],
    failed: Object.fromEntries(report.skipped.map((s) => [s.dir, s.reason])),
  };
}

export function resultText({ added, failed, agents }: ImportResult): string {
  const n = Object.keys(failed).length;
  const done = added.length > 0 ? `${plural(added.length, "Project", "Projects")} added: ${added.join(", ")}.` : "";
  const not = n > 0 ? `${plural(n, "repository was", "repositories were")} not added.` : "";
  const made = agents.length > 0 ? `${plural(agents.length, "Agent", "Agents")} made: ${agents.join(", ")}.` : "";
  return [done, made, not].filter(Boolean).join(" ");
}
