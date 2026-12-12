import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { AgentKind, Core, TreeAgent } from "./core";
import { startPlaces } from "./crew";
import { agent, project, session } from "./fixtures";
import { folders, groupsOf } from "./model";
import { NewSession, sessionsHere } from "./NewSession";

const core = { folders: () => Promise.resolve([]), recent: () => Promise.resolve({ sessions: [], files: [], folders: [] }), addProject: () => Promise.resolve() } as unknown as Pick<Core, "folders" | "recent" | "addProject">;
/** The menu in a group ("" for Folders) with these sessions; of an Agent, when it owns the Project. */
const draw = (key: string, running: string[], more: { owner?: TreeAgent; notes?: number; preferred?: string; firstKind?: AgentKind } = {}) => {
  const { owner, ...props } = more;
  const projects = [project("p", "parser"), project("q")];
  const sessions = running.map(session);
  const from = startPlaces(groupsOf({ projects, sessions }).find((g) => g.key === key)!, owner, projects, more.preferred);
  return renderToStaticMarkup(<NewSession core={core} from={from} sessions={sessions} home="/home" now={new Date(0)} onStart={() => {}} onDismiss={() => {}} {...props} />);
};
/** The chips, as "true parser", with their Project where they are of several. */
const chips = (html: string) =>
  [...html.matchAll(/aria-pressed="(true|false)"[^>]*><svg[^]*?<\/svg>(?:<span class="of">([^<]*)<\/span>)?<span class="name">([^<]*)</g)].map((m) => [m[1], m[2], m[3]].filter(Boolean).join(" "));

test("a session counts where it runs: a checkout in a Project, a folder in Folders", () => {
  const sessions = [session("a@p:idle"), { ...session("b@p"), kind: "pi" as const }, { ...session("c@p:idle"), worktree: "/p/p-parser" }, { ...session("x"), kind: "pi" as const }];
  expect(sessionsHere(sessions, "claude", "/p/p", true)).toBe(1);
  expect(sessionsHere(sessions, "pi", "/p/p", true)).toBe(1);
  expect(sessionsHere(sessions, "claude", "/p/p-parser", true)).toBe(1);
  expect(sessionsHere(sessions, "pi", "/p/x", false)).toBe(1);
});

test("in a Project that no Agent owns its checkouts are chips, the preferred one first, and a digit starts what runs", () => {
  const html = draw("p", ["a@p:idle"], { preferred: "/p/p-parser" });
  expect(chips(html)).toEqual(["true parser", "false main"]);
  expect(html).toContain('<span class="name">Claude Code</span><span class="end"><kbd class="key">1</kbd>');
  expect(html).toContain('<span class="name">pi</span><span class="end"><kbd class="key">2</kbd>');
  expect(html).not.toContain('<kbd class="key">3</kbd>'); // a shell is opened in the Shells view
  expect(html).toContain("Left and Right pick the checkout");
});

test("it stands at the top of the window and says whose checkouts they are", () => {
  const html = draw("p", []);
  expect(html).toContain('class="anchored centered new-session"');
  expect(html).toContain("New session in <strong>p</strong></span>");
});

test("for an Agent the chips are the checkouts of all its repositories, each with its Project", () => {
  const owner = agent("infra", { repositories: [{ key: "h/q", project: "q" }, { key: "h/gone" }, { key: "h/p", project: "p" }] });
  const html = draw("p", ["a@q:idle"], { owner, preferred: "/p/p-parser" });
  expect(chips(html)).toEqual(["true p parser", "false p main", "false q main"]);
  expect(html).toContain("New session in <strong>infra</strong>");
  // With one repository in booster the Project needs no name.
  expect(chips(draw("p", [], { owner: agent("infra", { repositories: [{ key: "h/p", project: "p" }] }) }))).toEqual(["true main", "false parser"]);
});

test("the menu opens on the kind the settings name, or on the first one", () => {
  const chosen = (html: string) => /aria-current="true"[^>]*><svg[^]*?<span class="name">([^<]*)</.exec(html)?.[1];
  expect(chosen(draw("p", []))).toBe("Claude Code");
  expect(chosen(draw("p", [], { firstKind: "pi" }))).toBe("pi");
});

test("each kind says how many of its sessions run in the chosen checkout", () => {
  const html = draw("p", ["a@p:idle", "b@p"]);
  expect(html).toContain('Claude Code</span><span class="end"><span class="here">2 here</span>');
  expect(html).toContain('pi</span><span class="end"><kbd');
});

test("for notes it says that they are the first prompt", () => {
  const title = (notes: number) => draw("p", [], { notes }).replace(/<!-- -->/g, "");
  expect(title(1)).toContain("New session in <strong>p</strong>, with the note as its first prompt");
  expect(title(3)).toContain("New session in <strong>p</strong>, with 3 notes as its first prompt");
  expect(title(0)).toContain("New session in <strong>p</strong></span>");
});

test("in Folders a folder field takes the chips' place, and the digits are the field's", () => {
  const html = draw(folders, ["x"]);
  expect(html).toContain('placeholder="A folder, as ~/Projects/app"');
  expect(html).not.toContain('class="where"');
  expect(html).not.toContain('kbd class="key"');
  expect(html).toContain("Up and Down pick a folder, Tab what runs");
});
