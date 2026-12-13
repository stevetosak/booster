import { expect, test } from "vitest";
import { project, session } from "./fixtures";
import { contextOf, isWritten, noDraft, projectFor, readDraft } from "./newNote";

test("the context says what the window showed", () => {
  const s = { ...session("a@p:idle"), name: "parser work" };
  expect(contextOf("sessions", s, "/home/me")).toBe('the session "parser work" (Claude Code in /p/p)');
  expect(contextOf("sessions", { ...s, worktree: "/home/me/p" }, "/home/me")).toBe('the session "parser work" (Claude Code in ~/p)');
  expect(contextOf("overview", s, "/home/me")).toBe("the Overview");
  expect(contextOf("board", s, "/home/me")).toBe("the Board");
  expect(contextOf("sessions", null, "/home/me")).toBe("");
  expect(contextOf("sessions", null, "/home/me", { path: "internal/a.go", dir: "/home/me/p" })).toBe('the file "internal/a.go" (in ~/p)');
});

test("a new note is for the Project on the screen, else the last one", () => {
  const projects = [project("p"), project("q")];
  expect(projectFor("q", "p", projects)).toBe("q");
  expect(projectFor("", "q", projects)).toBe("q");
  expect(projectFor("", "gone", projects)).toBe("p");
  expect(projectFor("", "", [])).toBe("");
});

test("a draft is kept once it says something, and one from before the title is read", () => {
  expect([isWritten(noDraft), isWritten({ title: " ", text: "\n" }), isWritten({ title: "a", text: "" })]).toEqual([false, false, true]);
  expect(readDraft('{"project":"p","text":"an idea","context":"Notes"}')).toEqual({ project: "p", title: "", text: "an idea", context: "Notes", of: "" });
  expect(readDraft('{"project":"p","text":"an idea","context":"a file","of":"q"}').of).toBe("q");
  for (const bad of ["", "null", "{", '{"project":"p"}']) expect(readDraft(bad)).toEqual(noDraft);
});
