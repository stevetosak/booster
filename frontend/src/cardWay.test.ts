import { expect, test } from "vitest";
import { cardWay } from "./cardWay";

const from = { x: 100, y: 50 };

test("the line to one at the card's height is straight", () => {
  expect(cardWay(from, { x: 180, y: 50 })).toBe("M100 50H180");
  expect(cardWay(from, { x: 180, y: 51 })).toBe("M100 50H180");
});

test("the others part from one line beside the card, with round corners", () => {
  expect(cardWay(from, { x: 180, y: 90 })).toBe("M100 50H118Q130 50 130 62V78Q130 90 142 90H180");
  expect(cardWay(from, { x: 180, y: 10 })).toBe("M100 50H118Q130 50 130 38V22Q130 10 142 10H180");
});

test("the corners of a small step take half of it each", () => {
  expect(cardWay(from, { x: 180, y: 60 })).toBe("M100 50H125Q130 50 130 55V55Q130 60 135 60H180");
});
