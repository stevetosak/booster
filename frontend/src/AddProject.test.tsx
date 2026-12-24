import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AddProject, planLine, shortPaths } from "./AddProject";
import type { Core } from "./core";

const home = "/home/op";

test("the line says what Enter does for each way, and nothing for a refused folder", () => {
  const text = (way: "open" | "add" | "init" | "make", folder = "/home/op/Projects/x") => {
    const l = planLine({ dir: "/home/op/Projects/x", name: "x", way }, folder, home)!;
    return `${l.text} ${l.name}${l.tail ?? ""}`;
  };
  expect(text("make")).toBe("Enter makes the folder and a repository in it, and adds the Project x");
  expect(text("init")).toBe("Enter makes a repository in this folder and adds the Project x");
  expect(text("add")).toBe("Enter adds this repository as the Project x");
  expect(text("add", "/home/op/Projects/x/docs")).toBe("Enter adds the repository ~/Projects/x as the Project x");
  expect(text("open")).toBe("This folder is in the Project x. Enter opens it.");
  expect(planLine({ dir: "/f", name: "f", refused: "/f is a file, not a folder" }, "/f", home)).toBeNull();
});

test("shortPaths shows the home folder as ~ in the core's messages", () => {
  expect(shortPaths("the name x is in use by /home/op/a/x", home)).toBe("the name x is in use by ~/a/x");
  expect(shortPaths("/home/opal/x is a file", home)).toBe("/home/opal/x is a file");
  expect(shortPaths("/x", "/")).toBe("/x");
});

test("Add a Project opens on its field with the first text, and waits for the core's plan before it says anything", () => {
  const never = () => new Promise(() => {});
  const core = { folders: () => Promise.resolve([]), recent: () => Promise.resolve({ sessions: [], files: [], folders: [] }), projectPlan: never, kalfa: never } as unknown as Pick<Core, "folders" | "recent" | "addProject" | "createProject" | "projectPlan" | "kalfa" | "makeAgent">;
  const open = (first: string) => renderToStaticMarkup(<AddProject core={core} home={home} first={first} now={new Date(0)} onOpen={() => {}} onAdded={() => {}} onAgent={() => {}} onDismiss={() => {}} />);
  const named = open("~/Projects/new-tool");
  expect(named).toContain('aria-label="Add a Project"');
  expect(named).toContain('value="~/Projects/new-tool"');
  expect(named).toMatch(/<p class="says stale" role="status" aria-busy="false"><\/p>/);
  expect(named).toMatch(/<button[^>]* disabled="">Add it/);
  expect(open("new-tool")).toContain("A folder starts with / or ~.");
  expect(open("~/Projects/")).toContain("Type the name of a new folder, or pick one");
});
