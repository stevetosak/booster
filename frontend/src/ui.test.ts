import { describe, expect, test } from "vitest";
import { project, session } from "./fixtures";
import type { Note } from "./core";
import { currentSession, initial, reduce, shownSession, type Action, type UI } from "./ui";

const feed = (...sessions: string[]): Action => ({ type: "feed", feed: { projects: ["p", "q"].map((n) => project(n)), sessions: sessions.map(session) } });
const run = (ui: UI, ...actions: Action[]) => actions.reduce(reduce, ui);
/** The first feed, with the sessions on the screen instead of the Board. */
const start = (...sessions: string[]) => run(initial("", ""), feed(...sessions), { type: "view", view: "board", open: false });
/** The window in short: the group and the session on the screen. */
const at = (ui: UI) => `${ui.group || "folders"}/${shownSession(ui)?.id ?? "-"}`;

test("the window opens on the Board, or on the wanted session", () => {
  const board = run(initial("q", ""), feed("a@p", "b@q"));
  expect(board.view).toBe("board");
  expect(board.group).toBe("q");
  expect(currentSession(board)?.id).toBe("b");
  expect(at(run(initial("p", "b"), feed("a@p", "b@q")))).toBe("q/b");
  expect(initial("", "b").view).toBe("sessions");
});

describe("the first feed", () => {
  test("shows the first group with sessions", () => expect(at(start("b@q", "a@q"))).toBe("q/b"));
  test("shows the first Project when there are none", () => expect(at(start())).toBe("p/-"));
  test("shows Folders when only it has sessions", () => expect(at(start("x"))).toBe("folders/x"));
  test("shows the group of the last time", () => expect(at(run(initial("q", ""), feed("a@p"), { type: "view", view: "board" }))).toBe("q/-"));
  test("forgets a group that is gone", () => expect(at(run(initial("old", ""), feed("a@q"), { type: "view", view: "board" }))).toBe("q/a"));
  test("shows the wanted session", () => expect(at(run(initial("p", "b"), feed("a@p", "b@q")))).toBe("q/b"));
});

test("a new session is shown once the feed has it", () => {
  const ui = run(start("a@p"), { type: "session", id: "n" });
  expect(at(ui)).toBe("p/a");
  expect(at(run(ui, feed("a@p", "b@p")))).toBe("p/a");
  const shown = run(ui, feed("a@p", "n@q"));
  expect(at(shown)).toBe("q/n");
  expect(at(run(shown, { type: "group", key: "p" }, feed("a@p", "n@q")))).toBe("p/a"); // only once
});

test("each group keeps its session", () => {
  const ui = run(start("a@p", "b@p", "c@q"), { type: "session", id: "b" }, { type: "group", key: "q" });
  expect(at(ui)).toBe("q/c");
  expect(at(run(ui, { type: "group", key: "p" }))).toBe("p/b");
});

test("a session that ends gives way to its neighbor, also in a group behind", () => {
  const ui = run(start("a@p", "b@p", "c@p", "d@q"), { type: "session", id: "b" }, { type: "group", key: "q" }, feed("a@p", "c@p", "d@q"));
  expect(at(ui)).toBe("q/d");
  expect(at(run(ui, { type: "group", key: "p" }))).toBe("p/c");
  expect(at(run(ui, feed("a@p", "c@p")))).toBe("q/-"); // the group stays
});

test("a group that leaves the registry gives way", () => {
  const ui = run(start("a@p", "b@q"), { type: "group", key: "q" });
  expect(at(run(ui, { type: "feed", feed: { projects: [project("p")], sessions: [session("a@p"), session("b")] } }))).toBe("p/a");
});

test("Folders stays selected while it is empty", () => {
  expect(at(run(start("a@p"), { type: "group", key: "" }, feed("a@p")))).toBe("folders/-");
});

describe("moving", () => {
  const ui = start("a@p", "b@p:waiting", "c@q:waiting");
  test("by number", () => {
    expect(at(run(ui, { type: "tab", index: 1 }))).toBe("p/b");
    expect(at(run(ui, { type: "tab", index: 5 }))).toBe("p/a");
  });
  test("by step", () => {
    expect(at(run(ui, { type: "step", step: 1 }))).toBe("p/b");
    expect(at(run(ui, { type: "step", step: -1 }))).toBe("p/b");
    expect(at(run(start(), { type: "step", step: 1 }))).toBe("p/-");
  });
  test("to the next that waits", () => {
    const b = run(ui, { type: "nextWaiting" });
    expect(at(b)).toBe("p/b");
    const c = run(b, { type: "nextWaiting" });
    expect(at(c)).toBe("q/c");
    expect(at(run(c, { type: "nextWaiting" }))).toBe("p/b");
    expect(run(start("a@p"), { type: "nextWaiting" })).toEqual(start("a@p"));
  });
  test("from the Board to the session that is behind it", () => {
    const board = run(ui, { type: "session", id: "b" }, { type: "group", key: "q" }, { type: "session", id: "c" }, { type: "view", view: "board" });
    expect(at(board)).toBe("q/-");
    expect(currentSession(board)?.id).toBe("c");
    expect(at(run(board, { type: "nextWaiting" }))).toBe("p/b");
    expect(at(run(start("a@p:waiting"), { type: "view", view: "board" }, { type: "nextWaiting" }))).toBe("p/a");
  });
});

test("the Board opens, closes and gives way", () => {
  const view = "board";
  const ui = run(start("a@p"), { type: "view", view });
  expect(ui.view).toBe(view);
  expect(shownSession(ui)).toBeNull();
  expect(run(ui, { type: "view", view }).view).toBe("sessions");
  expect(run(ui, { type: "view", view, open: true }).view).toBe(view);
  expect(run(ui, { type: "session", id: "a" }).view).toBe("sessions");
  expect(run(ui, { type: "group", key: "p" }).view).toBe("sessions");
  expect(run(ui, feed("a@p", "b@p")).view).toBe(view);
});

test("the rail shows and hides, and keeps what it was told", () => {
  const ui = start("a@p");
  expect(ui.rail).toBe(true);
  expect(run(ui, { type: "rail" }).rail).toBe(false);
  expect(run(ui, { type: "rail" }, { type: "rail" }).rail).toBe(true);
  expect(run(ui, { type: "rail", shown: true }).rail).toBe(true);
  expect(initial("", "", false).rail).toBe(false);
});

test("the Notes pane starts folded, and opens and folds", () => {
  const ui = start("a@p");
  expect(ui.notesPane).toBe(false);
  expect(run(ui, { type: "notesPane" }).notesPane).toBe(true);
  expect(run(ui, { type: "notesPane" }, { type: "notesPane" }).notesPane).toBe(false);
  expect(run(ui, { type: "notesPane", shown: false }).notesPane).toBe(false);
  expect(run(ui, { type: "notesPane" }, { type: "view", view: "board" }, { type: "view", view: "board" }).notesPane).toBe(true);
});

test("a moved Project takes its place at once, until the next feed", () => {
  const order = (ui: UI) => ui.feed?.projects.map((p) => p.name).join("");
  const three: Action = { type: "feed", feed: { projects: ["p", "q", "r"].map((n) => project(n)), sessions: [] } };
  const ui = run(start(), three, { type: "move", name: "r", to: 0 });
  expect(order(ui)).toBe("rpq");
  expect(order(run(ui, { type: "move", name: "p", to: 2 }))).toBe("rqp");
  expect(run(ui, { type: "move", name: "gone", to: 0 })).toBe(ui);
  expect(order(run(ui, three))).toBe("pqr");
  expect(run(initial("", ""), { type: "move", name: "p", to: 1 }).feed).toBeNull();
});

test("the search belongs to the session on the screen", () => {
  const ui = run(start("a@p", "b@p"), { type: "search" });
  expect(ui.search).toBe(true);
  expect(run(ui, { type: "search" }).search).toBe(false);
  expect(run(ui, { type: "session", id: "a" }).search).toBe(true);
  expect(run(ui, { type: "session", id: "b" }).search).toBe(false);
  expect(run(ui, { type: "view", view: "board" }).search).toBe(false);
  expect(run(ui, feed("a@p")).search).toBe(true);
  expect(run(ui, feed("b@p")).search).toBe(false);
  expect(run(start(), { type: "search" }).search).toBe(false);
});

test("a dialog about a note that is gone or sent closes", () => {
  const note = (id: string, sent = false): Note => ({ id, project: "p", text: "an idea", created: "", ...(sent ? { sent: { session: "a", title: "a", at: "" } } : {}) });
  const withNotes = (...notes: Note[]): Action => ({ type: "feed", feed: { projects: [project("p")], sessions: [session("a@p")], notes } });
  for (const dialog of [{ kind: "send", note: "n" }, { kind: "note", note: "n" }, { kind: "new", group: "p", note: "n" }] as const) {
    const ui = run(start("a@p"), withNotes(note("n")), { type: "dialog", dialog });
    expect(run(ui, withNotes(note("n"))).dialog).toEqual(dialog);
    expect(run(ui, withNotes(note("n", true))).dialog).toBeNull();
    expect(run(ui, withNotes()).dialog).toBeNull();
  }
  const fresh = run(start("a@p"), { type: "dialog", dialog: { kind: "note" } });
  expect(run(fresh, withNotes()).dialog).toEqual({ kind: "note" });
});

test("a dialog about a session that ended closes", () => {
  for (const dialog of [{ kind: "close", session: "b" }, { kind: "rename", session: "b" }] as const) {
    const ui = run(start("a@p", "b@p"), { type: "dialog", dialog });
    expect(run(ui, feed("a@p", "b@p")).dialog).toEqual(dialog);
    expect(run(ui, feed("a@p")).dialog).toBeNull();
  }
  const ui = run(start("a@p"), { type: "dialog", dialog: { kind: "switch" } });
  expect(run(ui, feed()).dialog).toEqual({ kind: "switch" });
  expect(run(ui, { type: "group", key: "q" }).dialog).toBeNull();
  expect(run(ui, { type: "session", id: "a" }).dialog).toBeNull();
  expect(run(ui, { type: "dialog", dialog: null }).dialog).toBeNull();
});
