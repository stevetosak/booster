import { describe, expect, test } from "vitest";
import { inboxGroups, noFilter, type BoardSource } from "./board";
import { asksMenu, asksMove, cardKey, cardMenu, cardWays, groupKey, groupMenu } from "./cardCommands";
import type { Card } from "./core";
import { card, closedAt, joined } from "./fixtures";

const since = "2026-12-13T09:00:00Z";
const marked: Partial<Card> = { mark: { kind: "duplicate", reason: "r" } };
const ready: Partial<Card> = { column: "ready" };
const started = (start: Card["start"]): Partial<Card> => ({ column: "ready", start });
const given = started({ state: "given", session: { id: "a", title: "Main" } });
const ended = started({ state: "given", session: { id: "a", title: "Main" }, ended: true });
const elsewhere = started({ state: "elsewhere", machine: "den" });
const work: Partial<Card> = { column: "work", work: { session: "a" } };
const asks: Partial<Card> = { column: "you", work: { session: "a", question: { words: "asks", since } } };
const result: Partial<Card> = { column: "you", work: { result: { verdict: "holds", at: since } } };
const done = closedAt(since);

/** A key as "alt+shift+ArrowRight". */
const key = (text: string) => {
  const parts = text.split("+");
  const code = parts.pop()!;
  const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code === "Space" ? " " : code;
  return { key, code, ctrlKey: parts.includes("ctrl"), altKey: parts.includes("alt"), shiftKey: parts.includes("shift"), metaKey: parts.includes("meta") };
};

describe("the menu of a card", () => {
  const menu = (more: Partial<Card>) => cardMenu(card("1@p", more)).map((o) => o.command).join(" ");
  test("has what its place allows", () => {
    expect(menu({})).toBe("open ready topic later send start edit pick hand");
    expect(menu({ later: true })).toContain("outOfLater");
    expect(menu(marked)).toBe("open confirm refuse send start edit pick hand");
    expect(menu(ready)).toBe("open up down inbox send start edit pick hand");
    expect(menu(given)).toBe("open up down inbox again session send start edit pick hand");
    expect(menu(started({ state: "queued", session: { id: "a", title: "Main" } }))).toBe("open up down inbox session send start edit pick hand");
    expect(menu(started({ state: "line" }))).toBe(menu(ready));
    for (const stuck of [ended, elsewhere, started({ state: "waits" }), started({ state: "failed" })]) expect(menu(stuck)).toBe("open up down inbox again send start edit pick hand");
    expect(menu(work)).toBe("open session");
    expect(menu(asks)).toBe("open session");
    expect(menu(result)).toBe("open accept sendBack session");
    expect(menu(done)).toBe("open putBack delete");
  });
  test("a card of several can be taken apart before its work, and a whole topic goes back to Inbox instead", () => {
    expect(menu(joined("merge"))).toBe("open ready topic later send start edit split pick hand");
    expect(menu({ ...joined("merge", true), ...ready })).toBe("open up down inbox send start edit split pick hand");
    expect(menu({ ...joined("merge"), ...marked })).not.toContain("split");
    expect(menu({ ...joined("merge"), ...work })).toBe("open session");
    expect(menu({ ...joined("topic"), ...ready })).toBe("open up down inbox send start pick hand");
    expect(cardMenu(card("1@p", { ...joined("topic"), ...ready })).find((o) => o.command === "inbox")!.label).toBe("Back to Inbox as a topic");
    expect(cardMenu(card("1@p", joined("merge"))).find((o) => o.command === "split")!.label).toBe("Split into its 2 cards");
  });
  test("no control sets In work or For you, and only a closed card is deleted", () => {
    for (const more of [{}, marked, ready, work, asks, result]) expect(menu(more)).not.toContain("delete");
    expect(menu({ ...work, made: true })).toBe("open session");
  });
});

test("an open card has one first way out of it", () => {
  const ways = (more: Partial<Card>) => cardWays(card("1@p", more)).map((w) => (w.primary ? `${w.label}!` : w.label));
  expect(ways({})).toEqual(["Move to Ready!", "Edit", "Later", "Done by hand"]);
  expect(ways(marked)).toEqual(["Close it as a duplicate!", "Keep it"]);
  expect(ways(ready)).toEqual(["Back to Inbox!", "Edit"]);
  expect(ways(given)).toEqual(["Back to Inbox!", "Edit", "Go to its session"]);
  expect(ways(started({ state: "waits", session: { id: "a", title: "Main" } }))).toEqual(["Back to Inbox!", "Edit", "Give again"]);
  for (const stuck of [ended, started({ state: "failed" })]) expect(ways(stuck)).toEqual(["Give again!", "Back to Inbox", "Edit"]);
  expect(ways(elsewhere)).toEqual(["Back to Inbox!", "Edit", "Start it here"]);
  expect(ways(started({ state: "elsewhere" }))).toEqual(["Start it here!", "Back to Inbox", "Edit"]);
  expect(ways(work)).toEqual(["Go to its session!"]);
  expect(ways({ column: "work", work: {} })).toEqual(["Start a session!"]);
  expect(ways(asks)).toEqual(["Answer in its session!"]);
  expect(ways(result)).toEqual(["Accept!", "Send back"]);
  expect(ways(done)).toEqual(["Put it back in Inbox"]);
  expect(ways(joined("merge"))).toEqual(["Move to Ready!", "Edit", "Later", "Done by hand", "Split into its 2 cards"]);
  expect(ways({ ...joined("merge"), ...given })).toEqual(["Back to Inbox!", "Edit", "Split into its 2 cards", "Go to its session"]);
  expect(ways({ ...joined("topic"), ...ready })).toEqual(["Back to Inbox as a topic!"]);
});

describe("the keys on a card", () => {
  const does = (text: string, more: Partial<Card> = {}) => cardKey(key(text), card("1@p", more));
  test("move it, where a hand may", () => {
    expect([does("alt+shift+ArrowRight"), does("alt+shift+ArrowRight", marked), does("alt+shift+ArrowRight", result), does("alt+shift+ArrowRight", ready), does("alt+shift+ArrowRight", work)]).toEqual(["ready", "open", "accept", null, null]);
    expect([does("alt+shift+ArrowLeft", ready), does("alt+shift+ArrowUp", ready), does("alt+shift+ArrowDown", ready), does("alt+shift+ArrowLeft")]).toEqual(["inbox", "up", "down", null]);
    expect(asksMove(key("alt+shift+ArrowRight"))).toBe(true);
    expect(asksMove(key("ArrowRight"))).toBe(false);
  });
  test("open it, pick it, change it, place it, and go to its session", () => {
    expect([does("Enter"), does("Space"), does("F2"), does("KeyT"), does("KeyL"), does("KeyL", { later: true })]).toEqual(["open", "pick", "edit", "topic", "later", "outOfLater"]);
    expect([does("ctrl+Enter", work), does("ctrl+Enter", asks), does("ctrl+Enter")]).toEqual(["session", "session", null]);
    expect([does("F2", work), does("KeyT", ready), does("KeyL", marked), does("ctrl+KeyT"), does("KeyX")]).toEqual([null, null, null, null, null]);
  });
  test("change no words of a whole topic", () => expect(does("F2", { ...joined("topic"), ...ready })).toBe(null));
  test("the letters hold with a Cyrillic layout", () => expect(cardKey({ ...key("KeyT"), key: "т" }, card("1@p"))).toBe("topic"));
  test("the menu key and Shift+F10 open the menu", () => expect([key("ContextMenu"), key("shift+F10"), key("F10")].map(asksMenu)).toEqual([true, true, false]));
});

test("a group's menu and its keys", () => {
  const src: BoardSource = {
    cards: [card("1@p", { fresh: true }), card("2@p", { topic: "t" }), card("3@p", { ...marked }), card("4@p", { later: true }), card("5@p", { topic: "t" })],
    topics: [{ id: "t", name: "Parsing" }], problems: [], sort: { running: false }, projects: ["p"], current: "p",
  };
  const groups = inboxGroups(src, noFilter, new Date(2026, 11, 13));
  const of = (kind: string) => groups.find((g) => g.kind === kind)!;
  const menu = (kind: string) => groupMenu(of(kind), false).map((o) => o.command).join(" ");
  expect([menu("new"), menu("topic"), menu("close"), menu("later")]).toEqual(["flip sort", "flip ready rename topic later", "flip confirmAll", "flip"]);
  expect(groupMenu(of("later"), true)[0].label).toBe("Close the group");
  const does = (text: string, kind = "topic") => groupKey(key(text), of(kind));
  expect([does("Enter"), does("Space"), does("F2"), does("KeyT"), does("KeyL"), does("F2", "new"), does("KeyL", "later")]).toEqual(["flip", "flip", "rename", "topic", "later", null, null]);
  expect([does("alt+shift+ArrowRight"), does("alt+shift+ArrowLeft"), does("alt+shift+ArrowRight", "new")]).toEqual(["ready", null, null]);
  const readyLabel = (query: string) => groupMenu(inboxGroups(src, { project: "", query }, new Date(2026, 11, 13)).find((g) => g.kind === "topic")!, true).find((o) => o.command === "ready")!.label;
  expect([readyLabel(""), readyLabel("idea 2")]).toEqual(["Move to Ready as one Plan", "Move all 2 to Ready as one Plan"]);
});
