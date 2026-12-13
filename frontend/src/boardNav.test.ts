import { describe, expect, test } from "vitest";
import { beside, fitting, isArrow, type Arrow } from "./boardNav";

describe("the next card in a direction", () => {
  /** Two columns of cards of another height, and a third one far to the right. */
  const box = (left: number, top: number, height = 40) => ({ left, right: left + 100, top, bottom: top + height });
  const cards = [
    { id: "a1", box: box(0, 0) }, { id: "a2", box: box(0, 44) }, { id: "a3", box: box(0, 88) },
    { id: "b1", box: box(110, 0, 70) }, { id: "b2", box: box(110, 74, 70) },
    { id: "c1", box: box(220, 10) },
  ];
  const from = (id: string, key: Arrow) => beside(cards.find((c) => c.id === id)!.box, cards.filter((c) => c.id !== id), key)?.id;
  test("up and down stay in the column", () => {
    expect([from("a1", "ArrowDown"), from("a2", "ArrowDown"), from("a3", "ArrowDown")]).toEqual(["a2", "a3", undefined]);
    expect([from("a3", "ArrowUp"), from("a1", "ArrowUp")]).toEqual(["a2", undefined]);
  });
  test("to a side goes to the nearest in height of the next column", () => {
    expect([from("a1", "ArrowRight"), from("a3", "ArrowRight"), from("b2", "ArrowRight")]).toEqual(["b1", "b2", "c1"]);
    expect([from("b2", "ArrowLeft"), from("c1", "ArrowLeft"), from("a1", "ArrowLeft")]).toEqual(["a3", "b1", undefined]);
  });
  test("only an arrow is one", () => expect([isArrow("ArrowUp"), isArrow("Enter")]).toEqual([true, false]));
});

describe("the chips that fit", () => {
  const shown = (room: number, pressed = -1) => [...fitting([50, 40, 60, 30], 10, room, 45, pressed)].join(" ");
  test("all of them where there is room", () => expect(shown(210)).toBe("0 1 2 3"));
  test("else the first ones, with the button for the rest", () => {
    expect(shown(209)).toBe("0 1");
    expect(shown(160)).toBe("0 1");
    expect(shown(100)).toBe("0");
  });
  test("the pressed one always", () => expect(shown(160, 3)).toBe("0 3"));
});
