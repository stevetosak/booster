import { describe, expect, it, test } from "vitest";
import menu from "../../internal/window/system_darwin.go?raw";
import readme from "../../README.md?raw";
import { chordOf, clickModifier, commandFor, commandOf, hasClickModifier, isKey, keyOf, keyTables, leaves, windowKey, type KeyName, type KeyPlace, type WindowKey } from "./keys";
import type { System } from "./system";

// keys.test.ts holds the keys of Linux one by one; here are those of macOS, and
// what holds for both tables.

const names = Object.keys(keyTables.linux) as KeyName[];
const all = (on: System) => names.flatMap((name) => keyTables[on][name].map((chord) => ({ name, chord, key: chordOf(chord) })));

test.each([
  ["Cmd+Shift+P", { do: "switch" }],
  ["Cmd+Shift+T", { do: "new" }],
  ["Cmd+W", { do: "close" }],
  ["Cmd+Shift+W", { do: "close" }],
  ["Cmd+Shift+O", { do: "overview" }],
  ["Cmd+Shift+B", { do: "board" }],
  ["Cmd+Shift+F", { do: "search" }],
  ["Cmd+Shift+J", { do: "nextWaiting" }],
  ["Cmd+C", { do: "copy" }],
  ["Cmd+V", { do: "paste" }],
  ["Cmd+Shift+R", { do: "rename" }],
  ["Cmd+Shift+D", { do: "deliver" }],
  ["Cmd+Shift+N", { do: "note" }],
  ["Cmd+Shift+Y", { do: "view", view: "ask" }],
  ["Cmd+Shift+M", { do: "map" }],
  ["Cmd+Option+1", { do: "view", view: "agents" }],
  ["Cmd+Option+4", { do: "view", view: "activity" }],
  ["Cmd+Option+5", { do: "view", view: "cards" }],
  ["Cmd+Option+0", { do: "view", view: "shells" }],
  ["F7", { do: "change", step: 1 }],
  ["Shift+F7", { do: "change", step: -1 }],
  ["F4", { do: "edit" }],
  ["Cmd+Shift+Space", { do: "room" }],
  ["Cmd+S", { do: "save" }],
  ["Cmd+E", { do: "recent" }],
  ["Cmd+Shift+E", { do: "recent" }],
  ["Cmd+,", { do: "settings" }],
  ["Ctrl+Tab", { do: "step", step: 1 }],
  ["Ctrl+Shift+Tab", { do: "step", step: -1 }],
  ["Cmd+1", { do: "tab", index: 0 }],
  ["Cmd+9", { do: "tab", index: 8 }],
  ["Cmd+Option+Left", { do: "travel", step: -1 }],
  ["Cmd+Option+Right", { do: "travel", step: 1 }],
])("on macOS %s is the window's", (chord, want) => expect(commandOf(chordOf(chord), "macos")).toEqual(want));

test.each([
  // Claude Code's, pi's and the shell's keys.
  "Ctrl+C", "Ctrl+D", "Ctrl+R", "Ctrl+S", "Ctrl+E", "Ctrl+O", "Ctrl+J", "Ctrl+,", "Ctrl+Shift+P", "Ctrl+Shift+C", "Option+1", "Option+P",
  // What macOS and the menu bar take.
  "Cmd+Q", "Cmd+H", "Cmd+Option+H", "Cmd+M", "Cmd+Z", "Cmd+A", "Cmd+X", "Ctrl+Cmd+F",
])("on macOS the window leaves %s", (chord) => expect(commandOf(chordOf(chord), "macos")).toBeNull());

/** What macOS 26 takes for itself before an app sees it, or gives a meaning in every app. */
const ofMacOS = [
  "Cmd+Shift+3", "Cmd+Shift+4", "Cmd+Shift+5", "Cmd+Shift+6", "Cmd+Tab", "Cmd+Shift+Tab", "Cmd+Space", "Cmd+Option+Space", "Ctrl+Cmd+Space",
  "Cmd+`", "Cmd+Shift+`", "Cmd+Option+`", "Cmd+Option+D", "Ctrl+Cmd+D", "Cmd+Option+Escape", "Ctrl+Up", "Ctrl+Down", "Ctrl+Left", "Ctrl+Right",
  "Cmd+Q", "Cmd+Shift+Q", "Ctrl+Cmd+Q", "Cmd+H", "Cmd+Option+H", "Cmd+M", "Cmd+Option+M", "Ctrl+Cmd+F", "Cmd+Shift+/",
];

const id = (chord: string) => JSON.stringify(chordOf(chord));

describe("each table", () => {
  it("gives each key one meaning, but for a form and the Board, which never have the keys together", () => {
    for (const on of ["linux", "macos"] as const) {
      const ids = all(on).map(({ chord }) => id(chord));
      expect(all(on).filter(({ chord }) => ids.filter((k) => k === id(chord)).length > 1).map(({ name }) => name)).toEqual(["submit", "cardSession"]);
    }
  });

  it("labels a command with a key that runs it", () => {
    for (const on of ["linux", "macos"] as const) {
      for (const name of names) {
        const key = windowKey(chordOf(keyOf(name, on)), on);
        // A key of one place is not the window's; every other label runs its command.
        if (isWindowKey(name)) expect([name, key && commandFor(key)]).toEqual([name, commandFor(name)]);
        else expect([name, key]).toEqual([name, null]);
      }
    }
  });

  it("names the modifiers as its system does", () => {
    expect(all("linux").filter(({ chord }) => /Cmd|Option/.test(chord))).toEqual([]);
    expect(all("macos").filter(({ chord }) => /Alt/.test(chord))).toEqual([]);
  });
});

function isWindowKey(name: KeyName): name is WindowKey {
  return (commandFor as (n: string) => unknown)(name) !== undefined;
}

describe("the table of macOS", () => {
  it("takes no key that macOS has a use for", () => {
    const taken = new Set(ofMacOS.map(id));
    expect(all("macos").filter(({ chord }) => taken.has(id(chord)))).toEqual([]);
  });

  it("leaves Ctrl to the program, but for the two of the tabs; the documentation's is the editor's alone", () => {
    expect(all("macos").filter(({ key }) => key.ctrlKey).map(({ name }) => name)).toEqual(["nextTab", "previousTab", "documentation"]);
  });

  it("takes no key that types a character", () => {
    expect(all("macos").filter(({ key }) => !key.metaKey && !key.ctrlKey && !/^(F\d+|Arrow.*)$/.test(key.code))).toEqual([]);
  });

  it("gives the menu bar the key of the Settings", () => {
    expect(menu).toContain(`booster.Add("Settings…").SetAccelerator("${keyOf("settings", "macos")}")`);
    // Every other key of the menu bar is macOS' own, so the window must leave it.
    const others = [...menu.matchAll(/"((?:Ctrl\+)?Cmd\+[^"]+)"/g)].map((m) => m[1]).filter((k) => k !== keyOf("settings", "macos"));
    expect(others.length).toBeGreaterThan(5);
    for (const k of others) expect([k, windowKey(chordOf(k), "macos")]).toEqual([k, ["Cmd+C", "Cmd+V"].includes(k) ? windowKey(chordOf(k), "macos") : null]);
  });
});

describe("leaves", () => {
  const terminal: KeyPlace = { dialog: null, editor: false, file: false, review: false, text: false };
  const editor: KeyPlace = { ...terminal, editor: true, file: true };
  const left = (name: WindowKey, at: KeyPlace, on: System) => leaves(name, at, on);

  it("leaves copy and paste to a dialog and to the editor, and on macOS to every field and selected text", () => {
    for (const name of ["copy", "paste"] as const) {
      expect((["linux", "macos"] as const).map((on) => [left(name, terminal, on), left(name, editor, on), left(name, { ...terminal, dialog: "note" }, on), left(name, { ...terminal, text: true }, on)])).toEqual([
        [false, true, true, false],
        [false, true, true, true],
      ]);
    }
  });

  it("leaves the save to the program outside an editor, and the rename to the editor", () => {
    expect([left("save", terminal, "linux"), left("save", editor, "linux"), left("rename", editor, "linux"), left("rename", terminal, "linux")]).toEqual([true, false, true, false]);
  });

  it("leaves Ctrl+E to the program in a terminal, and keeps Cmd+E, which no program gets", () => {
    const config: KeyPlace = { ...editor, file: false };
    expect([left("recentInEditor", terminal, "linux"), left("recentInEditor", config, "linux"), left("recentInEditor", editor, "linux"), left("recentInEditor", terminal, "macos")]).toEqual([true, true, false, false]);
    expect([left("recent", terminal, "linux"), left("recent", { ...terminal, dialog: "recent" }, "linux"), left("recent", { ...terminal, dialog: "note" }, "linux")]).toEqual([false, true, false]);
  });

  it("keeps the keys of a review and of the way back only there", () => {
    for (const name of ["nextChange", "previousChange", "editFile"] as const) {
      expect([left(name, editor, "linux"), left(name, { ...editor, review: true }, "linux"), left(name, { ...editor, review: true, dialog: "new" }, "linux")]).toEqual([true, false, true]);
    }
    expect([left("back", editor, "linux"), left("forward", terminal, "linux"), left("back", { ...editor, dialog: "new" }, "linux")]).toEqual([false, true, true]);
  });

  it("leaves nothing else", () => {
    for (const name of ["switch", "new", "close", "files", "tab1", "nextTab", "settings"] as const) expect([left(name, editor, "linux"), left(name, { ...terminal, dialog: "new" }, "macos")]).toEqual([false, false]);
  });
});

describe("the keys of one place", () => {
  const press = (chord: string, key: string) => ({ ...chordOf(chord), key });

  it("are the table's, for each system", () => {
    expect([isKey(press("Ctrl+Enter", "Enter"), "submit", "linux"), isKey(press("Cmd+Enter", "Enter"), "submit", "linux"), isKey(press("Cmd+Enter", "Enter"), "submit", "macos")]).toEqual([true, false, true]);
    expect([isKey(press("Alt+C", "c"), "matchCase", "linux"), isKey(press("Cmd+Option+C", "ç"), "matchCase", "macos"), isKey(press("Option+C", "ç"), "matchCase", "macos")]).toEqual([true, true, false]);
    expect([isKey(press("Alt+Shift+Up", "ArrowUp"), "moveUp", "linux"), isKey(press("Alt+Up", "ArrowUp"), "moveUp", "linux")]).toEqual([true, false]);
  });

  it("count on the number pad too", () => {
    expect(isKey({ ...press("Ctrl+Enter", "Enter"), code: "NumpadEnter" }, "submit", "linux")).toBe(true);
  });

  it("have a click with Ctrl, on macOS with Cmd, where Ctrl and a click is a right click", () => {
    const [ctrl, cmd] = [{ ctrlKey: true, metaKey: false }, { ctrlKey: false, metaKey: true }];
    expect([hasClickModifier(ctrl, "linux"), hasClickModifier(cmd, "linux"), hasClickModifier(ctrl, "macos"), hasClickModifier(cmd, "macos")]).toEqual([true, false, false, true]);
    expect([clickModifier("linux"), clickModifier("macos")]).toEqual(["Ctrl", "Cmd"]);
  });
});

describe("the README", () => {
  /** "Alt+2 to 9, Ctrl+Tab" as each of its keys. */
  const keysIn = (cell: string) =>
    cell.split(", ").flatMap((part) => {
      const range = /^(.*\+)(\d) to (\d)$/.exec(part);
      return range ? digitsFrom(Number(range[2]), Number(range[3])).map((d) => range[1] + d) : [part];
    });
  const digitsFrom = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const tables = readme.split("\n\n").filter((block) => block.startsWith("| Linux | macOS |"));
  const pairs = tables.flatMap((table) =>
    table.split("\n").slice(2).filter((row) => row !== "").flatMap((row) => {
      const [, linux, macos] = row.split("|").map((cell) => cell.trim());
      const [l, m] = [keysIn(linux), keysIn(macos)];
      return l.map((key, i) => [key, m[i] ?? "none"] as const);
    }),
  );

  it("names each key of the tables beside its key on the other system, and no other key with a modifier", () => {
    const want = new Set(names.map((name) => [keyOf(name, "linux"), keyOf(name, "macos")].join(" | ")));
    const has = new Set(pairs.map((pair) => pair.join(" | ")));
    expect([...want].filter((pair) => !has.has(pair))).toEqual([]);
    expect([...has].filter((pair) => /\+|F[47]/.test(pair) && !want.has(pair))).toEqual([]);
  });
});

// A label that a component writes itself names the key of one system alone.
test("no source but the tables names a key with a modifier", () => {
  const sources = import.meta.glob<string>(["./**/*.ts", "./**/*.tsx", "!./**/*.test.*", "!./keys.ts"], { query: "?raw", import: "default", eager: true });
  const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
  const named = Object.entries(sources).flatMap(([file, text]) => (code(text).match(/.*\b(Ctrl|Alt|Cmd|Option)(\+| and a click).*/g) ?? []).map((line) => `${file}: ${line.trim()}`));
  expect(Object.keys(sources).length).toBeGreaterThan(50);
  expect(named).toEqual([]);
});
