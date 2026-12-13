import { expect, test } from "vitest";
import { commandOf, DoubleShift, doubleShiftWithin } from "./keys";

/** A key as "ctrl+shift+KeyP". */
function key(text: string) {
  const parts = text.split("+");
  const has = (m: string) => parts.includes(m);
  return { code: parts[parts.length - 1], ctrlKey: has("ctrl"), shiftKey: has("shift"), altKey: has("alt"), metaKey: has("meta") };
}

test.each([
  ["ctrl+shift+KeyP", { do: "switch" }],
  ["ctrl+shift+KeyT", { do: "new" }],
  ["ctrl+shift+KeyW", { do: "close" }],
  ["ctrl+shift+KeyO", { do: "overview" }],
  ["ctrl+shift+KeyB", { do: "overview" }],
  ["ctrl+shift+KeyF", { do: "search" }],
  ["ctrl+shift+KeyJ", { do: "nextWaiting" }],
  ["ctrl+shift+KeyC", { do: "copy" }],
  ["ctrl+shift+KeyV", { do: "paste" }],
  ["ctrl+shift+KeyR", { do: "rename" }],
  ["ctrl+shift+KeyD", { do: "deliver" }],
  ["ctrl+shift+KeyN", { do: "note" }],
  ["ctrl+shift+KeyM", { do: "notes" }],
  ["ctrl+shift+KeyY", { do: "view", view: "ask" }],
  ["ctrl+shift+Digit1", { do: "view", view: "agents" }],
  ["ctrl+shift+Digit2", { do: "view", view: "files" }],
  ["ctrl+shift+Digit3", { do: "view", view: "changes" }],
  ["ctrl+shift+Digit4", { do: "view", view: "activity" }],
  ["ctrl+shift+Digit5", { do: "view", view: "notes" }],
  ["ctrl+shift+Backquote", { do: "view", view: "shells" }],
  ["F7", { do: "change", step: 1 }],
  ["shift+F7", { do: "change", step: -1 }],
  ["F4", { do: "edit" }],
  ["ctrl+shift+Space", { do: "room" }],
  ["ctrl+KeyS", { do: "save" }],
  ["ctrl+shift+KeyE", { do: "recent" }],
  ["ctrl+KeyE", { do: "recent" }],
  ["ctrl+Comma", { do: "settings" }],
  ["ctrl+Tab", { do: "step", step: 1 }],
  ["ctrl+shift+Tab", { do: "step", step: -1 }],
  ["alt+Digit1", { do: "tab", index: 0 }],
  ["alt+Digit9", { do: "tab", index: 8 }],
  ["ctrl+alt+ArrowLeft", { do: "travel", step: -1 }],
  ["ctrl+alt+ArrowRight", { do: "travel", step: 1 }],
])("%s is the window's", (text, want) => expect(commandOf(key(text))).toEqual(want));

test.each([
  "ctrl+KeyP", "ctrl+KeyC", "shift+KeyP", "KeyP", "alt+KeyP", "ctrl+alt+shift+KeyP", "meta+ctrl+shift+KeyP", "ctrl+shift+KeyX",
  "Tab", "shift+Tab", "alt+Tab", "ctrl+alt+Tab", "alt+Digit0", "Digit1", "ctrl+alt+Digit1", "alt+shift+Digit1", "ctrl+shift+Digit6", "ctrl+KeyM", "ctrl+F7", "alt+F7", "shift+F4", "ctrl+F4", "alt+F4", "ctrl+Space", "ctrl+shift+KeyS", "ctrl+alt+KeyS", "ctrl+alt+KeyE", "alt+KeyE", "Comma", "ctrl+shift+Comma", "ctrl+alt+Comma", "alt+shift+ArrowUp", "alt+Numpad1", "meta+alt+Digit1",
  "ctrl+ArrowLeft", "alt+ArrowLeft", "ctrl+alt+shift+ArrowLeft", "ctrl+alt+ArrowUp",
])("%s belongs to the program", (text) => expect(commandOf(key(text))).toBeNull());

/** A key down as the detector reads it. */
const down = (key: string, mods: { repeat?: boolean; ctrlKey?: boolean } = {}) => ({ key, repeat: false, ctrlKey: false, altKey: false, metaKey: false, ...mods });

test("Shift twice in time opens Search Everywhere once", () => {
  const d = new DoubleShift();
  expect(d.down(down("Shift"), 1000)).toBe(false);
  expect(d.down(down("Shift"), 1000 + doubleShiftWithin)).toBe(true);
  expect(d.down(down("Shift"), 1000 + doubleShiftWithin + 10)).toBe(false); // a third press starts again
});

test("Shift twice too slowly, or with a key between, does nothing", () => {
  const d = new DoubleShift();
  d.down(down("Shift"), 0);
  expect(d.down(down("Shift"), doubleShiftWithin + 1)).toBe(false);
  d.down(down("A"), doubleShiftWithin + 2); // a capital typed with the Shift before
  expect(d.down(down("Shift"), doubleShiftWithin + 3)).toBe(false);
  d.down(down("Shift", { ctrlKey: true }), 2000); // Ctrl+Shift is the start of a command
  expect(d.down(down("Shift"), 2010)).toBe(false);
});

test("a held Shift is one press", () => {
  const d = new DoubleShift();
  d.down(down("Shift"), 0);
  expect(d.down(down("Shift", { repeat: true }), 100)).toBe(false);
  expect(d.down(down("Shift"), 200)).toBe(true);
});
