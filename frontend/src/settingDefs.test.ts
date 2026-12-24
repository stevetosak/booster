import { expect, test } from "vitest";
import schema from "../../internal/settings/schema.json";
import { groupOnScreen, groupsOf, isSet, matches, parseNumber, parseText, readSchema, stepNumber, valueOf, valueText } from "./settingDefs";

const defs = readSchema(schema);
const def = (key: string) => defs.find((d) => d.key === key)!;

test("the shipped schema gives the sixteen settings in its order, with their controls", () => {
  expect(defs.map((d) => [d.key, d.control])).toEqual([
    ["theme", "theme"],
    ["window.transparency", "slider"],
    ["layout", "layout"],
    ["sessions.kind", "choice"],
    ["sessions.names", "switch"],
    ["sessions.briefs", "switch"],
    ["ask.model", "choice"],
    ["ask.effort", "choice"],
    ["inbox.sort", "switch"],
    ["inbox.sortModel", "choice"],
    ["inbox.sortEffort", "choice"],
    ["files.writtenOrder", "switch"],
    ["editor.autosave", "switch"],
    ["languageServers.idleMinutes", "number"],
    ["terminal.fontSize", "number"],
    ["terminal.scrollback", "number"],
  ]);
  expect(groupsOf(defs)).toEqual(["Appearance", "Layout", "Agents", "Ask about code", "Inbox", "Files", "Editor", "Terminal"]);
  expect(def("sessions.kind").choices).toEqual([
    { value: "claude", label: "Claude Code" },
    { value: "pi", label: "pi" },
  ]);
  expect(def("ask.effort").choices.map((c) => c.label)).toEqual(["low", "medium", "high", "xhigh", "max"]);
  expect(def("terminal.fontSize")).toMatchObject({ integer: true, min: 8, max: 32, unit: "px", default: 14 });
});

test("a property without a title or a group is not a setting", () => {
  expect(readSchema({ properties: { $schema: { type: "string" }, a: { title: "A" }, b: { "x-group": "G" } } })).toEqual([]);
  expect(readSchema(null)).toEqual([]);
});

test("a value is the settings' own, or the default", () => {
  expect(valueOf(def("editor.autosave"), {})).toBe(true);
  expect(valueOf(def("editor.autosave"), { "editor.autosave": false })).toBe(false);
  expect(valueOf(def("layout"), {})).toBeUndefined();
});

test("an old value that the file may still have counts as the choice it means now", () => {
  const old = { "sessions.kind": "shell" };
  expect(valueOf(def("sessions.kind"), old)).toBe("claude");
  expect(isSet(def("sessions.kind"), old)).toBe(true);
});

test("a search matches every word in the name, the group, the key or what it does", () => {
  expect(matches(def("terminal.fontSize"), "font term")).toBe(true);
  expect(matches(def("terminal.fontSize"), "pixels")).toBe(true);
  expect(matches(def("terminal.fontSize"), "font editor")).toBe(false);
  expect(matches(def("ask.model"), "")).toBe(true);
});

test("a number must be whole and within its bounds", () => {
  const size = def("terminal.fontSize");
  expect(parseNumber(size, " 16 ")).toEqual({ value: 16 });
  expect(parseNumber(size, "16.5")).toEqual({ fault: "a whole number" });
  expect(parseNumber(size, "abc")).toEqual({ fault: "a whole number" });
  expect(parseNumber(size, "")).toEqual({ fault: "a whole number" });
  expect(parseNumber(size, "4")).toEqual({ fault: "at least 8" });
  expect(parseNumber(size, "40")).toEqual({ fault: "at most 32" });
});

test("a value shows as Settings names it", () => {
  expect(valueText(def("editor.autosave"), true)).toBe("On");
  expect(valueText(def("editor.autosave"), false)).toBe("Off");
  expect(valueText(def("sessions.kind"), "claude")).toBe("Claude Code");
  expect(valueText(def("terminal.scrollback"), 10000)).toBe("10,000 lines");
  expect(valueText(def("window.transparency"), 50)).toBe("50 %");
  expect(valueText(def("theme"), "mine")).toBe("mine");
  expect(valueText(def("layout"), {})).toBe("");
});

test("a setting is set only when the settings name it", () => {
  expect(isSet(def("editor.autosave"), {})).toBe(false);
  expect(isSet(def("editor.autosave"), { "editor.autosave": true })).toBe(true);
});

test("a text is not empty, and a number steps within its bounds", () => {
  expect(parseText("  a ")).toEqual({ value: "a" });
  expect(parseText("  ")).toEqual({ fault: "not empty" });
  const size = def("terminal.fontSize");
  expect(stepNumber(size, 14, 1)).toBe(15);
  expect(stepNumber(size, 32, 1)).toBe(32);
  expect(stepNumber(size, 8, -1)).toBe(8);
});

test("the group on the screen stays while its heading shows", () => {
  const tops = [{ group: "a", top: 0 }, { group: "b", top: 500 }, { group: "c", top: 600 }];
  expect(groupOnScreen("a", tops, 0, 400)).toBe("a");
  expect(groupOnScreen("b", tops, 0, 800)).toBe("a"); // the start of the list
  expect(groupOnScreen("a", tops, 300, 400)).toBe("b");
  expect(groupOnScreen("c", tops, 300, 400)).toBe("c"); // the last one, which cannot reach the top
  expect(groupOnScreen("c", tops, 100, 300)).toBe("a"); // its settings fill the screen
  expect(groupOnScreen("a", [], 0, 400)).toBe("a");
});
