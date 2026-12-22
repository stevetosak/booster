import type { AgentChange, AgentsTree, Harness, KalfaModule, KalfaRefusal, Project } from "./core";
import { plural } from "./overview";

export const agentGives = "An Agent is the keeper of a repository: one main session that you talk to, which starts others for the work. kalfa keeps the list of them.";

export const agentName = /^[a-z][a-z0-9-]*$/;
export const agentNameForm = "A name starts with a letter and has lower-case letters, digits and dashes.";

export function refusalText({ reason, message }: KalfaRefusal, name: string): string {
  switch (reason) {
    case "name-taken":
      return `Another Agent has the name ${name || "of this repository"}. Give this one a name of its own.`;
    case "no-name":
      return `The repository gives no name for an Agent. ${agentNameForm}`;
    default:
      return message;
  }
}

export const reachText = ({ shared }: AgentChange, does: "comes" | "goes"): string =>
  shared ? `kalfa syncs its list, so the Agent ${does === "comes" ? "comes to" : "goes from"} your other machines too.` : "This changes this machine only.";

export function withChange(tree: AgentsTree, { agent }: AgentChange, gone: boolean, projects: readonly Project[]): AgentsTree {
  const others = tree.agents.filter((a) => a.name !== agent.name);
  if (gone) return { ...tree, agents: others };
  const project = projects.find((p) => p.worktrees?.[0]?.key === agent.store);
  const repositories = agent.store ? [{ key: agent.store, project: project?.name, dir: project?.dir }] : [];
  return { ...tree, agents: [...others, { name: agent.name, store: agent.store, systems: agent.systems ?? [], workers: [], threads: [], yours: [], repositories, activity: [] }] };
}

const moduleWords: Record<string, string> = {
  agents: "Lets a main session start others for the work, and lets your Agents ask each other for help.",
  memory: "Remembers what was found and decided, and gives it to the next session.",
  sync: "Keeps that memory the same on all your machines, through a private repository of yours.",
  planner: "Keeps the Tasks and Plans: what is in work, what is done and what comes next.",
  docs: "Asks for the documentation of a change before its pull request.",
  herdr: "Shows and starts sessions in Herdr, another program for agent sessions.",
  infra: "Asks before an agent changes infrastructure, as with Terraform or Kubernetes.",
};

export const moduleGives = ({ name, description = "" }: KalfaModule): string => moduleWords[name] ?? (/^.*?[.](?=\s|$)/s.exec(description)?.[0] ?? description);

export const isCore = (m: KalfaModule): boolean => m.on.includes("core");
export const isOn = (m: KalfaModule): boolean => m.on.length > 0;

export function moduleSays(m: KalfaModule): string {
  if (isCore(m)) return "always on";
  if (m.default) return isOn(m) ? "on by default" : "off, on by default";
  return `${isOn(m) ? "on" : "off"}${m.advice?.recommended ? ", recommended" : ""}`;
}

const rankOf = (m: KalfaModule) => (isCore(m) ? 3 : m.default ? 0 : m.advice?.recommended ? 1 : 2);

export const inOrder = (modules: readonly KalfaModule[]): KalfaModule[] => [...modules].sort((a, b) => rankOf(a) - rankOf(b));

const harnessNames: Record<string, string> = { claude: "Claude Code", pi: "pi" };
export const harnessName = (name: string): string => harnessNames[name] ?? name;

export const waitingInstall = (harnesses: readonly Harness[]): Harness[] => harnesses.filter((h) => h.changes.length > 0);

const approval = /^approvals: add allow /;

export function changesOf(h: Harness): { plain: string[]; approvals: string[]; text: string } {
  const approvals = h.changes.filter((c) => approval.test(c)).map((c) => c.replace(approval, ""));
  return { plain: h.changes.filter((c) => !approval.test(c)), approvals, text: plural(approvals.length, "kalfa command that your agents may then run unasked", "kalfa commands that your agents may then run unasked") };
}
