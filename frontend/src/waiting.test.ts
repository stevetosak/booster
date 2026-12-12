import { expect, test } from "vitest";
import { heldOf } from "./waiting";

const held = (reason: string, count = 1) => heldOf({ waiting: { count, reason: reason as "turn", first: "look at the log" } });

test("a prompt that waits says why, and whether it is the Operator's to solve", () => {
  expect(held("draft")).toEqual({ text: "1 prompt waits: your text is not sent", first: "look at the log", yours: true, deliverable: true });
  expect(held("panel", 2)).toMatchObject({ text: "2 prompts wait: a menu is open", yours: true, deliverable: false });
  expect(held("turn", 3)).toMatchObject({ text: "3 prompts wait for the end of the turn", yours: false, deliverable: true });
  expect(held("question")).toMatchObject({ text: "1 prompt waits: the agent asks you", yours: false, deliverable: false });
});

test("none is shown without one, for a moment's quiet, and for a reason of a newer core", () => {
  expect(heldOf({})).toBeNull();
  expect(held("quiet")).toBeNull();
  expect(held("weather")).toBeNull();
});
