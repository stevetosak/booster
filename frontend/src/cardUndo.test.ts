import { describe, expect, test } from "vitest";
import { stepsBack } from "./cardUndo";
import type { Card } from "./core";
import { card, closedAt } from "./fixtures";

const done = closedAt("2026-12-13T09:00:00Z");
const order = ["a", "b", "c", "d"];
const back = (was: Partial<Card>, now: Partial<Card>) => stepsBack([card("b@p", was)], [card("b@p", now)], order).map(({ card: _, ...step }) => step);

describe("the way back", () => {
  test("from Ready, and to its old place there", () => {
    expect(back({}, { column: "ready" })).toEqual([{ place: { column: "inbox" } }]);
    expect(back({ column: "ready" }, {})).toEqual([{ place: { column: "ready", before: "c" } }]);
    expect(stepsBack([card("d@p", { column: "ready" })], [card("d@p", { column: "ready" })], order)).toEqual([{ card: "d", place: { before: "" } }]);
  });
  test("to its topic, out of one, and to Later", () => {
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
