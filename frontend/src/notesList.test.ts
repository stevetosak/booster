import { describe, expect, test } from "vitest";
import type { Note } from "./core";
import { note, sentAt } from "./fixtures";
import type { NotesSource } from "./notes";
import { changeNotes, firstNotes, followNotes, notesList, openAt, openHere, rowKey, type NotesChange, type NotesState } from "./notesList";

const sent = (text: string) => note(text, sentAt("2026-12-02T10:00:00Z"));
const done = (text: string) => note(text, { done: "2026-12-02T11:00:00Z" });
const src = (current: string, ...notes: Note[]): NotesSource => ({ notes, projects: ["p", "q", "r"], current });
const all = src("q", note("1@p"), note("2@q"), note("3@p"), sent("4@p"), note("5@q"), done("6@q"));

const run = (s: NotesState, from: NotesSource, ...changes: NotesChange[]) => changes.reduce((s, c) => changeNotes(s, c, from), s);
const ids = (notes: readonly Note[]) => notes.map((n) => n.id).join(" ");
const look = (s: NotesState, from = all) => {
  const l = notesList(from, s);
  return { rows: ids(l.rows), shown: l.shown?.id, picked: ids(l.picked), chosen: ids(l.chosen) };
};

describe("the list", () => {
  test("has the current Project's notes first, and shows its first one", () => {
    expect(look(firstNotes)).toEqual({ rows: "2 5 1 3", shown: "2", picked: "", chosen: "2" });
    expect(look(firstNotes, { ...all, current: "p" }).rows).toBe("1 3 2 5");
    expect(look(firstNotes, src("q"))).toEqual({ rows: "", shown: undefined, picked: "", chosen: "" });
  });

  test("has a chip per Project with open notes, which narrows it to that Project", () => {
    expect(notesList(all, firstNotes).chips).toEqual([{ project: "q", count: 2 }, { project: "p", count: 2 }]);
    const s = run(firstNotes, all, { do: "narrow", project: "p" });
    expect(look(s)).toMatchObject({ rows: "1 3", shown: "1" });
    expect(notesList(all, s).chips).toHaveLength(2);
    expect(ids(notesList(all, s).closed)).toBe("4");
    expect(look(run(s, all, { do: "narrow", project: null })).rows).toBe("2 5 1 3");
  });

  test("folds the sent and done notes, and none of them goes to a session", () => {
    expect(ids(notesList(all, firstNotes).closed)).toBe("6 4");
    const s = run(firstNotes, all, { do: "unfold" });
    expect(look(s).rows).toBe("2 5 1 3 6 4");
    expect(look(run(s, all, { do: "show", note: "4" }))).toMatchObject({ shown: "4", chosen: "" });
    expect(look(run(s, all, { do: "show", note: "4" }, { do: "unfold" }))).toMatchObject({ rows: "2 5 1 3", shown: "2" });
  });
});

describe("several notes picked", () => {
  test("a pick starts from the note on the right, and the list's order holds", () => {
    const s = run(firstNotes, all, { do: "show", note: "3" }, { do: "pick", note: "1" }, { do: "pick", note: "2" });
    expect(look(s)).toEqual({ rows: "2 5 1 3", shown: "3", picked: "2 1 3", chosen: "2 1 3" });
  });

  test("a second pick takes a note out, and the last one left is the note on the right", () => {
    const two = run(firstNotes, all, { do: "pick", note: "5" });
    expect(look(two).picked).toBe("2 5");
    expect(look(run(two, all, { do: "pick", note: "2" }))).toMatchObject({ shown: "5", picked: "", chosen: "5" });
    expect(look(run(firstNotes, all, { do: "pick", note: "2" }))).toEqual(look(firstNotes));
  });

  test("a plain click and the clear end the choice", () => {
    const two = run(firstNotes, all, { do: "pick", note: "5" });
    expect(look(run(two, all, { do: "show", note: "1" }))).toMatchObject({ shown: "1", picked: "" });
    expect(look(run(two, all, { do: "clear" }))).toMatchObject({ shown: "2", picked: "" });
  });

  test("a sent or done note is never picked, and a chip does not end the choice", () => {
    expect(run(firstNotes, all, { do: "pick", note: "4" })).toBe(firstNotes);
    const fromSent = run(firstNotes, all, { do: "unfold" }, { do: "show", note: "6" }, { do: "pick", note: "1" });
    expect(look(fromSent)).toMatchObject({ shown: "1", picked: "" });
    expect(look(run(firstNotes, all, { do: "pick", note: "5" }, { do: "narrow", project: "p" })).picked).toBe("2 5");
  });
});

describe("opening", () => {
  test("at a note found elsewhere: the chip and the fold open as far as its row needs", () => {
    const narrowed = run(firstNotes, all, { do: "pick", note: "5" }, { do: "narrow", project: "q" });
    expect(openAt(narrowed, note("1@p"))).toEqual({ ...firstNotes, note: "1" });
    expect(openAt(narrowed, note("2@q"))).toEqual({ ...firstNotes, only: "q", note: "2" });
    expect(openAt(firstNotes, sent("4@p"))).toEqual({ ...firstNotes, unfolded: true, note: "4" });
  });

  test("at the current Project's notes: the one on the right when it is of this Project, else the first", () => {
    const at = (s: NotesState, current: string) => look(openHere(s, { ...all, current }), { ...all, current });
    const five = run(firstNotes, all, { do: "show", note: "5" });
    expect(at(five, "q").shown).toBe("5");
    expect(at(five, "p")).toMatchObject({ rows: "1 3 2 5", shown: "1" });
    expect(at({ ...five, only: "q" }, "p")).toMatchObject({ rows: "1 3 2 5", shown: "1" });
    expect(at({ ...five, only: "q" }, "q").rows).toBe("2 5");
    expect(openHere(five, { ...all, current: "r" })).toBe(five); // it has no notes
  });
});

describe("news of the notes", () => {
  test("the note that took the place of a sent or done one shows", () => {
    const five = run(firstNotes, all, { do: "show", note: "5" });
    expect(look(followNotes(five, all, src("q", note("1@p"), note("2@q"), note("3@p"), done("5@q"))), src("q", note("1@p"), note("2@q"), note("3@p"), done("5@q")))).toMatchObject({ rows: "2 1 3", shown: "1" });
    expect(followNotes(five, all, all)).toEqual(five);
  });

  test("a picked note that went out leaves the choice", () => {
    const three = run(firstNotes, all, { do: "pick", note: "5" }, { do: "pick", note: "1" });
    const one = src("q", note("1@p"), sent("2@q"), note("3@p"), note("5@q"));
    expect(look(followNotes(three, all, one), one).picked).toBe("5 1");
    const two = src("q", note("1@p"), sent("2@q"), note("3@p"), sent("5@q"));
    expect(look(followNotes(three, all, two), two)).toMatchObject({ shown: "1", picked: "" });
  });

  test("a chip whose Project has no open notes any more gives way to all", () => {
    expect(followNotes({ ...firstNotes, only: "q" }, all, src("q", note("1@p"), sent("2@q"))).only).toBeNull();
  });

  test("Done has its way back until the Operator goes on", () => {
    const s = run(firstNotes, all, { do: "done", note: "6" });
    expect(notesList(all, s).undo?.id).toBe("6");
    expect(notesList(all, run(s, all, { do: "show", note: "1" })).undo).toBeUndefined();
    expect(notesList(src("q", note("6@q")), s).undo).toBeUndefined(); // it is back
  });
});

test("the keys of a row: the arrows show the next note, with Ctrl they only go there, and Space picks", () => {
  const rows = ["2", "5", "1"];
  const key = (key: string, at: string, more = {}) => rowKey({ key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...more }, rows, at);
  expect(key("ArrowDown", "2")).toEqual({ go: "5", show: true });
  expect(key("ArrowUp", "2")).toEqual({ go: "2", show: true });
  expect(key("End", "2")).toEqual({ go: "1", show: true });
  expect(key("Home", "1", { ctrlKey: true })).toEqual({ go: "2", show: false });
  expect(key("ArrowDown", "5", { ctrlKey: true })).toEqual({ go: "1", show: false });
  expect(key(" ", "5")).toEqual({ pick: "5" });
  expect(key("Enter", "5")).toBeNull();
  expect(key("ArrowDown", "5", { altKey: true })).toBeNull();
  expect(key("ArrowDown", "gone")).toBeNull();
});
