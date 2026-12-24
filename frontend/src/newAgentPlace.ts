import type { GitHubRepository, NewAgentPlace, NewAgentPlan } from "./core";
import type { Marks } from "./match";

export type Way = "folder" | "github";

export interface Typed {
  way: Way;
  dir: string;
  from: string;
  into: string;
  name: string | null;
  repository: { of: string; name: string } | null;
  github: { of: string; on: boolean } | null;
}

const subjectOf = (t: Typed) => (t.way === "folder" ? t.dir : t.from);

/** What it is made of stands whole: a folder, or a repository with its owner. */
export const isWhole = (t: Typed): boolean => (t.way === "folder" ? t.dir !== "" : /[^/]\/[^/]/.test(t.from));

export function placeOf(t: Typed): NewAgentPlace | null {
  const subject = subjectOf(t);
  if (!isWhole(t)) return null;
  return {
    dir: t.way === "folder" ? t.dir : t.into,
    from: t.way === "folder" ? "" : t.from,
    name: t.name ?? "",
    github: !t.github || (t.github.on && t.github.of !== subject) ? "" : t.github.on ? "on" : "off",
    repository: t.repository?.of === subject ? t.repository.name : "",
  };
}

export const withSwitch = (t: Typed, on: boolean): Typed => ({ ...t, github: { of: subjectOf(t), on } });
export const withRepository = (t: Typed, name: string): Typed => ({ ...t, repository: { of: subjectOf(t), name } });

export const saidYesTo = (t: Typed, plan: NewAgentPlan): Typed => (plan.github?.on ? withSwitch(t, true) : t);

export function shownOf(place: NewAgentPlace, plan: NewAgentPlan): NewAgentPlace {
  return { ...place, github: plan.github ? (plan.github.on ? "on" : "off") : place.github };
}

export interface RepositoryRow extends GitHubRepository {
  marks: Marks;
}

const rowsAtMost = 50;

export function repositoryRows(typed: string, all: readonly GitHubRepository[]): RepositoryRow[] {
  const part = typed.trim().toLowerCase();
  return all
    .flatMap((r) => {
      const start = r.name.toLowerCase().indexOf(part);
      return start < 0 ? [] : [{ ...r, marks: part ? [{ start, end: start + part.length }] : [] }];
    })
    .slice(0, rowsAtMost);
}
