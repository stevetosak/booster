import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { AgentKind, Core, TreeAgent } from "./core";
import { startPlaces } from "./crew";
import { agent, project, session } from "./fixtures";
import { folders, groupsOf } from "./model";
import { NewSession, sessionsHere } from "./NewSession";

const core = { folders: () => Promise.resolve([]), recent: () => Promise.resolve({ sessions: [], files: [], folders: [] }), addProject: () => Promise.resolve() } as unknown as Pick<Core, "folders" | "recent" | "addProject">;
/** The menu in a group ("" for Folders) with these sessions; of an Agent, when it owns the Project. */
const draw = (key: string, running: string[], more: { owner?: TreeAgent; cards?: number; preferred?: string; firstKind?: AgentKind } = {}) => {
  const { owner, ...props } = more;
  const projects = [project("p", "parser"), project("q")];
  const sessions = running.map(session);
  const from = startPlaces(groupsOf({ projects, sessions }).find((g) => g.key === key)!, owner, projects, more.preferred);
  return renderToStaticMarkup(<NewSession core={core} from={from} sessions={sessions} home="/home" now={new Date(0)} onStart={() => {}} onDismiss={() => {}} {...props} />);
};
/** The checkouts, as "true parser", with their Project where they are of several. */
const checkouts = (html: string) =>
  [...html.matchAll(/aria-pressed="(true|false)"[^>]*>(?:<span class="of">([^<]*)<\/span>)?<span class="name">([^<]*)</g)].map((m) => [m[1], m[2], m[3]].filter(Boolean).join(" "));
/** Whose they are, as the head says it. */
const whose = (html: string) => /<h2>.*?<span class="name">([^<]*)</.exec(html)?.[1];

test("a session counts where it runs: a checkout in a Project, a folder in Folders", () => {
  const sessions = [session("a@p:idle"), { ...session("b@p"), kind: "pi" as const }, { ...session("c@p:idle"), worktree: "/p/p-parser" }, { ...session("x"), kind: "pi" as const }];
  expect(sessionsHere(sessions, "claude", "/p/p", true)).toBe(1);
  expect(sessionsHere(sessions, "pi", "/p/p", true)).toBe(1);
  expect(sessionsHere(sessions, "claude", "/p/p-parser", true)).toBe(1);
  expect(sessionsHere(sessions, "pi", "/p/x", false)).toBe(1);
});

test("in a Project that no Agent owns its checkouts hang from it, the preferred one first, and a digit starts what runs", () => {
  const html = draw("p", ["a@p:idle"], { preferred: "/p/p-parser" });
  expect(whose(html)).toBe("p");
  expect(checkouts(html)).toEqual(["true parser", "false main"]);
  expect(html).toContain('<span class="name">Claude Code</span><kbd>1</kbd>');
  expect(html).toContain('<span class="name">pi</span><kbd>2</kbd>');
  expect(html).not.toContain("<kbd>3</kbd>"); // a shell is opened in the Shells view
  expect(html).toMatch(/>main<\/span><span class="run">.*?<kbd title="Tab picks the next checkout">/); // the one that is not chosen
  expect(draw("q", [])).not.toContain("Tab picks"); // it has one
});

test("it asks what the session should do, and the keys are the text's", () => {
  expect(draw("p", [])).toMatch(/<textarea data-first="true"[^>]*placeholder="What should it do\?"/);
});

test("an Agent has the checkouts of all its repositories, each with its Project", () => {
  const owner = agent("infra", { repositories: [{ key: "h/q", project: "q" }, { key: "h/gone" }, { key: "h/p", project: "p" }] });
  const html = draw("p", ["a@q:idle"], { owner, preferred: "/p/p-parser" });
  expect(checkouts(html)).toEqual(["true p parser", "false p main", "false q main"]);
  expect(whose(html)).toBe("infra");
  // With one repository in booster the Project needs no name.
  expect(checkouts(draw("p", [], { owner: agent("infra", { repositories: [{ key: "h/p", project: "p" }] }) }))).toEqual(["true main", "false parser"]);
});

test("the menu opens on the kind the settings name, or on the first one", () => {
  const chosen = (html: string) => /aria-current="true"[^>]*><svg[^]*?<span class="name">([^<]*)</.exec(html)?.[1];
  expect(chosen(draw("p", []))).toBe("Claude Code");
  expect(chosen(draw("p", [], { firstKind: "pi" }))).toBe("pi");
});

test("a checkout has the marks of the agents that run in it, and each kind says how many of its own", () => {
  const html = draw("p", ["a@p:idle", "b@p:working", "c@q:idle"]);
  expect(html).toMatch(/>main<\/span><span class="run"><span class="state idle"[^>]*><\/span><span class="state working"[^>]*><\/span><\/span>/);
  expect(html).toMatch(/>parser<\/span><kbd/); // nobody runs in it
  expect(html).toContain('title="2 of them run there now"');
  const many = draw("p", ["a@p:idle", "b@p:idle", "c@p:idle", "d@p:idle", "e@p:idle", "f@p:idle"]);
  expect(many.match(/class="state idle"/g)).toHaveLength(4);
  expect(many).toContain("+2</span>");
});

test("for cards it says that they are the first prompt", () => {
  const given = (cards: number) => draw("p", [], { cards }).replace(/<!-- -->/g, "");
  expect(given(1)).toContain("It starts with the card as its first prompt.");
  expect(given(3)).toContain("It starts with 3 cards as its first prompt.");
  expect(given(0)).not.toContain("first prompt");
  expect(given(1)).not.toContain("What should it do?");
});

test("in Folders a folder field takes the checkouts' place, and the digits are the field's", () => {
  const html = draw(folders, ["x"]);
  expect(html).toContain('placeholder="A folder, as ~/Projects/app"');
  expect(checkouts(html)).toEqual([]);
  expect(html).not.toContain("<kbd>1</kbd>");
  expect(html).toContain('Claude Code</span><kbd>Enter</kbd>');
  expect(html).toContain("Up and Down pick a folder, Tab what runs");
});
