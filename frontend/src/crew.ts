/** The sessions of the agents' room: whose room it is, and the order in which the keys move among them. No DOM, no React. */

import type { Project, Session, TreeAgent } from "./core";
import { placesOf, type Group, type Place } from "./model";
import type { TreeGroup, TreeView } from "./tree";

export interface Crew {
  /** The Agent whose room it is; none for sessions that no Agent owns. */
  agent?: TreeAgent;
  /** The Agent's main session, while it has one. */
  main?: Session;
  /** Its other sessions in the tree's order; with no Agent, the sessions of the Project or of Folders. */
  others: Session[];
}

/**
 * The crew of a session, or of a group with none chosen. A session that the
 * tree has not placed (a shell, or one that just started) belongs to the Agent
 * it names, else to the owner of its Project.
 */
export function crewOf(view: TreeView | null, group: Group | null, session: Session | null): Crew {
  const owner = ownerOf(view, group, session);
  if (!owner) return { others: group?.sessions ?? [] };
  const main = owner.main?.session;
  return { agent: owner.agent, main, others: sessionsOf(owner).filter((s) => s.id !== main?.id) };
}

function ownerOf(view: TreeView | null, group: Group | null, session: Session | null): TreeGroup | undefined {
  if (!view) return undefined;
  if (session) {
    if (view.folders.rows.some((r) => r.session.id === session.id)) return undefined;
    const placed = view.groups.find((g) => sessionsOf(g).some((s) => s.id === session.id));
    const named = session.kalfaAgent && view.groups.find((g) => g.agent.name === session.kalfaAgent);
    if (placed || named) return placed || named || undefined;
  }
  const project = group?.project?.name;
  return project === undefined ? undefined : view.groups.find((g) => g.agent.repositories.some((r) => r.project === project));
}

/** An Agent's sessions from the top of its group to the foot: a thread's heading stands for the session on it. */
function sessionsOf(g: TreeGroup): Session[] {
  const all = [g.main?.session, ...g.line.map((r) => r.session), ...g.branches.flatMap((b) => [b.session, ...b.rows.map((r) => r.session)])];
  return [...new Map(all.filter((s) => s !== undefined).map((s) => [s.id, s])).values()];
}

/** Every session of a crew, the main one first. */
export function membersOf(crew: Crew): Session[] {
  return crew.main ? [crew.main, ...crew.others] : crew.others;
}

/** The session of Alt and a digit, from 0: the first is the Agent's main session, also when it has none now. */
export function seatOf(crew: Crew, index: number): Session | undefined {
  if (!crew.agent) return crew.others[index];
  return index === 0 ? crew.main : crew.others[index - 1];
}

/** What New session offers: whose checkouts they are, and the checkouts. */
export interface StartPlaces {
  name: string;
  places: Place[];
}

/**
 * Where a new session of a group can start: in the checkouts of every
 * repository of its Agent, the group's own first, or in those of a Project that
 * no Agent owns. Null for Folders, which asks for a folder.
 */
export function startPlaces(group: Group | null, agent: TreeAgent | undefined, projects: readonly Project[], preferred: string | undefined): StartPlaces | null {
  const own = group?.project;
  if (!own) return null;
  const others = (agent?.repositories ?? []).flatMap((r) => projects.find((p) => p.name === r.project && p.name !== own.name) ?? []);
  if (!agent || others.length === 0) return { name: agent?.name ?? own.name, places: placesOf(own, preferred) };
  return { name: agent.name, places: [own, ...others].flatMap((p) => placesOf(p, preferred).map((place) => ({ ...place, repository: p.name }))) };
}
