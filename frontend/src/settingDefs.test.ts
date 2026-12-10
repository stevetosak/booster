import { expect, test } from "vitest";
import schema from "../../internal/settings/schema.json";
import { groupsOf, matches, parseNumber, readSchema, valueOf } from "./settingDefs";

const defs = readSchema(schema);
const def = (key: string) => defs.find((d) => d.key === key)!;

test("the shipped schema gives the nine settings in its order, with their controls", () => {
  expect(defs.map((d) => [d.key, d.control])).toEqual([
    ["theme", "theme"],
    ["layout", "layout"],
    ["sessions.kind", "choice"],
    ["ask.model", "choice"],
    ["ask.effort", "choice"],
    ["editor.autosave", "switch"],
    ["languageServers.idleMinutes", "number"],
    ["terminal.fontSize", "number"],
    ["terminal.scrollback", "number"],
  ]);
  expect(groupsOf(defs)).toEqual(["Appearance", "Layout", "Agents", "Ask about code", "Editor", "Terminal"]);
  expect(def("sessions.kind").choices).toEqual([
    { value: "claude", label: "Claude Code" },
    { value: "pi", label: "pi" },
    { value: "shell", label: "shell" },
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
