/** The first setup as the page tells of it: its steps, and what each tool gives. No DOM, no React. */

import type { KalfaState, SetupState, SetupStep, SetupTool } from "./core";
import { isOn } from "./kalfa";
import { plural } from "./overview";

export type StepId = "tools" | "projects" | "repositories" | "agents" | "modules" | "session";

export interface StepWords {
  title: string;
  /** What the person gets from it, in one or two sentences. */
  gives: string;
}

/** A later step gets its words here and its controls in stepBodies (SetupPage.tsx); one that the core names and this page does not know is left out. */
export const stepWords: Record<StepId, StepWords> = {
  tools: { title: "Tools", gives: "booster runs these programs for you. It installs nothing by itself: copy a command, and run it in a shell." },
  projects: { title: "Your Projects", gives: "A Project is a git repository on this machine. booster opens it by name, with its agents and its code side by side." },
  repositories: { title: "Repositories that are not here", gives: "kalfa lists these repositories for your agents, and this machine does not have them. booster can clone them, and shows first from where and into which folder." },
  agents: { title: "Agents for your Projects", gives: "An Agent is the keeper of a repository: one main session that you talk to, which starts others for the work. Not every repository needs one, and none gets one by itself." },
  modules: { title: "What kalfa does for you", gives: "kalfa is made of Modules, and each one does one thing in the sessions of your agents. Turn on what you want. It works once kalfa is in the settings of your coding agents." },
  session: { title: "Your first session", gives: "A session is an agent at work in one of your Projects, in a terminal that stays open when you close the window." },
};

export type StepStand = "done" | "skipped" | "open";

export interface ShownStep extends StepWords {
  id: StepId;
  stand: StepStand;
}

const isKnown = (s: SetupStep): s is SetupStep & { id: StepId } => Object.keys(stepWords).includes(s.id);

/** A step that is done counts as done, also one that was skipped before. */
const standOf = (s: SetupStep): StepStand => (s.done ? "done" : s.skipped ? "skipped" : "open");

export function shownSteps(state: SetupState): ShownStep[] {
  return state.steps.filter(isKnown).map((s) => ({ id: s.id, stand: standOf(s), ...stepWords[s.id] }));
}

const listed = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

const cut = (names: readonly string[]): string => (names.length > projectsShown ? `${names.slice(0, projectsShown).join(", ")} and ${names.length - projectsShown} more` : listed(names));

export function toolsThere(tools: readonly SetupTool[]): string {
  const named = (which: (t: SetupTool) => boolean) => tools.filter(which).map((t) => wordsOf(t.id).name);
  const broken = named((t) => !t.found && !!t.fault);
  const hidden = named((t) => !t.found && !t.fault && !!t.offPath);
  const absent = named((t) => !t.found && !t.fault && !t.offPath);
  return [
    listed(named((t) => t.found)),
    broken.length > 0 && `${listed(broken)} ${broken.length === 1 ? "does" : "do"} not run`,
    hidden.length > 0 && `your shell does not find ${listed(hidden)}`,
    absent.length > 0 && `${listed(absent)} ${absent.length === 1 ? "is" : "are"} not installed`,
  ]
    .filter(Boolean)
    .join("; ");
}

export const projectsThere = (projects: readonly string[]): string => `${plural(projects.length, "Project", "Projects")}: ${cut(projects)}`;

export function agentsThere(agents: SetupState["agents"] = []): string {
  const names = agents.flatMap((a) => a.agent ?? []);
  return `${names.length} of ${plural(agents.length, "Project", "Projects")}: the ${names.length === 1 ? "Agent" : "Agents"} ${cut(names)}`;
}

export function modulesThere({ modules }: KalfaState): string {
  const on = modules.filter(isOn).map((m) => m.name);
  return `${on.length} of ${modules.length} are on: ${cut(on)}`;
}

export function toolsStayOpen(was: SetupState | null, is: SetupState | null): boolean {
  const done = (s: SetupState | null) => s?.steps.find((x) => x.id === "tools")?.done;
  return done(was) === false && done(is) === true && missingTools(is).length > 0;
}

/** The step to do now, whose first button stands out; none when nothing is open. */
export const stepNow = (steps: readonly ShownStep[]): StepId | null => steps.find((s) => s.stand === "open")?.id ?? null;

export function progressText(steps: readonly ShownStep[]): string {
  const done = steps.filter((s) => s.stand === "done").length;
  const skipped = steps.filter((s) => s.stand === "skipped").length;
  return `${done} of ${plural(steps.length, "step", "steps")} done${skipped > 0 ? `, ${skipped} skipped` : ""}`;
}

export interface ToolWords {
  name: string;
  gives: string;
  /** What must be there before its command works. */
  needs?: string;
  /** What its page on the web is, where that does not tell how to install it. */
  page?: string;
}

const toolWords: Record<string, ToolWords> = {
  git: { name: "git", gives: "Keeps the history of your code. Every Project is a git repository." },
  claude: { name: "Claude Code", gives: "The coding agent from Anthropic that works in your sessions. It asks you to log in at its first start." },
  kalfa: {
    name: "kalfa",
    gives: "Remembers what your agents did and decided, and plans their work. booster works without it, with an empty Overview.",
    needs: "Needs git and Node 22.13 or later. It changes nothing in your coding agents until you say yes below.",
    page: "kalfa on GitHub",
  },
  gh: { name: "gh", gives: "The program of GitHub. New Agent makes a repository there with it, or clones one. It needs a login: gh auth login." },
  rg: { name: "ripgrep", gives: "Finds files by name and text in your code. Without it, booster cannot search in files." },
  pi: { name: "pi", gives: "Another coding agent, which you can use beside Claude Code or in its place.", needs: "Needs Node 22.19 or later." },
};

export const wordsOf = (id: string): ToolWords => toolWords[id] ?? { name: id, gives: "" };

/** What stands beside a tool's name. */
export function toolSays(t: SetupTool): string {
  if (t.found) return t.version || "installed";
  if (t.fault) return "does not run";
  return `${t.offPath ? "installed, but your shell does not find it" : "not installed"}, ${t.needed ? "needed" : "optional"}`;
}

export const missingTools = (state: SetupState | null): SetupTool[] => state?.tools.filter((t) => !t.found) ?? [];

export const hasTool = (state: SetupState | null, id: string): boolean => !!state?.tools.some((t) => t.id === id && t.found);

const shellEvery = 5;

/** Whether a look by itself asks the login shell too, which takes a moment: each one for a tool that is there and off its PATH, else each fifth. */
export const asksShell = (state: SetupState | null, look: number): boolean => missingTools(state).some((t) => t.offPath) || look % shellEvery === 0;

/** An agent can start: Claude Code or pi is there. */
export const canStart = (state: SetupState): boolean => hasTool(state, "claude") || hasTool(state, "pi");

/** How many Projects the last step names, each as a button. */
export const projectsShown = 8;
