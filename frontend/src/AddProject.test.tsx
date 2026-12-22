import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AddProject, planLine, shortPaths } from "./AddProject";
import type { Core, Feed } from "./core";
import { project } from "./fixtures";
import { groupsOf } from "./model";
import { SwitchProject } from "./SwitchProject";

const home = "/home/op";

test("the line says what Enter does for each way, and nothing for a refused folder", () => {
  const text = (way: "open" | "add" | "init" | "make", dir = "/home/op/Projects/x") => {
    const l = planLine({ dir, name: "x", way }, home)!;
    return `${l.text} ${l.name}${l.tail}`;
  };
  expect(text("make")).toBe("Enter makes the folder and a repository in it, and adds the Project x.");
  expect(text("init")).toBe("Enter makes a repository in this folder and adds the Project x.");
  expect(text("add")).toBe("Enter adds the repository ~/Projects/x as the Project x.");
  expect(text("open")).toBe("This folder is in the Project x. Enter opens it.");
  expect(planLine({ dir: "/f", name: "f", refused: "/f is a file, not a folder" }, home)).toBeNull();
});

test("shortPaths shows the home folder as ~ in the core's messages", () => {
  expect(shortPaths("the name x is in use by /home/op/a/x", home)).toBe("the name x is in use by ~/a/x");
  expect(shortPaths("/home/opal/x is a file", home)).toBe("/home/opal/x is a file");
  expect(shortPaths("/x", "/")).toBe("/x");
});

test("Add Project opens on its field with the first text, and waits for the core's plan before it says anything", () => {
  const core = {
    folders: () => Promise.resolve([]),
    recent: () => Promise.resolve({ sessions: [], files: [], folders: [] }),
    projectPlan: () => new Promise(() => {}),
    kalfa: () => new Promise(() => {}),
  } as unknown as Pick<Core, "folders" | "recent" | "addProject" | "createProject" | "projectPlan" | "kalfa" | "makeAgent">;
  const html = renderToStaticMarkup(<AddProject core={core} home={home} first="~/Projects/new-tool" now={new Date(0)} onOpen={() => {}} onAdded={() => {}} onAgent={() => {}} onDismiss={() => {}} />);
  expect(html).toContain('aria-label="Add a Project"');
  expect(html).toContain('value="~/Projects/new-tool"');
  expect(html).toMatch(/<p class="plan stale" role="status" aria-busy="false"><\/p>/);
  const relative = renderToStaticMarkup(<AddProject core={core} home={home} first="new-tool" now={new Date(0)} onOpen={() => {}} onAdded={() => {}} onAgent={() => {}} onDismiss={() => {}} />);
  expect(relative).toContain("A folder starts with / or ~.");
});

test("Switch Project ends with Add a Project, selected when no Project matches", () => {
  const feed: Feed = { projects: [project("app")], sessions: [] };
  const html = renderToStaticMarkup(<SwitchProject groups={groupsOf(feed)} offers={[]} onSelect={() => {}} onOffer={() => {}} onAdd={() => {}} onDismiss={() => {}} />);
  expect(html).toMatch(/class="row add" aria-current="false"><svg[^]*?Add a Project…<\/span><\/button>/);
  expect(html.indexOf("Folders")).toBeLessThan(html.indexOf("Add a Project…"));
  const none = renderToStaticMarkup(<SwitchProject groups={[]} offers={[]} onSelect={() => {}} onOffer={() => {}} onAdd={() => {}} onDismiss={() => {}} />);
  expect(none).toContain('class="row add" aria-current="true"');
});
