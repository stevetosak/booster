import { describe, expect, test } from "vitest";
import type { AgentChange, AgentsTree, Project, Session } from "./core";
import { agentName, moduleGives, moduleSays, refusalText, withChange } from "./kalfa";
import { agentMenu, sessionMenu } from "./sessionMenu";
import { session } from "./fixtures";
import { ownerOf, treeView } from "./tree";

const pier: Project = { name: "pier", dir: "/p/pier", worktrees: [{ dir: "/p/pier", key: "git.example/a/pier", main: true }] } as unknown as Project;
const empty: AgentsTree = { agents: [], folders: [], activity: [], readAt: "", problems: [], errors: [] };
const change: AgentChange = { written: true, agent: { name: "harbour", store: "git.example/a/pier", systems: null }, shared: false, notes: [] };

describe("an Agent that was just made", () => {
  test("is in the tree at once with its Project, which leaves the ones with no Agent, and goes the same way", () => {
    expect(treeView(empty, [], [], [pier]).projects.map((p) => p.project.name)).toEqual(["pier"]);
    const made = withChange(empty, change, false, [pier]);
    const view = treeView(made, [], [], [pier]);
    expect(view.groups.map((g) => g.agent.name)).toEqual(["harbour"]);
    expect(view.projects).toEqual([]);
    expect(ownerOf(made, pier)?.name).toBe("harbour");
    expect(withChange(made, change, true, [pier]).agents).toEqual([]);
  });
});

test("a reason that booster knows has its own words, and another one kalfa's", () => {
  expect(refusalText({ reason: "name-taken", message: "m --name <name>" }, "pier")).toBe("Another Agent has the name pier. Give this one a name of its own.");
  expect(refusalText({ reason: "from-later", message: "kalfa says why" }, "pier")).toBe("kalfa says why");
});

test("an Agent's name has the form that kalfa takes", () => {
  expect(["pier", "a-1"].every((n) => agentName.test(n))).toBe(true);
  expect(["", "Pier", "1a", "-x", "a b", "--name"].some((n) => agentName.test(n))).toBe(false);
});

test("a Module says how it stands, and one that booster does not know gives its first sentence", () => {
  expect(moduleSays({ name: "sync", on: ["default"], default: true })).toBe("on by default");
  expect(moduleSays({ name: "sync", on: [], default: true })).toBe("off, on by default");
  expect(moduleSays({ name: "meter", on: ["machine"], default: false, advice: { recommended: true, why: "" } })).toBe("on, recommended");
  expect(moduleSays({ name: "planner", on: ["core"], default: false })).toBe("always on");
  expect(moduleGives({ name: "compass", on: [], default: false, description: "Shows the way (v1.2). And more." })).toBe("Shows the way (v1.2).");
});

test("the menus of an Agent lead to its removal, and those of its other sessions do not", () => {
  const main: Session = { ...session("m:idle"), kalfaAgent: "harbour", kalfaRole: "main" };
  expect(sessionMenu(main).map((e) => e.command)).toContain("removeAgent");
  expect(sessionMenu({ ...main, kalfaRole: "worker" }).some((e) => e.command === "removeAgent")).toBe(false);
  expect(agentMenu("harbour").map((e) => e.command)).toEqual(["open", "removeAgent"]);
});
