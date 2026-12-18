import { describe, expect, test } from "vitest";
import { startedAgain, startsIn, stepsBack, undoStarts, wordsBack } from "./cardUndo";
import type { Card } from "./core";
import { card, closedAt, joined } from "./fixtures";

const done = closedAt("2026-12-13T09:00:00Z");
const order = ["a", "b", "c", "d"];
const back = (was: Partial<Card>, now: Partial<Card>) => stepsBack([card("b@p", was)], [card("b@p", now)], order).map(({ card: _, ...step }) => step);

describe("the way back", () => {
  test("from Ready, and to its old place there", () => {
    expect(back({}, { column: "ready" })).toEqual([{ place: { column: "inbox" } }]);
    expect(back({ column: "ready" }, {})).toEqual([{ place: { column: "ready", before: "c" } }]);
    expect(stepsBack([card("d@p", { column: "ready" })], [card("d@p", { column: "ready" })], order)).toEqual([{ card: "d", place: { before: "" } }]);
  });
  test("to its topic, out of one, and to Deferred", () => {
    expect(back({ topic: "t" }, { topic: "u" })).toEqual([{ place: { topic: "t" } }]);
    expect(back({}, { topic: "u" })).toEqual([{ place: { topic: "" } }]);
    expect(back({ topic: "t" }, { topic: "t", later: true })).toEqual([{ place: { later: false } }]);
    expect(back({ topic: "t", later: true }, { topic: "u" })).toEqual([{ place: { topic: "t", later: true } }]);
    expect(back({ later: true }, { column: "ready" })).toEqual([{ place: { column: "inbox", later: true } }]);
  });
  test("a closed card is put back first", () => {
    expect(back({}, done)).toEqual([{ putBack: true }]);
    expect(back({ column: "ready" }, done)).toEqual([{ putBack: true }, { place: { column: "ready", before: "c" } }]);
  });
  test("several of Ready find the ones that they stood before", () => {
    const was = ["a", "b", "c"].map((id) => card(`${id}@p`, { column: "ready" }));
    const now = ["a", "b", "c"].map((id) => card(`${id}@p`));
    expect(stepsBack(was, now, order).map((s) => `${s.card}<${"place" in s ? s.place.before : ""}`)).toEqual(["c<d", "b<c", "a<b"]);
  });
  test("nothing for a card that did not change or that is gone", () => {
    expect(back({ topic: "t" }, { topic: "t" })).toEqual([]);
    expect(stepsBack([card("b@p")], [], order)).toEqual([]);
  });
});

test("a whole topic that went back to Inbox is made a Plan again, and one that only moved in Ready is not", () => {
  const plan: Partial<Card> = { ...joined("topic"), column: "ready", topic: "t" };
  const was = card("b@p", plan);
  expect(stepsBack([was], [card("b@p", { ...plan, column: "inbox" })], order)).toEqual([{ card: "b", topic: was, before: "c" }]);
  expect(stepsBack([was], [card("b@p", { ...plan, ...done })], order)).toEqual([{ card: "b", putBack: true }, { card: "b", topic: was, before: "c" }]);
  expect(back(plan, plan)).toEqual([{ place: { before: "c" } }]);
});

test("an Undo says what an agent starts again", () => {
  const steps = stepsBack(["a", "b"].map((id) => card(`${id}@p`, { column: "ready" })), ["a", "b"].map((id) => card(`${id}@p`)), order);
  expect(startsIn(steps)).toBe(2);
  expect(startsIn(stepsBack([card("b@p")], [card("b@p", { column: "ready" })], order))).toBe(0);
  expect([undoStarts(0, 1), undoStarts(1, 1), undoStarts(2, 2), undoStarts(1, 3)]).toEqual([
    "", " Undo puts it back in Ready, where an agent starts it.", " Undo puts them back in Ready, where an agent starts them.", " Undo puts 1 of them back in Ready, where an agent starts it.",
  ]);
  const was = ["a", "b", "c"].map((id) => card(`${id}@p`, { title: id.toUpperCase(), column: id === "b" ? "inbox" : "ready" }));
  expect([startedAgain(1, was), startedAgain(2, was)]).toEqual(["“A” is Ready again: an agent starts it now.", "2 cards are Ready again: an agent starts them now."]);
});

test("the words of a card that is made anew stay the Operator's or an agent's", () => {
  const was = card("a@p", { title: "Parsing", goal: "Reads both", doneWhen: "The tests pass", yours: ["place", "title"] });
  expect(wordsBack(was, card("b@p"))).toEqual({ yours: { title: "Parsing" }, agents: { goal: "Reads both", doneWhen: "The tests pass" } });
  expect(wordsBack(was, card("b@p", { title: "Parsing", goal: "Reads both", doneWhen: "The tests pass" }))).toEqual({ yours: {}, agents: {} });
});
