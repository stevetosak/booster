import { describe, expect, test } from "vitest";
import { actionsAt } from "./actions";
import type { Note } from "./core";
import { firstLine, scopesOf, sectionsOf, type Sources } from "./everywhere";
import { project, session } from "./fixtures";
import { groupsOf } from "./model";

const now = new Date(2026, 11, 2, 16, 0);
const note = (id: string, text: string, sent?: string): Note => ({
  id, project: "booster", text, created: new Date(2026, 11, 2, 9, 5).toISOString(),
  ...(sent ? { sent: { session: "s1", title: "", at: sent } } : {}),
});

function sources(): Sources {
  const feed = { projects: [project("booster"), project("kalfa")], sessions: [{ ...session("s1@booster:waiting"), name: "Notes test" }, session("x")] };
  return {
    groups: groupsOf(feed),
    sessions: feed.sessions,
    notes: [note("n1", "\n  make the notes   pane wider\nsecond line"), note("n2", "Board filter", new Date(2026, 11, 1, 21, 21).toISOString())],
    actions: actionsAt({ group: true, project: true, code: true, session: false, file: true }),
    files: { project: "booster", paths: ["internal/notes/notes.go", "frontend/src/NotesPane.tsx", "README.md"] },
  };
}

const titles = (q: string, scope: Parameters<typeof sectionsOf>[2] = "all") => sectionsOf(sources(), q, scope, now).map((s) => [s.title, s.rows.map((r) => r.label)]);

describe("sectionsOf", () => {
  test("a query matches across every section that has a match", () => {
    expect(titles("notes")).toEqual([
      ["Files in booster", ["notes.go", "NotesPane.tsx"]],
      ["Sessions", ["Notes test"]],
      ["Notes", ["make the notes pane wider"]],
    ]);
  });

  test("one scope lists only its own rows", () => {
    expect(titles("notes", "sessions")).toEqual([["Sessions", ["Notes test"]]]);
    expect(titles("", "projects")).toEqual([["Projects", ["booster", "kalfa", "Folders"]]]);
  });

  test("files show with no query only in their own scope", () => {
    expect(titles("").map(([t]) => t)).not.toContain("Files in booster");
    expect(titles("", "files")).toEqual([["Files in booster", ["notes.go", "NotesPane.tsx", "README.md"]]]);
  });

  test("All shows a few rows of each section", () => {
    const all = sectionsOf(sources(), "", "all", now);
    expect(all.find((s) => s.scope === "actions")?.rows).toHaveLength(4);
    expect(sectionsOf(sources(), "", "actions", now)[0].rows.length).toBeGreaterThan(4);
  });

  test("each row says where it is", () => {
    const rows = sectionsOf(sources(), "", "all", now).flatMap((s) => s.rows);
    const where = (label: string) => rows.find((r) => r.label === label)?.where;
    expect(where("booster")).toBe("1 session, 1 waits");
    expect(where("Folders")).toBe("1 session outside every Project");
    expect(where("Notes test")).toBe("booster, waits for you");
    expect(where("make the notes pane wider")).toBe("booster, written 09:05");
    expect(where("Board filter")).toBe("booster, sent yesterday 21:21");
  });

  test("a row carries what opening it needs, with the typed letters marked", () => {
    const [files] = sectionsOf(sources(), "NP", "files", now);
    expect(files.rows[0]).toMatchObject({ kind: "file", path: "frontend/src/NotesPane.tsx", labelMarks: [{ start: 0, end: 1 }, { start: 5, end: 6 }] });
    const [actions] = sectionsOf(sources(), "find in files", "actions", now);
    expect(actions.rows[0]).toMatchObject({ kind: "action", command: { do: "search" }, where: "Ctrl+Shift+F" });
  });
});

test("scopesOf leaves Files out without a Project", () => {
  expect(scopesOf(false)).toEqual(["all", "projects", "sessions", "notes", "actions"]);
  expect(scopesOf(true)).toContain("files");
});

test("firstLine", () => {
  expect(firstLine("\n\n  a   b\nc")).toBe("a b");
  expect(firstLine("x".repeat(120))).toHaveLength(100);
});

describe("actionsAt", () => {
  const names = (p: Parameters<typeof actionsAt>[0]) => actionsAt(p).map((a) => a.name);
  test("the Board has the actions that work everywhere", () => {
    const board = names({ group: false, project: false, code: false, session: false, file: false });
    expect(board).toContain("Switch Project");
    expect(board).not.toContain("New session");
    expect(board).not.toContain("Find in files");
  });
  test("the code room has find in files and save, a terminal its scrollback", () => {
    expect(names({ group: true, project: true, code: true, session: false, file: true })).toEqual(expect.arrayContaining(["Find in files", "Save the files", "Close the file"]));
    expect(names({ group: true, project: true, code: false, session: true, file: false })).toEqual(expect.arrayContaining(["Search the scrollback", "End the session"]));
  });
});
