import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { NewAgentPlan } from "./core";
import { GitHubLine, NewAgent, yesOf } from "./NewAgent";
import { placeOf, repositoryRows, saidYesTo, shownOf, withRepository, withSwitch, type Typed } from "./newAgentPlace";

const nothing = () => {};
const never = () => new Promise<never>(nothing);

test("New Agent opens on its folder, says that the changes come before the yes, and makes nothing by itself", () => {
  const newAgent = vi.fn(never);
  const core = { folders: never, recent: never, addProject: never, kalfa: never, newAgentPlan: never, newAgent, newAgentRunning: never, stopNewAgent: never, gitHubRepositories: never };
  const html = renderToStaticMarkup(
    <NewAgent core={core} home="/home/op" first="~/code/" now={new Date(0)} size={() => ({ cols: 80, rows: 24 })} onAgent={nothing} onMade={nothing} onSetup={nothing} onDismiss={nothing} />,
  );
  expect(html).toContain('aria-label="New Agent"');
  expect(html).toContain('value="~/code/"');
  expect(html).toContain("Type the name of a new folder after ~/code/");
  expect(html).toContain("What is it for?");
  expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Make the Agent/);
  expect(newAgent).not.toHaveBeenCalled();
});

test("the yes says what it does: a new Agent, the way to one that is there, or a second try", () => {
  const plan = (more: Partial<NewAgentPlan> = {}): NewAgentPlan => ({ dir: "/code/pier", name: "pier", owned: false, lives: false, steps: [], ...more });
  expect(yesOf(plan(), false)).toBe("Make the Agent");
  expect(yesOf(plan({ owned: true }), false)).toBe("Open pier");
  expect(yesOf(plan({ owned: true, lives: true }), false)).toBe("Show pier");
  expect(yesOf(plan({ owned: true }), true)).toBe("Try again");
});

const typed = (more: Partial<Typed> = {}): Typed => ({ way: "folder", dir: "/code/pier", from: "", into: "", name: null, repository: null, github: null, ...more });

test("what is asked of the core: a folder or a repository, and the switch as the person left it", () => {
  expect(placeOf(typed({ dir: "" }))).toBeNull();
  expect(placeOf(typed())).toEqual({ dir: "/code/pier", from: "", name: "", github: "", repository: "" });
  expect(placeOf(typed({ way: "github", from: "sail" }))).toBeNull();
  expect(placeOf(typed({ way: "github", from: "sailor/reef", into: "/code/r" }))).toEqual({ dir: "/code/r", from: "sailor/reef", name: "", github: "", repository: "" });
});

test("a switch turned on and a name for GitHub hold for their folder alone, and a switch turned off holds for all", () => {
  const on = withRepository(withSwitch(typed(), true), "jetty");
  expect(placeOf(on)).toMatchObject({ github: "on", repository: "jetty" });
  expect(placeOf({ ...on, dir: "/code/reef" })).toMatchObject({ github: "", repository: "" });
  expect(placeOf({ ...withSwitch(typed(), false), dir: "/code/reef" })).toMatchObject({ github: "off" });
});

test("the yes sends the switch that the plan showed", () => {
  const plan: NewAgentPlan = { dir: "/code/pier", name: "pier", owned: false, lives: false, steps: [], github: { on: false, can: false, fixed: false, name: "pier" } };
  const place = placeOf(typed())!;
  expect(shownOf(place, plan).github).toBe("off");
  expect(shownOf(place, { ...plan, github: { on: true, can: true, fixed: false, name: "pier" } }).github).toBe("on");
  expect(shownOf(place, { ...plan, github: undefined }).github).toBe("");
  expect(placeOf(saidYesTo(typed(), { ...plan, github: { on: true, can: true, fixed: false, name: "pier" } }))?.github).toBe("on");
  expect(placeOf(saidYesTo(typed(), plan))?.github).toBe("");
});

test("the line of GitHub names the owner, and without gh it says why and how to get it", () => {
  const line = (github: Parameters<typeof GitHubLine>[0]["github"]) => renderToStaticMarkup(<GitHubLine github={github} busy={false} wrong={false} onSwitch={nothing} onName={nothing} />);
  expect(line({ on: true, can: true, fixed: false, owner: "sailor", name: "pier" })).toMatch(/aria-checked="true".*sailor \/.*value="pier"/);
  const off = line({ on: false, can: false, fixed: false, name: "pier", says: "No GitHub now: install gh" });
  expect(off).toMatch(/aria-checked="false"[^>]* disabled=""/);
  expect(off).toContain("install gh");
  expect(off).not.toContain("<input");
});

test("the repositories are found by any part of their name", () => {
  const all = ["sailor/reef", "sailor/pier", "crew/reef-map"].map((name) => ({ name, private: true }));
  expect(repositoryRows("REEF", all).map((r) => [r.name, r.marks])).toEqual([
    ["sailor/reef", [{ start: 7, end: 11 }]],
    ["crew/reef-map", [{ start: 5, end: 9 }]],
  ]);
  expect(repositoryRows("", all)).toHaveLength(3);
});
