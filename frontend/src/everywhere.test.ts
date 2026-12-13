import { describe, expect, test } from "vitest";
import { actionsAt } from "./actions";
import type { Note } from "./core";
import { firstLine, listKey, scopesOf, sectionsOf, symbolMark, type SettingHit, type Sources } from "./everywhere";
import { project, session } from "./fixtures";
import { groupsOf } from "./model";
import { settingDefs } from "./pageSettings";
import { valueText } from "./settingDefs";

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
    settings: settingDefs.map((def): SettingHit => ({ def, value: valueText(def, def.default), ...(def.control === "switch" ? { on: true } : {}) })),
    notes: [note("n1", "\n  make the notes   pane wider\nsecond line"), note("n2", "Board filter", new Date(2026, 11, 1, 21, 21).toISOString())],
    actions: actionsAt({ group: true, project: true, code: true, session: false, prompt: false, transcript: false, ordered: false, agent: false, file: true, shellKept: false, notes: 0, doneNote: false }),
    files: { project: "booster", paths: ["internal/notes/notes.go", "frontend/src/NotesPlace.tsx", "README.md"] },
  };
}

const titles = (q: string, scope: Parameters<typeof sectionsOf>[2] = "all") => sectionsOf(sources(), q, scope, now).map((s) => [s.title, s.rows.map((r) => r.label)]);

describe("sectionsOf", () => {
  test("a query matches across every section that has a match", () => {
    expect(titles("notes")).toEqual([
      ["Files in booster", ["notes.go", "NotesPlace.tsx"]],
      ["Sessions", ["Notes test"]],
      ["Notes", ["make the notes pane wider"]],
      ["Actions", ["Notes view", "Open the Notes"]],
    ]);
  });

  test("one scope lists only its own rows", () => {
    expect(titles("notes", "sessions")).toEqual([["Sessions", ["Notes test"]]]);
    expect(titles("", "projects")).toEqual([["Projects", ["booster", "kalfa", "Folders"]]]);
  });

  test("files show with no query only in their own scope", () => {
    expect(titles("").map(([t]) => t)).not.toContain("Files in booster");
    expect(titles("", "files")).toEqual([["Files in booster", ["notes.go", "NotesPlace.tsx", "README.md"]]]);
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
    expect(files.rows[0]).toMatchObject({ kind: "file", path: "frontend/src/NotesPlace.tsx", labelMarks: [{ start: 0, end: 1 }, { start: 5, end: 6 }] });
    const [actions] = sectionsOf(sources(), "find in files", "actions", now);
    expect(actions.rows[0]).toMatchObject({ kind: "action", command: { do: "search" }, where: "Ctrl+Shift+F" });
  });
});

describe("symbols", () => {
  const found = [
    { name: "Double", kind: 12, container: "main", path: "util.go", at: { line: 4, column: 5 } },
    { name: "Notes", kind: 23, container: "", path: "internal/notes/notes.go", at: { line: 9, column: 5 } },
  ];
  const withSymbols = (): Sources => ({ ...sources(), symbols: { project: "booster", found } });

  test("show only in their own scope, matched, with their container and place", () => {
    expect(sectionsOf(withSymbols(), "notes", "all", now).map((s) => s.title)).not.toContain("Symbols in booster");
    const [sec] = sectionsOf(withSymbols(), "dbl", "symbols", now);
    expect(sec.title).toBe("Symbols in booster");
    expect(sec.rows).toHaveLength(1);
    expect(sec.rows[0]).toMatchObject({ kind: "symbol", label: "Double", where: "main · util.go:4", symbol: found[0] });
    expect(sectionsOf(withSymbols(), "notes", "symbols", now)[0].rows[0].where).toBe("internal/notes/notes.go:9");
  });

  test("a symbol's kind gives its mark", () => {
    expect([12, 6, 23, 11, 13, 8, 2].map(symbolMark)).toEqual(["function", "function", "type", "type", "value", "value", "other"]);
  });
});

describe("the settings", () => {
  const found = (q: string, scope: Parameters<typeof sectionsOf>[2] = "settings") =>
    sectionsOf(sources(), q, scope, now)
      .filter((s) => s.scope === "settings")
      .flatMap((s) => s.rows.map((r) => (r.kind === "setting" ? [r.label, r.where, r.setting.value, r.setting.on] : [])));
  test("are found by their name or their key, with their value; only a switch has a state", () => {
    expect(found("font size")).toEqual([["Font size", "terminal.fontSize", "14 px", undefined]]);
    expect(found("autosave")).toEqual([["Save on its own", "editor.autosave", "On", true]]);
  });
  test("show with no query only in their own scope", () => {
    expect(found("")).toHaveLength(13);
    expect(found("", "all")).toEqual([]);
    expect(found("font size", "all")).toHaveLength(1);
  });
});

describe("the output", () => {
  const hits = [
    { session: "s1", turn: 2, who: "agent" as const, text: "…in the settings file.", ranges: [[8, 21]] as [number, number][] },
    { session: "x", turn: 0, who: "you" as const, text: "Where is the settings file?", ranges: [[13, 26]] as [number, number][] },
    { session: "ended", turn: 4, who: "you" as const, text: "settings file", ranges: [[0, 13]] as [number, number][] },
  ];
  const withOutput = (more = false): Sources => ({ ...sources(), output: { query: "settings file", found: { hits, more } } });

  test("shows only in its own scope, in the core's order, without a session that ended", () => {
    expect(sectionsOf(withOutput(), "settings file", "all", now).map((s) => s.scope)).not.toContain("output");
    const [sec] = sectionsOf(withOutput(), "settings file", "output", now);
    expect(sec.title).toBe("Output");
    expect(sec.rows.map((r) => [r.label, r.where])).toEqual([["Notes test", "turn 3, Claude Code"], ["Claude Code", "turn 1, you"]]);
    expect(sec.rows[0]).toMatchObject({ kind: "output", hit: hits[0], query: "settings file", state: "waiting" });
    expect(sectionsOf(withOutput(true), "settings file", "output", now)[0].title).toBe("Output, the last 3 turns");
  });

  test("has nothing before the core answered", () => expect(sectionsOf(sources(), "settings file", "output", now)).toEqual([]));

  test("Enter opens the hit that is selected, and Tab goes round the scopes", () => {
    const key = (key: string, shiftKey = false) => ({ key, shiftKey, ctrlKey: false, altKey: false });
    const [hit] = sectionsOf(withOutput(), "settings file", "output", now)[0].rows;
    const scopes = scopesOf(true);
    expect(listKey(key("Enter"), hit, scopes, "output")).toEqual({ open: hit });
    expect(listKey(key("Enter"), undefined, scopes, "output")).toBeNull();
    expect(listKey(key("Tab"), hit, scopes, "output")).toEqual({ scope: "all" });
    expect(listKey(key("Tab", true), hit, scopes, "all")).toEqual({ scope: "output" });
    expect(listKey({ ...key("Tab"), ctrlKey: true }, hit, scopes, "all")).toBeNull();
    expect(listKey(key("a"), hit, scopes, "output")).toBeNull();
  });
});

test("scopesOf leaves Files and Symbols out without a Project", () => {
  expect(scopesOf(false)).toEqual(["all", "projects", "sessions", "notes", "settings", "actions", "output"]);
  expect(scopesOf(true)).toEqual(["all", "projects", "files", "symbols", "sessions", "notes", "settings", "actions", "output"]);
});

test("firstLine", () => {
  expect(firstLine("\n\n  a   b\nc")).toBe("a b");
  expect(firstLine("x".repeat(120))).toHaveLength(100);
});

describe("actionsAt", () => {
  const names = (p: Parameters<typeof actionsAt>[0]) => actionsAt(p).map((a) => a.name);
  test("a prompt that waits can be delivered, and only where one waits", () => {
    const here = { group: true, project: true, code: false, session: true, prompt: true, transcript: false, ordered: false, agent: true, file: false, shellKept: false, notes: 0, doneNote: false };
    expect(names(here)).toContain("Deliver the waiting prompt now");
    expect(names({ ...here, prompt: false })).not.toContain("Deliver the waiting prompt now");
  });
  test("the Overview has the actions that work everywhere", () => {
    const overview = names({ group: false, project: false, code: false, session: false, prompt: false, transcript: false, ordered: false, agent: false, file: false, shellKept: false, notes: 0, doneNote: false });
    expect(overview).toContain("Switch Project");
    expect(overview).toContain("Add a Project");
    expect(overview).not.toContain("New session");
    expect(overview).toEqual(expect.arrayContaining(["Shells view", "Open a shell here"]));
    expect(overview).not.toContain("Let Shells follow the session");
    expect(overview).not.toContain("Find in files");
  });
  test("a pinned shell can follow again", () => {
    expect(names({ group: false, project: false, code: false, session: false, prompt: false, transcript: false, ordered: false, agent: false, file: false, shellKept: true, notes: 0, doneNote: false })).toContain("Let Shells follow the session");
  });
  test("Written order is a Project's, and the list of its sessions needs the order on", () => {
    const here = { group: true, project: true, code: false, session: true, prompt: false, transcript: false, ordered: false, agent: true, file: false, shellKept: false, notes: 0, doneNote: false };
    expect(names(here)).toContain("Written order");
    expect(names(here)).not.toContain("Number another session's writes");
    expect(names({ ...here, ordered: true })).toContain("Number another session's writes");
    expect(names({ ...here, project: false })).not.toContain("Written order");
    expect(names({ ...here, transcript: true })).not.toContain("Search the scrollback");
  });
  test("the code room has find in files and save, a terminal its scrollback", () => {
    expect(names({ group: true, project: true, code: true, session: false, prompt: false, transcript: false, ordered: false, agent: false, file: true, shellKept: false, notes: 0, doneNote: false })).toEqual(expect.arrayContaining(["Find in files", "Save the files", "Close the file", "Show another checkout"]));
    expect(names({ group: true, project: true, code: false, session: true, prompt: false, transcript: false, ordered: false, agent: true, file: false, shellKept: false, notes: 0, doneNote: false })).toEqual(expect.arrayContaining(["Search the scrollback", "End the session"]));
  });
});

test("the Notes place has its ways out as actions, for one note or for the picked ones", () => {
  const nowhere = { group: false, project: false, code: false, session: false, prompt: false, transcript: false, ordered: false, agent: false, file: false, shellKept: false };
  const names = (notes: number, doneNote = false) => actionsAt({ ...nowhere, notes, doneNote }).map((a) => a.name).filter((n) => /\bnotes?\b/.test(n) && n !== "Write a note");
  expect(names(0)).toEqual([]);
  expect(names(1)).toEqual(["Send the note to a session", "New session with the note", "Edit the note", "Mark the note done"]);
  expect(names(3)).toEqual(["Send the picked notes to a session", "New session with the picked notes"]);
  expect(names(0, true)).toEqual(["Put the done note back"]);
});
