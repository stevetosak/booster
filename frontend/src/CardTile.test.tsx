import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CardTile, EndMark, tileProps } from "./CardTile";
import { closedText } from "./cards";
import type { Card } from "./core";
import { card, closedAt } from "./fixtures";

const tile = (more: Partial<Card>) => renderToStaticMarkup(<CardTile card={card("1@p", { title: "The tap", ...more })} owner doing={null} picked={false} open={false} landed={false} tab age="now" aside="" />);

test("a dropped card has not the mark of finished work", () => {
  const mark = (how: "dropped" | "hand" | "kalfa") => renderToStaticMarkup(<EndMark card={card("1@p", closedAt("2026-12-13T09:00:00Z", { how }))} />);
  expect(mark("dropped")).toContain("lucide-ban");
  expect([mark("hand"), mark("kalfa")].every((m) => m.includes("lucide-check"))).toBe(true);
});

test("what has a day alone shows the day, never minutes or hours", () => {
  const noon = new Date(2026, 11, 13, 12, 0);
  const of = (more: Partial<Card>) => tileProps(card("1@p", { notes: [], title: "The tap", ...more }), { cards: [], sessions: [], home: "", now: noon, project: "", picked: [], open: null, landed: new Set(), at: null }).age;
  const day = (d: number, month = 11) => new Date(2026, month, d).toISOString();
  expect([of({ added: day(13), addedDay: true }), of({ added: day(12, 10), addedDay: true }), of({ added: day(13) })]).toEqual(["today", "12 Nov", "12 h"]);
  const closed = closedAt(day(13), { how: "dropped", day: true });
  expect([of({ ...closed, added: day(1) }), closedText(closed.closed!, noon)]).toEqual(["today", "today"]);
  // A note that the Operator wrote on it has its time.
  expect(of({ added: day(12), addedDay: true, notes: [{ text: "It drips", written: new Date(2026, 11, 13, 9, 0).toISOString() }] })).toBe("3 h");
});

test("a card with no Project says whether it is of the Personal layer", () => {
  expect(tile({ project: "", personal: true })).toContain('<span class="board-none">Personal</span>');
  expect(tile({ project: "" })).toContain('<span class="board-none">No project</span>');
  expect(tile({})).not.toContain("board-none");
});
