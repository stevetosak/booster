import { expect, test } from "vitest";
import { movedCards } from "./CardGlide";
import type { Card, Column } from "./core";

const card = (id: string, column: Column) => ({ id, column }) as Card;

test("a card glides when it stands in another column than before, and one that is new or gone does not", () => {
  const was = [card("pier", "work"), card("lamp", "you"), card("tide", "ready"), card("gone", "work")];
  expect(movedCards(was, [card("pier", "you"), card("lamp", "you"), card("tide", "work"), card("new", "inbox")])).toEqual(["pier", "tide"]);
  expect(movedCards(was, was)).toEqual([]);
});
