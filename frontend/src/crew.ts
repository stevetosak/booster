/** The sessions of the agents' room: whose room it is, and the order in which the keys move among them. No DOM, no React. */

import type { AgentsTree, Project, Session, TreeAgent } from "./core";
import { checkoutName, placesOf, type Group, type Place } from "./model";
import { liveIn, projectOfAgent, rowsOf, type TreeGroup, type TreeView } from "./tree";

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
 * tree has not placed, since it just started, belongs to the Agent it names,
 * else to the owner of its Project.
 */
export function crewOf(view: TreeView | null, group: Group | null, session: Session | null): Crew {
  const owner = ownerOf(view, group, session);
  if (!owner) return { others: ofNoAgent(view, group) };
  const main = owner.main?.session;
  return { agent: owner.agent, main, others: sessionsOf(owner).filter((s) => s.id !== main?.id) };
}

function ofNoAgent(view: TreeView | null, group: Group | null): Session[] {
  const inGroup = group?.sessions ?? [];
  const own = view?.projects.find((p) => p.project.name === group?.project?.name);
  if (!view || !own) return inGroup;
  const rows = liveIn(own.rows);
  const placed = new Set([...rows, ...view.groups.flatMap(sessionsOf)].map((s) => s.id));
  return [...rows, ...inGroup.filter((s) => !placed.has(s.id))];
}

function ownerOf(view: TreeView | null, group: Group | null, session: Session | null): TreeGroup | undefined {
  if (!view) return undefined;
  if (session) {
    if ([...view.projects, view.folders].some((g) => g.rows.some((r) => r.session.id === session.id))) return undefined;
    const placed = view.groups.find((g) => sessionsOf(g).some((s) => s.id === session.id));
    const named = session.kalfaAgent && view.groups.find((g) => g.agent.name === session.kalfaAgent);
    if (placed || named) return placed || named || undefined;
  }
  const project = group?.project?.name;
  return project === undefined ? undefined : view.groups.find((g) => g.agent.repositories.some((r) => r.project === project));
}

/** An Agent's sessions from the top of its group to the foot: a thread's heading stands for the session on it. */
function sessionsOf(g: TreeGroup): Session[] {
  const all = [g.main?.session, ...liveIn(g.line), ...g.branches.flatMap((b) => [b.session, ...liveIn(rowsOf(b))])];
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

/**
 * The Agent that a Project's row in Switch Project opens: the one whose store
 * the Project is, while no main session of it lives. An Agent's other
 * repositories open as Projects only.
 */
export function agentToOpen(tree: AgentsTree, project: string, live: readonly Session[]): TreeAgent | undefined {
  const agent = tree.agents.find((a) => a.store !== undefined && a.repositories.some((r) => r.key === a.store && r.project === project));
  return agent && live.some((s) => s.kalfaAgent === agent.name && s.kalfaRole === "main") ? undefined : agent;
}

/** What New session offers: whose checkouts they are, and the checkouts. */
export interface StartPlaces {
  name: string;
  /** The Project whose mark stands for them: the Agent's own, as in the tree. */
  project: string;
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
  const others = repositoriesOf(agent, projects).filter((p) => p.name !== own.name);
  const home = agent && projectOfAgent(agent);
  const named = (p: Project) => others.length > 0 && p.name !== home;
  return {
    name: agent?.name ?? own.name,
    project: home ?? own.name,
    places: [own, ...others].flatMap((p) => placesOf(p, preferred).map((place) => (named(p) ? { ...place, repository: p.name } : place))),
  };
}

/** The Projects of an Agent's repositories, in the registry's order. */
function repositoriesOf(agent: TreeAgent | undefined, projects: readonly Project[]): Project[] {
  return (agent?.repositories ?? []).flatMap((r) => projects.find((p) => p.name === r.project) ?? []);
}

/** A checkout that the code room can show. */
export interface CheckoutRow {
  project: string;
  dir: string;
  /** Its branch, or its folder's name with none. */
  branch: string;
  /** "booster", or "booster · feat/shells". */
  name: string;
  /** How many agents run in it. */
  agents: number;
}

/**
 * The checkouts that the code room's picker lists: those of every repository of
 * the Agent, or of the Project on the screen when no Agent owns it, the main
 * one of each first. The order stays the same whichever one the room shows.
 */
export function checkoutsOf(own: Project, agent: TreeAgent | undefined, projects: readonly Project[], sessions: readonly Session[]): CheckoutRow[] {
  const owned = repositoriesOf(agent, projects);
  const all = owned.some((p) => p.name === own.name) ? owned : [own, ...owned];
  return all.flatMap((p) =>
    placesOf(p, p.dir).map(({ dir, label }): CheckoutRow => ({ project: p.name, dir, branch: label, name: checkoutName(p, dir, label), agents: sessions.filter((s) => s.worktree === dir).length })),
  );
}
