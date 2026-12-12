/** What the window shows, worked out from the feed. No DOM, no React. */

import type { AgentStatus, Feed, Kind, Project, Session } from "./core";
import { matchItems, type Matched } from "./match";

/** The key of Folders: the group of the sessions in no Project. */
export const folders = "";

/** A Project, or Folders, with its sessions. */
export interface Group {
  key: string;
  name: string;
  project: Project | null;
  sessions: Session[];
  state: GroupState;
}

/** The strongest state of a group's agents, or that it has none. */
export type GroupState = "waiting" | "working" | "idle" | "none";

export const kindNames: Record<Kind, string> = { claude: "Claude Code", pi: "pi", shell: "shell" };

/** The Projects in the Operator's order, then Folders. */
export function groupsOf(feed: Feed): Group[] {
  const groups = feed.projects.map((p) => group(p.name, p.name, p, feed.sessions));
  return [...groups, group(folders, "Folders", null, feed.sessions)];
}

function group(key: string, name: string, project: Project | null, all: Session[]): Group {
  const sessions = all.filter((s) => (s.project ?? folders) === key);
  return { key, name, project, sessions, state: strongest(sessions) };
}

/** The strongest state of the sessions' agents: waiting, then working, then idle. */
export function strongest(sessions: Session[]): GroupState {
  const states = sessions.map((s) => s.status?.state);
  if (states.includes("waiting")) return "waiting";
  if (states.includes("working")) return "working";
  return states.some((s) => s !== undefined) ? "idle" : "none";
}

/**
 * A session's name: the Operator's, else what the program calls itself. Of
 * the title that a shell's prompt sets ("user@host: folder") the folder's
 * name counts.
 */
export function tabTitle(s: Session): string {
  const prompt = s.kind === "shell" ? /^[^\s@]+@[^\s:]+: ?(\S.*)$/.exec(s.title) : null;
  return s.name || (prompt ? baseName(prompt[1]) : s.title) || kindNames[s.kind];
}

export function statusText(status: AgentStatus | undefined): string {
  if (!status) return "";
  if (status.detail) return `${status.state}: ${status.detail}`;
  if (status.background) return `${status.state}, ${status.background} in the background`;
  return status.state;
}

/** The mark of a session: its agent's state, a ring for a shell, none for an agent that has not reported yet. */
export function sessionState(s: Session): AgentStatus["state"] | "shell" | "none" {
  return s.status?.state ?? (s.kind === "shell" ? "shell" : "none");
}

/** How many agents work and how many wait. */
export function stateCounts(sessions: Session[]): { working: number; waiting: number } {
  const count = (state: string) => sessions.filter((s) => s.status?.state === state).length;
  return { working: count("working"), waiting: count("waiting") };
}

/**
 * The branch and folder that the window names for a group: those of the
 * session on the screen, else of the Project's main checkout. Folders has no
 * branch, and no folder of its own.
 */
export function placeOf(group: Group, shown: Session | null): { branch: string; dir: string } {
  if (!group.project) return { branch: "", dir: shown?.dir ?? "" };
  if (shown?.worktree) return { branch: shown.branch ?? "", dir: shown.worktree };
  return placeAt(group.project, group.project.dir);
}

/** Closing an agent that works or waits would lose its turn. */
export function needsConfirm(s: Session): boolean {
  return s.status?.state === "working" || s.status?.state === "waiting";
}

/**
 * The next session that waits for the Operator, in the order of the groups
 * and from the current one on; null when no other one waits.
 */
export function nextWaiting(groups: Group[], current: string | null): string | null {
  const all = groups.flatMap((g) => g.sessions);
  const from = all.findIndex((s) => s.id === current);
  const after = [...all.slice(from + 1), ...all.slice(0, Math.max(from, 0))];
  return after.find((s) => s.status?.state === "waiting")?.id ?? null;
}

/** The one that is step places after the current one, around the end; by their ids. */
export function neighbor(ids: string[], current: string | null, step: number): string | null {
  if (ids.length === 0) return null;
  const i = ids.indexOf(current ?? "");
  if (i < 0) return ids[0];
  return ids[(i + step + ids.length) % ids.length];
}

/**
 * What to show once the chosen session is gone: the one that took its place in
 * the list, or the one before it at the end.
 */
export function afterClose(before: string[], now: string[], chosen: string | undefined): string | undefined {
  if (chosen !== undefined && now.includes(chosen)) return chosen;
  const i = before.indexOf(chosen ?? "");
  return now[Math.min(Math.max(i, 0), now.length - 1)];
}

/** The groups whose name matches a query, the best first; Folders stays last. */
export function matchGroups(groups: Group[], query: string): Matched<Group>[] {
  const found = matchItems(groups, query, (g) => ({ label: g.name }));
  return [...found.filter((m) => m.item.project), ...found.filter((m) => !m.item.project)];
}

/** A checkout of a Project by its name: "booster" for the main one, "booster · feat/shells" for another. */
export function checkoutName(project: Project, dir: string, branch: string | undefined): string {
  return dir === project.dir ? project.name : `${project.name} · ${branch || baseName(dir)}`;
}

/** The branch and folder of one checkout of a Project. */
export function placeAt(project: Project, dir: string): { branch: string; dir: string } {
  return { branch: project.worktrees?.find((w) => w.dir === dir)?.branch ?? "", dir };
}

/** The checkout is there: it is the main one, or git lists it with its folder. A list that git did not give says nothing. */
export function hasCheckout(project: Project, dir: string): boolean {
  return dir === project.dir || !project.worktrees || project.worktrees.some((w) => w.dir === dir && !w.bare && !w.prunable);
}

/** A place where a new session may start. */
export interface Place {
  dir: string;
  label: string;
  /** Its Project, where the places are of several. */
  repository?: string;
}

/** A Project's checkouts, the preferred folder's one first. */
export function placesOf(project: Project, preferred: string | undefined): Place[] {
  const places = (project.worktrees ?? [])
    .filter((w) => !w.bare && !w.prunable)
    .map((w) => ({ dir: w.dir, label: w.branch || baseName(w.dir) }));
  if (places.length === 0) return [{ dir: project.dir, label: baseName(project.dir) }];
  return [...places.filter((p) => p.dir === preferred), ...places.filter((p) => p.dir !== preferred)];
}

export function baseName(dir: string): string {
  return dir.split("/").filter(Boolean).pop() ?? dir;
}

/** A folder with the home folder as "~". */
export function shortDir(dir: string, home: string): string {
  if (!home || home === "/") return dir;
  if (dir === home) return "~";
  return dir.startsWith(home + "/") ? "~" + dir.slice(home.length) : dir;
}

/** An absolute folder from what the Operator typed; "~" is the home folder. */
export function fullDir(text: string, home: string): string {
  const dir = text.trim();
  if (dir === "~") return home;
  return dir.startsWith("~/") ? home + dir.slice(1) : dir;
}

/**
 * How the code room reaches a checkout of a group: as it is ({}), through a
 * session in that checkout, which the agents' room then shows, as a checkout
 * with none, or not at all (null) for one that is gone. now is the folder of
 * the checkout it shows.
 */
export function reachOf(group: Group, now: string, dir: string): { session?: string; dir?: string } | null {
  if (!group.project) return null;
  if (now === dir) return {};
  const there = group.sessions.find((s) => s.worktree === dir);
  if (there) return { session: there.id };
  return hasCheckout(group.project, dir) ? { dir } : null;
}

/** What a group holds, as "3 sessions, 1 waits". */
export function groupSummary(g: Group): string {
  const n = g.sessions.length;
  if (n === 0) return "no sessions";
  const waiting = stateCounts(g.sessions).waiting;
  const sessions = `${n} ${n === 1 ? "session" : "sessions"}`;
  return [g.project ? sessions : `${sessions} outside every Project`, waiting ? `${waiting} ${waiting === 1 ? "waits" : "wait"}` : ""].filter(Boolean).join(", ");
}
