import { describe, expect, test } from "vitest";
import { actionsAt } from "./actions";
import { listKey, scopesOf, sectionsOf, symbolMark, type SettingHit, type Sources } from "./everywhere";
import { card, closedAt, joined, project, session } from "./fixtures";
import { groupsOf } from "./model";
import { settingDefs } from "./pageSettings";
import { valueText } from "./settingDefs";

const now = new Date(2026, 11, 2, 16, 0);
const note = (text: string) => [{ text, written: new Date(2026, 11, 2, 9, 5).toISOString() }];

function sources(): Sources {
  const feed = { projects: [project("booster"), project("kalfa")], sessions: [{ ...session("s1@booster:waiting"), name: "Notes test" }, session("x")] };
  return {
    groups: groupsOf(feed),
    sessions: feed.sessions,
    settings: settingDefs.map((def): SettingHit => ({ def, value: valueText(def, def.default), ...(def.control === "switch" ? { on: true } : {}) })),
    cards: [
      card("c2@booster", { title: "Board filter", notes: note("the notes are hard to find"), ...closedAt(new Date(2026, 11, 1, 21, 21).toISOString()), archived: "2026-12-02T10:00:00Z" }),
      card("c1@booster", { notes: note("\n  make the notes   pane wider\nsecond line") }),
    ],
    actions: actionsAt({ group: true, project: true, code: true, session: false, prompt: false, question: false, transcript: false, ordered: false, agent: false, file: true, shellKept: false, offers: false, picked: 0, unsorted: true }),
    files: { project: "booster", paths: ["internal/notes/notes.go", "frontend/src/NotesPlace.tsx", "README.md"] },
  };
}

const titles = (q: string, scope: Parameters<typeof sectionsOf>[2] = "all") => sectionsOf(sources(), q, scope, now).map((s) => [s.title, s.rows.map((r) => r.label)]);

describe("sectionsOf", () => {
  test("a query matches across every section that has a match; a card also by the words of its notes", () => {
    expect(titles("notes")).toEqual([
      ["Files in booster", ["notes.go", "NotesPlace.tsx"]],
      ["Sessions", ["Notes test"]],
      ["Cards", ["make the notes pane wider", "Board filter"]],
      ["Actions", ["Sort the new notes now"]],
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
    expect(where("make the notes pane wider")).toBe("booster, Inbox, 09:05");
    expect(where("Board filter")).toBe("booster, archive, yesterday 21:21");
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
    expect(found("")).toHaveLength(14);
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
  expect(scopesOf(false)).toEqual(["all", "projects", "sessions", "cards", "settings", "actions", "output"]);
  expect(scopesOf(true)).toEqual(["all", "projects", "files", "symbols", "sessions", "cards", "settings", "actions", "output"]);
});

describe("actionsAt", () => {
  const names = (p: Parameters<typeof actionsAt>[0]) => actionsAt(p).map((a) => a.name);
  test("a prompt that waits can be delivered, and only where one waits", () => {
    const here = { group: true, project: true, code: false, session: true, prompt: true, question: false, transcript: false, ordered: false, agent: true, file: false, shellKept: false, offers: false, picked: 0, unsorted: false };
    expect(names(here)).toContain("Deliver the waiting prompt now");
    expect(names({ ...here, prompt: false })).not.toContain("Deliver the waiting prompt now");
  });
  test("a question in an agent's last text can need no answer, and only where one stands", () => {
    const here = { group: true, project: true, code: false, session: true, prompt: false, question: true, transcript: false, ordered: false, agent: true, file: false, shellKept: false, offers: false, picked: 0, unsorted: false };
    expect(names(here)).toContain("The agent's question needs no answer");
    expect(names({ ...here, question: false })).not.toContain("The agent's question needs no answer");
  });
  test("the Overview has the actions that work everywhere", () => {
    const overview = names({ group: false, project: false, code: false, session: false, prompt: false, question: false, transcript: false, ordered: false, agent: false, file: false, shellKept: false, offers: false, picked: 0, unsorted: false });
    expect(overview).toContain("Switch Project");
    expect(overview).toContain("Add a Project");
    expect(overview).not.toContain("New session");
    expect(overview).toEqual(expect.arrayContaining(["Shells view", "Open a shell here"]));
    expect(overview).not.toContain("Let Shells follow the session");
    expect(overview).not.toContain("Find in files");
  });
  test("the repositories that are not here have an action while there are some", () => {
    const here = { group: false, project: false, code: false, session: false, prompt: false, question: false, transcript: false, ordered: false, agent: false, file: false, shellKept: false, offers: false, picked: 0, unsorted: false };
    expect(names(here)).not.toContain("Clone or add repositories of your Agents that are not here");
    expect(names({ ...here, offers: true })).toContain("Clone or add repositories of your Agents that are not here");
  });
  test("a pinned shell can follow again", () => {
    expect(names({ group: false, project: false, code: false, session: false, prompt: false, question: false, transcript: false, ordered: false, agent: false, file: false, shellKept: true, offers: false, picked: 0, unsorted: false })).toContain("Let Shells follow the session");
  });
  test("Written order is a Project's, and the list of its sessions needs the order on", () => {
    const here = { group: true, project: true, code: false, session: true, prompt: false, question: false, transcript: false, ordered: false, agent: true, file: false, shellKept: false, offers: false, picked: 0, unsorted: false };
    expect(names(here)).toContain("Written order");
    expect(names(here)).not.toContain("Number another session's writes");
    expect(names({ ...here, ordered: true })).toContain("Number another session's writes");
    expect(names({ ...here, project: false })).not.toContain("Written order");
    expect(names({ ...here, transcript: true })).not.toContain("Search the scrollback");
  });
  test("the code room has find in files and save, a terminal its scrollback", () => {
    expect(names({ group: true, project: true, code: true, session: false, prompt: false, question: false, transcript: false, ordered: false, agent: false, file: true, shellKept: false, offers: false, picked: 0, unsorted: false })).toEqual(expect.arrayContaining(["Find in files", "Save the files", "Close the file", "Show another checkout"]));
    expect(names({ group: true, project: true, code: false, session: true, prompt: false, question: false, transcript: false, ordered: false, agent: true, file: false, shellKept: false, offers: false, picked: 0, unsorted: false })).toEqual(expect.arrayContaining(["Search the scrollback", "End the session"]));
  });
});

test("a card that stands in another one is found by its name and leads to the one that holds it", () => {
  const parts = [card("a@booster", { title: "Read the old years" }), card("b@booster", { title: "Vectors for the words" })];
  const plan = card("t@booster", { ...joined("topic", true, parts), title: "Finding a tree", column: "ready" });
  const rows = (q: string) => sectionsOf({ ...sources(), cards: [plan] }, q, "cards", now).flatMap((s) => s.rows).map((r) => [r.kind === "card" && r.card.id, r.label, r.where]);
  expect(rows("vectors")).toEqual([["t", "Vectors for the words", expect.stringContaining("in “Finding a tree”, Ready")]]);
  expect(rows("tree")).toEqual([["t", "Finding a tree", expect.not.stringContaining("in “")]]);
  expect(rows("")).toHaveLength(1);
});

test("picked cards and unsorted notes have their actions, only while there are some", () => {
  const nowhere = { group: false, project: false, code: false, session: false, prompt: false, question: false, transcript: false, ordered: false, agent: false, file: false, shellKept: false, offers: false };
  const names = (picked: number, unsorted = false) => actionsAt({ ...nowhere, picked, unsorted }).map((a) => a.name).filter((n) => /picked|Sort/.test(n));
  expect(names(0)).toEqual([]);
  expect(names(2)).toEqual(["Send the picked cards to a session", "New session with the picked cards"]);
  expect(names(0, true)).toEqual(["Sort the new notes now"]);
});
