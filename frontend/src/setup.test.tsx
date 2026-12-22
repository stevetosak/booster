import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { actionsAt, type ActionPlace } from "./actions";
import type { KalfaModule, KalfaState, SetupState, SetupStep, SetupTool } from "./core";
import { agentsThere, asksShell, modulesThere, progressText, projectsThere, shownSteps, toolsStayOpen, stepNow, toolsThere } from "./setup";
import { SetupPage } from "./SetupPage";
import { setupMoves } from "./useSetup";

const nothing = () => {};
const never = () => new Promise<never>(nothing);
const step = (id: string, is: "done" | "skipped" | "open" = "open"): SetupStep => ({ id, done: is === "done", skipped: is === "skipped" });
const found = (id: string, version = "1.0"): SetupTool => ({ id, found: true, version, needed: false });
const missing = (id: string, needed = false, command?: string): SetupTool => ({ id, found: false, needed, get: { command, url: `https://tools.example/${id}` } });
const ready = [found("git"), found("claude")];

const page = (state: SetupState | null, more: { projects?: string[]; missing?: string[]; error?: string } = {}) =>
  renderToStaticMarkup(
    <SetupPage
      state={state}
      error={more.error ?? ""}
      looking={false}
      projects={more.projects ?? []}
      offers={(more.missing ?? []).map((name) => ({ key: `git.example/harbour/${name}`, agents: ["harbour"] }))}
      onImport={nothing}
      onAdd={nothing}
      onOffers={nothing}
      onStart={nothing}
      onOpenAgent={nothing}
      onShell={nothing}
      onCopy={() => Promise.resolve()}
      onLink={nothing}
      onLook={nothing}
      onSkip={nothing}
      onMakeAgent={nothing}
      onRemoveAgent={nothing}
      planModule={never}
      switchModule={never}
      installKalfa={never}
      onEnd={nothing}
    />,
  );
const primaries = (html: string) => [...html.matchAll(/<button type="button" class="btn primary(?: sm)?"[^>]*>(?:<svg.*?<\/svg>)?([^<]*)/g)].map((m) => m[1]);

describe("the steps", () => {
  test("one that is done counts as done, also when it was skipped, and one that the page does not know is left out", () => {
    const steps = shownSteps({ tools: [], steps: [{ id: "tools", done: true, skipped: true }, step("projects", "skipped"), step("later"), step("session")] });
    expect(steps.map((s) => [s.id, s.stand])).toEqual([["tools", "done"], ["projects", "skipped"], ["session", "open"]]);
    expect(stepNow(steps)).toBe("session");
    expect(progressText(steps)).toBe("1 of 3 steps done, 1 skipped");
  });

  test("they are read again when a Project, an offer or a session comes, and not for a session's state", () => {
    const at = setupMoves({ projects: [], sessions: [], offers: [{ key: "git.example/a/b", agents: [] }] });
    expect(setupMoves({ projects: [], sessions: [], offers: [{ key: "git.example/a/b", agents: [], clone: { address: "", dir: "", started: "", progress: "50%" } }] })).toBe(at);
    expect(setupMoves({ projects: [], sessions: [], offers: [{ key: "git.example/a/b", agents: [], away: true }] })).not.toBe(at);
    expect(setupMoves({ projects: [{ name: "buoy", dir: "/p/buoy", worktrees: null }], sessions: [], offers: [] })).not.toBe(at);
  });
});

test("a look by itself asks the shell each time for a tool that is off its PATH, else now and then", () => {
  const looks = (tools: SetupTool[]) => [1, 2, 3, 4, 5, 6].filter((n) => asksShell({ steps: [], tools }, n));
  expect(looks([found("git"), missing("kalfa")])).toEqual([5]);
  expect(looks([missing("pi"), { ...missing("kalfa"), offPath: true }])).toEqual([1, 2, 3, 4, 5, 6]);
});

describe("the page", () => {
  test("a missing tool says what it gives and how to get it, and a found one its version", () => {
    const html = page({ steps: [step("tools"), step("projects"), step("session")], tools: [found("git", "2.50.1"), missing("claude", true, "install-claude --now"), missing("rg")] });
    expect(html).toContain("2.50.1");
    expect(html).toContain("not installed, needed");
    expect(html).toContain("<code>install-claude --now</code>");
    expect(html).toContain('aria-label="Copy the command that installs Claude Code"');
    expect(html).toContain("How to install ripgrep");
    expect(html).toContain("Install Claude Code or pi first");
    expect(html).toContain("Look again");
  });

  test("a tool that the shell does not find has the command that corrects it, and not how to install it", () => {
    const html = page({ steps: [step("tools")], tools: [found("git"), { ...missing("claude", true, "add-the-folder"), offPath: true }] });
    expect(html).toContain("installed, but your shell does not find it, needed");
    expect(html).toContain('aria-label="Copy the command that lets your shell find Claude Code"');
    expect(html).not.toContain("Other ways to install");
  });

  test("a program that does not run says why", () => {
    const html = page({ steps: [step("tools", "done")], tools: [...ready, { ...missing("kalfa"), fault: "/bin/kalfa does not run: no node" }] });
    expect(html).toContain("/bin/kalfa does not run: no node");
    expect(html).toContain("booster works without it");
    expect(html).toContain("kalfa on GitHub");
    expect(html).not.toContain("install kalfa</button>");
  });

  test("the step to do now has the one button that stands out", () => {
    const steps = [step("tools", "done"), step("projects"), step("session")];
    expect(primaries(page({ steps, tools: ready }))).toEqual(["Import from a folder"]);
    expect(primaries(page({ steps: [steps[0], step("projects", "done"), step("repositories"), steps[2]], tools: ready }, { projects: ["buoy"], missing: ["pier", "quay"] }))).toEqual(["Clone or add 2 missing repositories"]);
    expect(primaries(page({ steps: [steps[0], step("projects", "done"), steps[2]], tools: ready }, { projects: ["buoy", "crane"] }))).toEqual(["Start in buoy"]);
    expect(primaries(page({ steps: [steps[0], step("projects", "skipped"), steps[2]], tools: ready }))).toEqual(["Start in a folder"]);
  });

  test("a skipped step folds and can be taken up again, and with none open the setup can be finished", () => {
    const html = page({ steps: [step("tools", "done"), step("projects", "skipped"), step("session", "done")], tools: ready }, { projects: [] });
    expect(html).toContain("Take it up again");
    expect(html).not.toContain("Import from a folder");
    expect(html).toContain("Finish the setup");
    expect(html).not.toContain("Put the setup away");
  });

  test("there is no step for missing repositories, and no word of one that the core does not name", () => {
    expect(page({ steps: [step("tools"), step("projects"), step("session")], tools: ready })).not.toContain("Repositories that are not here");
  });

  test("a core that does not answer shows its reason", () => {
    expect(page(null, { error: "no route" })).toContain("cannot be read: no route");
    expect(page(null)).toContain("Looking at this machine");
  });
});

describe("a done step", () => {
  const module = (name: string, on: string[]): KalfaModule => ({ name, on, default: false });

  test("says on one line what is there", () => {
    expect(toolsThere([found("git"), found("claude"), missing("pi")])).toBe("git and Claude Code; pi is not installed");
    expect(toolsThere([found("git"), { ...missing("kalfa"), fault: "no node" }, { ...missing("claude"), offPath: true }, missing("rg"), missing("pi")])).toBe("git; kalfa does not run; your shell does not find Claude Code; ripgrep and pi are not installed");
    expect(projectsThere(["buoy", "crane", "pier"])).toBe("3 Projects: buoy, crane and pier");
    expect(projectsThere(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"])).toBe("10 Projects: a, b, c, d, e, f, g, h and 2 more");
    expect(agentsThere([{ project: "pier" }, { project: "buoy", agent: "harbour" }])).toBe("1 of 2 Projects: the Agent harbour");
    expect(modulesThere({ stand: "ready", modules: [module("sync", ["default"]), module("docs", [])], unknown: [], harnesses: [] })).toBe("1 of 2 are on: sync");
  });

  test("folds, with its main action on the line and its controls one press away", () => {
    const html = page({ steps: [step("projects", "done"), step("session")], tools: ready }, { projects: ["buoy"] });
    const [folded] = html.split('id="setup-projects-body"');
    expect(folded).toContain('aria-expanded="false" aria-controls="setup-projects-body"');
    expect(folded).toContain("1 Project: buoy");
    expect(folded).toContain("Import more");
    expect(folded).not.toContain("Add one Project");
    expect(html).toMatch(/id="setup-projects-body" hidden=""/);
    expect(html).not.toMatch(/id="setup-session-body" hidden/);
  });

  test("the tools stay open when the last needed one comes and another is missing", () => {
    const at = (done: boolean, tools: SetupTool[]): SetupState => ({ steps: [step("tools", done ? "done" : "open")], tools });
    const before = at(false, [found("git"), missing("claude", true), missing("pi")]);
    expect(toolsStayOpen(before, at(true, [...ready, missing("pi")]))).toBe(true);
    expect(toolsStayOpen(before, at(true, ready))).toBe(false);
    expect(toolsStayOpen(null, at(true, [...ready, missing("pi")]))).toBe(false);
  });
});

test("the first missing tool has the one button that stands out, and the needed one goes first", () => {
  const html = page({ steps: [step("tools"), step("projects")], tools: [found("git"), missing("kalfa", false, "get-kalfa"), missing("claude", true, "get-claude")] });
  expect([...html.matchAll(/<code>([^<]*)<\/code><button type="button" class="btn primary sm"/g)].map((m) => m[1])).toEqual(["get-claude"]);
});

test("Search Everywhere opens the setup from any place", () => {
  expect(actionsAt({} as ActionPlace).find((a) => a.command.do === "setup")?.name).toBe("Set up booster");
});

describe("the steps of kalfa", () => {
  const module = (name: string, more: Partial<KalfaModule> = {}): KalfaModule => ({ name, on: [], default: false, ...more });
  const kalfa = (more: Partial<KalfaState> = {}): KalfaState => ({ stand: "ready", modules: [], unknown: [], harnesses: [], ...more });
  const steps = [step("tools", "done"), step("projects", "done"), step("agents"), step("modules"), step("session")];

  test("a Project without an Agent has the button, and one with an Agent has the way back", () => {
    const html = page({ steps, tools: ready, agents: [{ project: "pier" }, { project: "buoy", agent: "harbour" }], kalfa: kalfa() }, { projects: ["pier", "buoy"] });
    expect(html).toContain('aria-label="Make pier an Agent"');
    expect(html).toContain("the Agent harbour");
    expect(html).toContain('aria-label="Remove the Agent harbour"');
    expect(primaries(html)).toEqual(["Make it an Agent"]);
  });

  test("the first session of a Project with an Agent is the Agent's main one", () => {
    const html = page({ steps, tools: ready, agents: [{ project: "pier" }, { project: "buoy", agent: "harbour" }], kalfa: kalfa() }, { projects: ["pier", "buoy"] });
    expect(html).toContain("Start in pier");
    expect(html).toContain("Start the Agent harbour");
    expect(html).not.toContain("Start in buoy");
  });

  test("an older kalfa says that it needs an update and how, and the other steps work", () => {
    const html = page({ steps, tools: ready, agents: [{ project: "pier" }], kalfa: kalfa({ stand: "old", update: { command: "update-kalfa --now", url: "https://kalfa.example" } }) }, { projects: ["pier"] });
    expect(html.match(/kalfa needs an update/g)).toHaveLength(2);
    expect(html).toContain("<code>update-kalfa --now</code>");
    expect(html).not.toContain("Make it an Agent");
    expect(html).toContain("Start in pier");
  });

  test("the Modules have a switch each, but for a core one, and say what is recommended and what is not set up", () => {
    const html = page({
      steps,
      tools: ready,
      kalfa: kalfa({
        modules: [module("planner", { on: ["core"] }), module("docs", { advice: { recommended: false, why: "Only for some." } }), module("meter", { advice: { recommended: true, why: "It counts." } }), module("sync", { on: ["default"], default: true, setup: { done: false, command: "set-up-sync" } })],
        unknown: [{ name: "compass", by: "machine" }],
      }),
    });
    expect([...html.matchAll(/<strong id="[^"]*">(\w+)<\/strong>/g)].map((m) => m[1])).toEqual(["sync", "meter", "docs", "planner"]);
    expect([...html.matchAll(/role="switch" aria-checked="(\w+)"/g)].map((m) => m[1])).toEqual(["true", "false", "false"]);
    expect(html).toContain("kalfa recommends it. It counts.");
    expect(html).toContain("<code>set-up-sync</code>");
    expect(html).toContain("also name compass, which is no Module on this machine");
    expect(html).not.toContain("These changes put it there");
  });

  test("what kalfa would change in the settings stands above its yes", () => {
    const html = page({ steps, tools: ready, kalfa: kalfa({ harnesses: [{ name: "claude", settings: "/home/op/.claude/settings.json", installed: false, changes: ["hooks: write kalfa-hook for every Core event", "compass: turn north", "agent-env:GIT_CONFIG_COUNT: one", "agent-env:GIT_CONFIG_KEY_0: two", "approvals: add ask Bash(git clean *)", "approvals: add allow Bash(kalfa sync)"] }] }) });
    expect(html).toContain("/home/op/.claude/settings.json");
    expect(html).toContain("<li>Claude Code calls kalfa at set moments of a session");
    expect(html).toContain("The changes above, as kalfa names them");
    expect(html.match(/<li>git runs kalfa&#x27;s checks/g)).toHaveLength(1);
    expect(html).toContain("1 command that your agents then ask you about first");
    expect(html).toContain("<li>Bash(git clean *)</li>");
    expect(html).toContain("<li>hooks: write kalfa-hook for every Core event</li>");
    expect(html.match(/<li>compass: turn north<\/li>/g)).toHaveLength(2);
    expect(html).toContain("1 kalfa command that your agents may then run unasked");
    expect(html).toContain("<li>Bash(kalfa sync)</li>");
    expect(html).toContain("Make these changes");
  });
});
