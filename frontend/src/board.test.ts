import { describe, expect, test } from "vitest";
import { aboutColumn, archiveGroup, archiveShelves, changeBoard, chips, destinations, doneGroups, firstBoard, followBoard, groupOf, inboxGroups, inColumn, isOpen, nextTo, noFilter, openCounts, passes, projectsOf, rowKey, sortText, stopsOf, topicGroup, type BoardChange, type BoardSource, type BoardState } from "./board";
import type { Card } from "./core";
import { card, closedAt } from "./fixtures";

const now = new Date(2026, 11, 13, 12, 0);
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString();
const note = (day: number, text = "an idea") => ({ notes: [{ text, written: at(day) }] });
/** Sorted on 10 December: one note is fresh, two are in a topic, one stands alone, one is marked and one is for later. */
const cards = [
  card("new@p", { ...note(12), fresh: true }),
  card("a@p", { ...note(8, "the parser is slow"), topic: "t" }),
  card("b@q", { ...note(9), topic: "t" }),
  card("alone@q", note(7)),
  card("built@p", { ...note(6), topic: "t", mark: { kind: "built", reason: "it is there" } }),
  card("later@p", { ...note(5), topic: "t", later: true }),
  card("r1@p", { column: "ready" }),
  card("r2@q", { column: "ready" }),
  card("w@p", { column: "work" }),
];
const src: BoardSource = { cards, topics: [{ id: "t", name: "Parsing", about: "Reading files" }, { id: "empty", name: "Empty" }], problems: [], sort: { running: false, last: at(10) }, projects: ["p", "q", "r"], current: "q" };
const run = (s: BoardState, ...changes: BoardChange[]) => changes.reduce((s, c) => changeBoard(s, c, src, now), s);
const ids = (list: readonly Card[]) => list.map((c) => c.id).join(" ");

describe("Inbox", () => {
  const look = (filter = noFilter) => inboxGroups(src, filter, now).map((g) => `${g.id}: ${ids(g.cards)}`);
  test("is New, the topics and what stands alone by their newest note, To close, and Deferred at the foot", () => {
    expect(look()).toEqual(["new: new", "topic:t: b a", "alone: alone", "close: built", "later: later"]);
  });
  test("a filter keeps the groups with a hit, and each says how many it has", () => {
    expect(look({ project: "q", query: "" })).toEqual(["topic:t: b", "alone: alone"]);
    expect(look({ project: "", query: "SLOW" })).toEqual(["topic:t: a"]);
    expect(inboxGroups(src, { project: "q", query: "" }, now)[0]).toMatchObject({ all: 2, name: "Parsing", about: "Reading files", yours: false });
  });
  test("what the Operator placed is never new, and a card of a topic that is gone stands alone", () => {
    expect(groupOf(card("x@p", { fresh: true, yours: ["place"] }), src)).toBe("alone");
    expect(groupOf(card("x@p", { topic: "gone" }), src)).toBe("alone");
    expect(groupOf(card("x@p", { ...note(1), fresh: true }), src)).toBe("new"); // one of another machine is new at any age
  });
  test("New says when the sort comes, and why one failed", () => {
    const soon = new Date(2026, 11, 13, 18, 20).toISOString();
    expect(sortText({ running: true }, now)).toBe("An agent sorts them now");
    expect(sortText({ running: false, next: soon }, now)).toBe("An agent sorts them at 18:20");
    expect(sortText({ running: false, next: at(13) }, now)).toBe("An agent sorts them in a moment");
    expect(sortText({ running: false }, now)).toBe("Sorted when you say so");
    expect(sortText({ running: false, failed: { at: at(13), why: "no network" } }, now)).toBe("The last sort failed: no network");
    expect(sortText({ running: false, next: soon, failed: { at: at(13), why: "no network" } }, now)).toBe("The last sort failed: no network. The next one starts at 18:20");
  });
});

test("the filter reads the names, the words, the topic, the Project and the Task", () => {
  const c = card("x@atlas", { ...note(9, "Faster reads"), title: "Cache", goal: "g1", doneWhen: "d1", topic: "t", task: { project: "atlas", id: "fix-cache" } });
  for (const query of ["cache", "READS", "g1", "d1", "parsing", "atlas", "fix-cache", " "]) expect(passes(c, { project: "", query }, src.topics)).toBe(true);
  expect(passes(c, { project: "", query: "writes" }, src.topics)).toBe(false);
  expect(passes(c, { project: "p", query: "" }, src.topics)).toBe(false);
});

describe("Done and the archive", () => {
  const done = ["t1@p:13:11", "t2@p:13:8", "w1@p:12:23", "w2@q:7:1", "b1@p:6:23", "b2@p:1:9"].map((text) => {
    const [id, day, hour] = text.split(":");
    return card(id, { ...note(1), ...closedAt(at(Number(day), Number(hour))) });
  });
  test("Done has today, the rest of the last seven days, and the seven before", () => {
    const of = { ...src, cards: [...done].reverse() };
    expect(doneGroups(of, noFilter, now).map((g) => `${g.name}: ${ids(g.cards)}`)).toEqual(["Today: t1 t2", "This week: w1 w2", "Last week: b1 b2"]);
    expect(doneGroups(of, { project: "q", query: "" }, now).map((g) => g.id)).toEqual(["week"]);
  });
  test("the archive has a shelf per Project, with its cards under their topics", () => {
    const gone = [card("1@p", { topic: "t" }), card("2@q"), card("3@p"), card("4@p", { topic: "t" })];
    expect(archiveShelves(gone, noFilter, src.topics).map((s) => `${s.project} ${s.count} ${s.topics.map((t) => `${t.name}: ${ids(t.cards)}`).join(", ")}`)).toEqual(["p 3 Parsing: 1 4, On their own: 3", "q 1 On their own: 2"]);
    expect(archiveShelves(gone, { project: "", query: "parsing" }, src.topics)).toHaveLength(1);
  });
});

test("the words and the counts", () => {
  const about = (id: Card["column"], working = 0) => aboutColumn(src, id, inColumn(src, id), working, now);
  expect(about("inbox")).toBe("1 new, last sorted 10 Dec 09:00");
  expect(about("ready")).toBe("in your order");
  expect(about("work", 1)).toBe("1 agent works");
  expect(about("done")).toBe("");
  expect(chips(src)).toEqual({ all: 9, each: [{ project: "q", count: 3 }, { project: "p", count: 6 }] });
  expect(openCounts([...cards, card("d@p", closedAt(at(12)))])).toEqual({ p: 6, q: 3 });
  expect(projectsOf(cards)).toEqual(["p", "q"]);
});

describe("what is open", () => {
  const topic = topicGroup("t");
  test("one group at a time in Inbox, and one in Done", () => {
    const one = run(firstBoard, { do: "flip", group: "new" }, { do: "flip", group: topic });
    expect(["new", topic, "today"].map((g) => isOpen(g, one))).toEqual([false, true, true]);
    expect(isOpen(topic, run(one, { do: "flip", group: topic }))).toBe(false);
    const archive = run(one, { do: "flip", group: archiveGroup });
    expect([isOpen(archiveGroup, archive), isOpen("today", archive), isOpen(topic, archive)]).toEqual([true, false, true]);
  });
  test("with a filter the groups with a hit, until they do not fit: then one at a time", () => {
    const hits = run(firstBoard, { do: "narrow", query: "idea" });
    expect(isOpen(topic, hits)).toBe(true);
    expect(isOpen(topic, run(hits, { do: "flip", group: topic }))).toBe(false);
    const tight = run(hits, { do: "overflow" });
    expect(isOpen(topic, tight)).toBe(false);
    const one = run(tight, { do: "flip", group: topic }, { do: "flip", group: "new" });
    expect([isOpen(topic, one), isOpen("new", one)]).toEqual([false, true]);
    expect(isOpen(topic, run(one, { do: "narrow", query: "ide" }))).toBe(true); // another filter tries again
  });
  test("a card that is looked for opens its group, and takes a filter away that hides it", () => {
    expect(run(firstBoard, { do: "reveal", card: cards[1] }).inbox).toBe(topic);
    expect(run(firstBoard, { do: "narrow", project: "q" }, { do: "reveal", card: cards[1] })).toMatchObject({ project: "", inbox: topic });
    expect(run(firstBoard, { do: "reveal", card: card("x@p", closedAt(at(8))) }).done).toBe("week");
    expect(run(firstBoard, { do: "reveal", card: card("x@p", { ...closedAt(at(1)), archived: at(12) }) })).toMatchObject({ done: archiveGroup, shelf: "p" });
    expect(run(firstBoard, { do: "reveal", card: cards[3] })).toBe(firstBoard);
  });
});

describe("the choice of several", () => {
  test("has only cards whose work has not begun, in the order that they were picked", () => {
    const s = run(firstBoard, { do: "pick", card: "r1" }, { do: "pick", card: "a" }, { do: "pick", card: "w" }, { do: "pick", card: "gone" });
    expect(s.picked).toEqual(["r1", "a"]);
    expect(run(s, { do: "pick", card: "r1" }).picked).toEqual(["a"]);
    expect(run(s, { do: "unpick" }).picked).toEqual([]);
  });
  test("follows the cards, and the chip of a Project with no card goes", () => {
    const s = run(firstBoard, { do: "pick", card: "a" }, { do: "pick", card: "b" }, { do: "narrow", project: "q" });
    expect(followBoard(s, src)).toBe(s);
    expect(followBoard(s, { ...src, cards: [cards[1]] })).toMatchObject({ picked: ["a"], project: "" });
  });
});

test("the keys stop at each row and at the cards of what is open", () => {
  const stops = (state: BoardState, archive: readonly Card[] | null = null) => stopsOf(src, state, archive, now).join(" ");
  const rest = "r1 r2 w row:archive";
  expect(stops(firstBoard)).toBe(`row:new row:topic:t alone row:close row:later ${rest}`);
  expect(stops(run(firstBoard, { do: "flip", group: topicGroup("t") }))).toBe(`row:new row:topic:t b a alone row:close row:later ${rest}`);
  const old = [card("old@p", { ...closedAt(at(1)), archived: at(12) })];
  const inArchive = run(firstBoard, { do: "flip", group: archiveGroup });
  expect(stops(inArchive, old)).toContain(`${rest} row:shelf:p`);
  expect(stops(run(inArchive, { do: "shelf", project: "p" }), old)).toContain("row:shelf:p old");
});

describe("the keys after a card left", () => {
  const next = (id: string, state = firstBoard) => nextTo([id], src, state, now);
  test("go to the next one in its column or group, else to what stands next in Inbox", () => {
    expect([next("r1"), next("r2"), next("w")]).toEqual(["r2", "r1", null]);
    expect([next("b"), next("a")]).toEqual(["a", "b"]);
    expect(next("new")).toBe(rowKey("topic:t"));
    expect(next("alone")).toBe(rowKey("close"));
    expect(nextTo(["a", "b"], src, firstBoard, now)).toBe("alone");
    expect(next("gone")).toBeNull();
  });
});

describe("where cards of Inbox can go", () => {
  const names = (of: string[], query = "") => destinations(of, query, src).map((d) => `${d.to || "+"} ${d.name}${d.count === undefined ? "" : ` ${d.count}`}`);
  test("the topics, on its own and Deferred, without where they stand", () => {
    expect(names(["new"])).toEqual(["t Parsing 2", "empty Empty 0", "alone On its own", "later Deferred"]);
    expect(names(["a", "b"])).toEqual(["empty Empty 0", "alone On its own", "later Deferred"]);
    expect(names(["a", "new"])).toContain("t Parsing 2");
  });
  test("a name that is not there makes a new topic", () => {
    expect(names(["new"], "pars")).toEqual(["t Parsing 2", "+ pars"]);
    expect(names(["new"], "PARSING")).toEqual(["t Parsing 2"]);
    expect(names(["a"], "parsing")).toEqual([]);
  });
  test("a topic has cards that go to the other machines, or cards that stay", () => {
    const cards = [card("here@p"), card("away@q", { shared: true })];
    const topics = [{ id: "h", name: "Here", of: "local" as const }, { id: "s", name: "There", of: "shared" as const }, { id: "e", name: "Empty" }];
    const names = (of: string[], query = "") => destinations(of, query, { ...src, cards, topics }).filter((d) => !["alone", "later"].includes(d.to)).map((d) => d.to || `+ ${d.name}`);
    expect([names(["here"]), names(["away"]), names(["here", "away"])]).toEqual([["h", "e"], ["s", "e"], ["e"]]);
    // A name of the other kind is free, and for both kinds together one that neither has.
    expect([names(["here"], "there"), names(["away"], "there"), names(["here", "away"], "there")]).toEqual([["+ there"], ["s"], []]);
  });
});
