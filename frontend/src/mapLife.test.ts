import { describe, expect, test } from "vitest";
import { letterOf, Rounds } from "./mapLife";

test("a thread shows whose turn it is: a question and an answer go back to the one that asked", () => {
  expect((["open", "taken", "question", "answered"] as const).map((status) => letterOf({ status }))).toEqual(["request", "request", "question", "answer"]);
});

describe("the rounds of the lights", () => {
  const who = { agents: ["a", "b"], threads: ["t"] };
  /** Who goes when, from the first second to the last one, in seconds. */
  const goes = (attended: (s: number) => boolean, seconds: number, rounds = new Rounds(() => 0.5)) => {
    const out: string[] = [];
    for (let ms = 0; ms <= seconds * 1000; ms += 200) for (const id of rounds.next(ms, who, attended(ms / 1000))) out.push(`${id} ${ms / 1000}`);
    return out;
  };
  test("one after the other at first, and then each in its own time", () => {
    expect(goes(() => true, 12)).toEqual(["a 3.4", "b 4.2", "t 9", "a 9.4", "b 10.2"]);
  });
  test("all together and seldom while nobody is at the window", () => {
    expect(goes(() => false, 45)).toEqual(["a 20", "b 20", "t 20", "a 40", "b 40", "t 40"]);
  });
  test("each goes on in its own time when somebody comes back", () => {
    expect(goes((s) => s < 5 || s > 30, 33)).toEqual(["a 3.4", "b 4.2", "a 25", "b 25", "t 25", "a 30.2", "b 30.2", "t 30.2"]);
  });
  test("a letter waits while the boxes make room", () => {
    const rounds = new Rounds(() => 0);
    rounds.next(0, who, true);
    rounds.delay(["t"], 8000);
    expect(rounds.next(9000, { agents: [], threads: ["t"] }, true)).toEqual([]);
    expect(rounds.next(12000, { agents: [], threads: ["t"] }, true)).toEqual(["t"]);
  });
});
