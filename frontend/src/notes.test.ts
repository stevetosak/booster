import { expect, test } from "vitest";
import { note, project, sentAt, session, shell } from "./fixtures";
import { agentsFor, closedNotes, closedText, contextOf, notesCount, openByProject, openCounts, projectFor, sentTo } from "./notes";

test("the context says what the window showed", () => {
  const s = { ...session("a@p:idle"), name: "notes work" };
  expect(contextOf("sessions", s, "/home/me")).toBe('the session "notes work" (Claude Code in /p/p)');
  expect(contextOf("sessions", { ...s, worktree: "/home/me/p" }, "/home/me")).toBe('the session "notes work" (Claude Code in ~/p)');
  expect(contextOf("overview", s, "/home/me")).toBe("the Overview");
  expect(contextOf("notes", s, "/home/me")).toBe("Notes");
  expect(contextOf("sessions", null, "/home/me")).toBe("");
  expect(contextOf("sessions", null, "/home/me", { path: "internal/a.go", dir: "/home/me/p" })).toBe('the file "internal/a.go" (in ~/p)');
});

const done = { done: "2026-12-01T18:00:00Z" };
const notes = [note("1@q"), note("2@p"), note("3@gone"), note("4@q", sentAt("2026-12-01T16:00:00Z")), note("5@q"), note("6@p", done), note("7@p", sentAt("2026-12-01T17:00:00Z"))];

test("the open notes go by Project: the current one, the others in their order, and one that is gone last", () => {
  const order = (current: string) => openByProject({ notes, projects: ["p", "q", "empty"], current }).map((g) => `${g.project}:${g.notes.map((n) => n.id).join(",")}`);
  expect(order("p")).toEqual(["p:2", "q:1,5", "gone:3"]);
  expect(order("q")).toEqual(["q:1,5", "p:2", "gone:3"]);
  expect(order("")).toEqual(["p:2", "q:1,5", "gone:3"]);
});

test("the closed notes are the sent and the done ones, the last closed first", () => {
  expect(closedNotes(notes).map((n) => n.id)).toEqual(["6", "7", "4"]);
  expect(closedText(closedNotes(notes))).toBe("2 sent, 1 done");
  expect(closedText([notes[5]])).toBe("1 done");
  expect(closedText([])).toBe("");
});

test("the counts are of the open notes", () => {
  expect(openCounts(notes)).toEqual({ q: 2, p: 1, gone: 1 });
  expect(notesCount(notes)).toBe("4 open notes, 2 sent, 1 done");
  expect(notesCount([notes[0]])).toBe("1 open note");
});

test("notes go to the agents of their Projects, never to a shell", () => {
  const sessions = [session("a@p:idle"), shell("b@p"), session("c@q:working"), session("d@p:waiting"), session("e@r"), session("f")];
  expect(agentsFor([note("1@p")], sessions).map((s) => s.id)).toEqual(["a", "d"]);
  expect(agentsFor([note("1@p"), note("2@q")], sessions).map((s) => s.id)).toEqual(["a", "c", "d"]);
});

test("a new note is for the Project on the screen, else the last one", () => {
  const projects = [project("p"), project("q")];
  expect(projectFor("q", "p", projects)).toBe("q");
  expect(projectFor("", "q", projects)).toBe("q");
  expect(projectFor("", "gone", projects)).toBe("p");
  expect(projectFor("", "", [])).toBe("");
});

test("a sent note names its session as the tab does, and its kind once it is gone", () => {
  const toNew = note("1@p", { sent: { session: "a", title: "claude", at: "2026-12-01T16:00:00Z" } });
  expect(sentTo(toNew, [{ ...session("a@p:idle"), name: "notes work" }])).toBe("notes work");
  expect(sentTo(toNew, [])).toBe("Claude Code");
  expect(sentTo(note("1@p", sentAt("2026-12-01T16:00:00Z")), [])).toBe("Parser");
});
