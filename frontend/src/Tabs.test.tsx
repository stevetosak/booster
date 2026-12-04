import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Feed } from "./core";
import { project, session } from "./fixtures";
import { folders as foldersKey, groupsOf, type Group } from "./model";
import { beside, tabMenu, Tabs } from "./Tabs";

const groupOf = (key: string, ...sessions: string[]): Group => {
  const feed: Feed = { projects: [project("p")], sessions: sessions.map(session) };
  return groupsOf(feed).find((g) => g.key === key)!;
};

test("the tab menu: rename, close, the others, and a new session beside it", () => {
  const p = groupOf("p", "a@p", "b@p");
  expect(tabMenu(p, p.sessions[0]).map((e) => `${e.label}${e.disabled ? " (off)" : ""}`)).toEqual([
    "Rename",
    "Close",
    "Close others",
    "New session in this checkout",
  ]);
  const alone = groupOf("p", "a@p");
  expect(tabMenu(alone, alone.sessions[0]).find((e) => e.command === "closeOthers")?.disabled).toBe(true);
  const folders = groupOf(foldersKey, "x");
  expect(tabMenu(folders, folders.sessions[0]).find((e) => e.command === "new")?.label).toBe("New session in this folder");
});

test("a new session beside a tab starts in its checkout, or in Folders in its folder", () => {
  const p = groupOf("p", "a@p");
  expect(beside(p, { ...p.sessions[0], dir: "/p/p/sub" })).toBe("/p/p");
  const folders = groupOf(foldersKey, "x");
  expect(beside(folders, folders.sessions[0])).toBe("/p/x");
});

test("the renamed tab shows its name as a field", () => {
  const p = groupOf("p", "a@p", "b@p");
  const noop = () => {};
  const html = renderToStaticMarkup(
    <Tabs
      group={{ ...p, sessions: [p.sessions[0], { ...p.sessions[1], name: "build" }] }}
      current="a"
      home="/home"
      renaming="b"
      onSelect={noop}
      onClose={noop}
      onRename={noop}
      onRenamed={noop}
      onMenu={noop}
      onNew={noop}
      changes={null}
      onReview={noop}
    />,
  );
  expect(html.match(/<input[^>]*>/g)).toEqual([expect.stringContaining('value="build"')]);
  // An empty name shows the program's own title, as the tab would.
  expect(html).toContain('placeholder="shell"');
  expect(html).toContain('aria-label="Name of the session"');
});
