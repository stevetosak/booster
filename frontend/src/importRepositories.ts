import type { FolderRow } from "./folders";
import type { ImportPlan, ImportReport, Importable } from "./core";
import { plural } from "./overview";

export type ImportRow = { kind: "repository"; repository: Importable } | { kind: "folder"; folder: FolderRow };

export const canTick = (r: Importable): boolean => !r.project && !r.refused;

export function importRows(plan: ImportPlan | undefined, found: readonly FolderRow[]): ImportRow[] {
  return [
    ...(plan?.repositories ?? []).map((repository): ImportRow => ({ kind: "repository", repository })),
    ...found.filter((f) => !f.repo).map((folder): ImportRow => ({ kind: "folder", folder })),
  ];
}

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
}

export const noResult: ImportResult = { added: [], failed: {} };

export function withReport(before: ImportResult, report: ImportReport): ImportResult {
  return {
    added: [...before.added, ...report.added.map((p) => p.name)],
    failed: Object.fromEntries(report.skipped.map((s) => [s.dir, s.reason])),
  };
}

export function resultText({ added, failed }: ImportResult): string {
  const n = Object.keys(failed).length;
  const done = added.length > 0 ? `${plural(added.length, "Project", "Projects")} added: ${added.join(", ")}.` : "";
  const not = n > 0 ? `${plural(n, "repository was", "repositories were")} not added.` : "";
  return [done, not].filter(Boolean).join(" ");
}
