import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { actionsAt, type ActionPlace } from "./actions";
import type { SetupState, SetupStep, SetupTool } from "./core";
import { progressText, shownSteps, stepNow } from "./setup";
import { SetupPage } from "./SetupPage";
import { setupMoves } from "./useSetup";

const nothing = () => {};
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
      onShell={nothing}
      onCopy={() => Promise.resolve()}
      onLink={nothing}
      onLook={nothing}
      onSkip={nothing}
      onEnd={nothing}
    />,
  );
const primaries = (html: string) => [...html.matchAll(/<button type="button" class="btn primary"[^>]*>(?:<svg.*?<\/svg>)?([^<]*)/g)].map((m) => m[1]);

describe("the steps", () => {
  test("one that is done counts as done, also when it was skipped, and one that the page does not know is left out", () => {
    const steps = shownSteps({ tools: [], steps: [{ id: "tools", done: true, skipped: true }, step("projects", "skipped"), step("modules"), step("session")] });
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

test("Search Everywhere opens the setup from any place", () => {
  expect(actionsAt({} as ActionPlace).find((a) => a.command.do === "setup")?.name).toBe("Set up booster");
});
