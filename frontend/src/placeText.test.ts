import { expect, test } from "vitest";
import { project, session } from "./fixtures";
import { groupsOf } from "./model";
import { placeText } from "./placeText";

const group = groupsOf({ projects: [project("boats")], sessions: [] })[0];

test("a room goes by its Agent and its session", () => {
  const own = { ...session("a@boats:working"), title: "Fix the tide tables" };
  expect(placeText(group, { agent: "harbour", session: own })).toEqual({ name: "harbour", what: "Fix the tide tables", state: "working", switches: true });
});

test("a Project with no Agent goes by its own name, and says when nothing runs", () => {
  expect(placeText(group)).toEqual({ name: "boats", what: "no session", state: undefined, switches: true });
});

test("the code room of a checkout alone goes by its branch", () => {
  expect(placeText(group, { session: null, code: "feat/tides" })).toEqual({ name: "boats", what: "feat/tides", state: undefined, switches: true });
});

test("a place of its own has no session and no Project to switch from", () => {
  expect(placeText("board")).toEqual({ name: "Board", what: "every Project", switches: false });
  expect(placeText("board", { only: "boats" }).what).toBe("boats");
  expect(placeText("settings")).toEqual({ name: "Settings", what: "", switches: false });
});

test("the map is every Agent, and says how many of them are at work", () => {
  expect(placeText("map", { working: 9 })).toEqual({ name: "Every Agent", what: "9 at work", switches: false });
  expect(placeText("map").what).toBe("none at work");
});
