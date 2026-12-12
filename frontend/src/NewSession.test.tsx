import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Core, Feed, Kind } from "./core";
import { project, session } from "./fixtures";
import { folders, groupsOf, type Group } from "./model";
import { NewSession, sessionsHere } from "./NewSession";

const core = { folders: () => Promise.resolve([]), recent: () => Promise.resolve({ sessions: [], files: [], folders: [] }), addProject: () => Promise.resolve() } as unknown as Pick<Core, "folders" | "recent" | "addProject">;
const groupOf = (key: string, ...sessions: string[]): Group => {
  const feed: Feed = { projects: [project("p", "parser")], sessions: sessions.map(session) };
  return groupsOf(feed).find((g) => g.key === key)!;
};
const draw = (group: Group, more: { at?: { x: number; y: number }; forNote?: boolean; preferred?: string; firstKind?: Kind } = {}) =>
  renderToStaticMarkup(<NewSession core={core} group={group} home="/home" now={new Date(0)} onStart={() => {}} onDismiss={() => {}} {...more} />);

test("a session counts where it runs: a checkout in a Project, a folder in Folders", () => {
  const sessions = [session("a@p:idle"), session("b@p"), { ...session("c@p:idle"), worktree: "/p/p-parser" }, session("x")];
  expect(sessionsHere(sessions, "claude", "/p/p", true)).toBe(1);
  expect(sessionsHere(sessions, "shell", "/p/p", true)).toBe(1);
  expect(sessionsHere(sessions, "claude", "/p/p-parser", true)).toBe(1);
  expect(sessionsHere(sessions, "shell", "/p/x", false)).toBe(1);
});

test("in a Project the checkouts are chips, the preferred one first, and a digit starts what runs", () => {
  const html = draw(groupOf("p", "a@p:idle"), { at: { x: 900, y: 82 }, preferred: "/p/p-parser" });
  expect([...html.matchAll(/aria-pressed="(true|false)"[^>]*><svg[^]*?<span class="name">([^<]*)</g)].map((m) => `${m[1]} ${m[2]}`)).toEqual([
    "true parser",
    "false main",
  ]);
  expect(html).toContain('<span class="name">Claude Code</span><span class="end"><kbd class="key">1</kbd>');
  expect(html).toContain('<kbd class="key">3</kbd>');
  expect(html).toContain("Left and Right pick the checkout");
  // Dropped from the +, it needs no title; the tab strip says where it is.
  expect(html).not.toContain("New session in");
  expect(html).toContain("left:900px;top:82px");
});

test("the menu opens on the kind the settings name, or on the first one that can run", () => {
  const chosen = (html: string) => /aria-current="true"[^>]*><svg[^]*?<span class="name">([^<]*)</.exec(html)?.[1];
  expect(chosen(draw(groupOf("p"), { at: { x: 0, y: 0 } }))).toBe("Claude Code");
  expect(chosen(draw(groupOf("p"), { at: { x: 0, y: 0 }, firstKind: "shell" }))).toBe("shell");
  expect(chosen(draw(groupOf("p"), { at: { x: 0, y: 0 }, firstKind: "shell", forNote: true }))).toBe("Claude Code");
});

test("each kind says how many of its sessions run in the chosen checkout", () => {
  const html = draw(groupOf("p", "a@p:idle", "b@p"), { at: { x: 0, y: 0 } });
  expect(html).toContain('Claude Code</span><span class="end"><span class="here">1 here</span>');
  expect(html).toContain('shell</span><span class="end"><span class="here">1 here</span>');
});

test("with no + to drop from it stands at the top with its title; for a note only agents run", () => {
  const html = draw(groupOf("p"), { forNote: true });
  expect(html).toContain('class="anchored centered new-session"');
  expect(html).toContain("New session in <strong>p</strong>, with the note as its first prompt");
  expect(html).not.toContain(">shell<");
});

test("in Folders a folder field takes the chips' place, and the digits are the field's", () => {
  const html = draw(groupOf(folders, "x"), { at: { x: 0, y: 0 } });
  expect(html).toContain('placeholder="A folder, as ~/Projects/app"');
  expect(html).not.toContain('class="where"');
  expect(html).not.toContain('kbd class="key"');
  expect(html).toContain("Up and Down pick a folder, Tab what runs");
});
