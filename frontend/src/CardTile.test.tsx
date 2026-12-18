import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CardTile, EndMark } from "./CardTile";
import type { Card } from "./core";
import { card, closedAt } from "./fixtures";

const tile = (more: Partial<Card>) => renderToStaticMarkup(<CardTile card={card("1@p", { title: "The tap", ...more })} owner doing={null} picked={false} open={false} landed={false} tab age="now" aside="" />);

test("a dropped card has not the mark of finished work", () => {
  const mark = (how: "dropped" | "hand" | "kalfa") => renderToStaticMarkup(<EndMark card={card("1@p", closedAt("2026-12-13T09:00:00Z", { how }))} />);
  expect(mark("dropped")).toContain("lucide-ban");
  expect([mark("hand"), mark("kalfa")].every((m) => m.includes("lucide-check"))).toBe(true);
});

test("a card with no Project says whether it is of the Personal layer", () => {
  expect(tile({ project: "", personal: true })).toContain('<span class="board-none">Personal</span>');
  expect(tile({ project: "" })).toContain('<span class="board-none">No project</span>');
  expect(tile({})).not.toContain("board-none");
});
