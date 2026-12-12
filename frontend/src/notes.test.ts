import { expect, test } from "vitest";
import type { Note } from "./core";
import { project, session, shell } from "./fixtures";
import { agentsFor, clock, contextOf, openByProject, openCount, openCounts, projectFor, sentNotes, sentTo } from "./notes";

const note = (id: string, project: string, sentAt?: string): Note => ({
  id, project, text: "an idea", created: "2026-12-01T15:00:00Z",
  ...(sentAt ? { sent: { session: "a", title: "a", at: sentAt } } : {}),
});

test("the context says what the window showed", () => {
  const s = { ...session("a@p:idle"), name: "notes work" };
  expect(contextOf("sessions", s, "/home/me")).toBe('the session "notes work" (Claude Code in /p/p)');
  expect(contextOf("sessions", { ...s, worktree: "/home/me/p" }, "/home/me")).toBe('the session "notes work" (Claude Code in ~/p)');
  expect(contextOf("board", s, "/home/me")).toBe("the Board");
  expect(contextOf("sessions", null, "/home/me")).toBe("");
  expect(contextOf("sessions", null, "/home/me", { path: "internal/a.go", dir: "/home/me/p" })).toBe('the file "internal/a.go" (in ~/p)');
});

test("the open notes go by Project, in the Projects' order", () => {
  const notes = [note("1", "q"), note("2", "p"), note("3", "gone"), note("4", "q", "2026-12-01T16:00:00Z"), note("5", "q")];
  expect(openByProject(notes, [project("p"), project("q"), project("empty")]).map((g) => `${g.project}:${g.notes.map((n) => n.id).join(",")}`)).toEqual([
    "p:2",
    "q:1,5",
    "gone:3",
  ]);
  expect(openCount(notes)).toBe(4);
  expect(openCounts([...notes, note("6", "p", "2026-12-01T17:00:00Z")])).toEqual({ q: 2, p: 1, gone: 1 });
  expect(openCount(undefined)).toBe(0);
});

test("the last sent note comes first", () => {
  const notes = [note("1", "p", "2026-12-01T15:00:00Z"), note("2", "p"), note("3", "p", "2026-12-01T17:00:00Z")];
  expect(sentNotes(notes).map((n) => n.id)).toEqual(["3", "1"]);
});

test("a note goes to the agents of its Project, never to a shell", () => {
  const sessions = [session("a@p:idle"), shell("b@p"), session("c@q:working"), session("d@p:waiting")];
  expect(agentsFor(note("1", "p"), sessions).map((s) => s.id)).toEqual(["a", "d"]);
});

test("a new note is for the Project on the screen, else the last one", () => {
  const projects = [project("p"), project("q")];
  expect(projectFor("q", "p", projects)).toBe("q");
  expect(projectFor("", "q", projects)).toBe("q");
  expect(projectFor("", "gone", projects)).toBe("p");
  expect(projectFor("", "", [])).toBe("");
});

test("the clock shows the date only on another day", () => {
  const now = new Date(2026, 11, 1, 18, 0);
  expect(clock(new Date(2026, 11, 1, 9, 5).toISOString(), now)).toBe("09:05");
  expect(clock(new Date(2026, 10, 30, 23, 59).toISOString(), now)).toBe("2026-11-30 23:59");
});

test("a sent note names its session as the tab does, and its kind once it is gone", () => {
  const toNew = { ...note("1", "p"), sent: { session: "a", title: "claude", at: "2026-12-01T16:00:00Z" } };
  expect(sentTo(toNew, [{ ...session("a@p:idle"), name: "notes work" }])).toBe("notes work");
  expect(sentTo(toNew, [])).toBe("Claude Code");
  expect(sentTo({ ...toNew, sent: { ...toNew.sent, title: "booster" } }, [])).toBe("booster");
});
