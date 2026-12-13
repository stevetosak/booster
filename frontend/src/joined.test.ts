import { describe, expect, test } from "vitest";
import { keyInInbox, openCounts, passes, topicCards } from "./board";
import { nameOf } from "./cards";
import type { Card } from "./core";
import { card, joined } from "./fixtures";
import { allParts, findCard, joinedText, mergeWhy, progressText, projectsIn, staysText } from "./joined";

const plan = (more: object): Partial<Card> => ({ column: "work", work: { plan: { path: "docs/plan.md", title: "The plan", part: "Parsing", done: 1, total: 3, ...more } } });

describe("a card of several", () => {
  test("has a name that can be read before it has a title", () => {
    expect(nameOf(card("m@p", joined("merge")))).toBe("idea j1 and 1 more");
    expect(nameOf(card("m@p", { ...joined("merge"), title: "One thing" }))).toBe("One thing");
    expect(nameOf(card("m@p", joined("merge", false, [card("a@p", { notes: [{ text: "word ".repeat(40), written: "2026-12-01T15:00:00Z" }] }), card("b@p")])))).toMatch(/^word .*… and 1 more$/);
  });
  test("says what it was made of", () => {
    expect([joinedText(card("1@p")), joinedText(card("m@p", joined("merge"))), joinedText(card("m@p", joined("merge", true))), joinedText(card("t@p", joined("topic")))]).toEqual(["", "2 notes as one card", "2 notes as one Plan", "Plan, 2 steps, 2 notes"]);
  });
  test("is of the Projects of its parts, and is found by their words", () => {
    const c = card("t@p", { ...joined("topic", true, [card("a@p", { title: "Vectors" }), card("b@q")]), title: "Parsing" });
    expect(projectsIn(c)).toEqual(["p", "q"]);
    expect(openCounts([c])).toEqual({ p: 1, q: 1 });
    expect([passes(c, { project: "q", query: "" }, []), passes(c, { project: "r", query: "" }, []), passes(c, { project: "", query: "vect" }, [])]).toEqual([true, false, true]);
  });
  test("leads from each of its parts to itself, however deep", () => {
    const inner = card("m@p", joined("merge"));
    const outer = card("t@p", joined("topic", true, [inner, card("x@p")]));
    expect(allParts(outer).map((p) => p.id)).toEqual(["m", "j1", "j2", "x"]);
    expect(findCard([card("1@p"), outer], "j2")).toEqual({ card: card("j2@p"), holder: outer });
    expect(findCard([outer], "t")).toEqual({ card: outer, holder: outer });
    expect([findCard([outer], "gone"), findCard([outer], undefined)]).toEqual([undefined, undefined]);
  });
});

test("the reason why cards cannot become one", () => {
  const a = card("a@p");
  expect(mergeWhy([a])).toBe("Pick a second card to make them one.");
  expect(mergeWhy([a, card("b@p")])).toBe("");
  expect(mergeWhy([a, card("b@p", joined("merge"))])).toBe("");
  expect(mergeWhy([a, card("b@p", { ...joined("topic"), column: "ready" })])).toBe("One of them is a whole topic, which is one Plan already.");
  expect(mergeWhy([a, card("b@p", { task: { project: "p", id: "t" } })])).toBe("One of them is tied to a Task.");
  expect(mergeWhy([a, card("b@q")])).toBe("One card has one Project, and these are of p and q.");
  expect(mergeWhy([a, card("b@q"), card("c@r")])).toBe("One card has one Project, and these are of p, q and r.");
});

test("the progress of a Plan, and nothing while its page was not read", () => {
  expect(progressText(card("1@p", plan({})))).toBe("1 of 3 steps done");
  expect(progressText(card("1@p", plan({ part: undefined, total: 1 })))).toBe("1 of 1 step done, of the whole page");
  expect([progressText(card("1@p", { column: "work", work: {} })), progressText(card("1@p", plan({ total: 0 })))]).toEqual(["", ""]);
});

test("what of a topic goes to Ready, and what stays", () => {
  const mark = { kind: "duplicate" as const, reason: "r" };
  const cards = [card("1@p", { topic: "t" }), card("2@p", { topic: "t", later: true }), card("3@p", { topic: "t", mark }), card("4@p", { topic: "t", column: "ready" }), card("5@p", { topic: "u" }), card("6@p", { topic: "t" })];
  expect(topicCards("t", cards)).toEqual({ go: [cards[0], cards[5]], later: 1, marked: 1 });
  expect([staysText(0, 0), staysText(1, 0), staysText(0, 2), staysText(2, 1)]).toEqual(["", " 1 card for later stays in Inbox.", " 2 cards with a mark stay in Inbox.", " 2 cards for later and 1 with a mark stay in Inbox."]);
});

test("a topic that goes back to Inbox stands there as its row", () => {
  expect(keyInInbox(card("t@p", { ...joined("topic"), topic: "x" }))).toBe("row:topic:x");
  expect(keyInInbox(card("1@p", { topic: "x" }))).toBe("1");
});
