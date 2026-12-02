import { expect, test } from "vitest";
import { commandOf } from "./keys";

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
  ["ctrl+shift+KeyB", { do: "board" }],
  ["ctrl+shift+KeyF", { do: "search" }],
  ["ctrl+shift+KeyJ", { do: "nextWaiting" }],
  ["ctrl+shift+KeyC", { do: "copy" }],
  ["ctrl+shift+KeyV", { do: "paste" }],
  ["ctrl+shift+KeyR", { do: "rename" }],
  ["ctrl+shift+KeyN", { do: "note" }],
  ["ctrl+shift+Digit1", { do: "rail" }],
  ["ctrl+shift+Digit2", { do: "files" }],
  ["ctrl+shift+Digit3", { do: "changes" }],
  ["F7", { do: "change", step: 1 }],
  ["shift+F7", { do: "change", step: -1 }],
  ["ctrl+shift+Space", { do: "room" }],
  ["ctrl+KeyS", { do: "save" }],
  ["ctrl+Tab", { do: "step", step: 1 }],
  ["ctrl+shift+Tab", { do: "step", step: -1 }],
  ["alt+Digit1", { do: "tab", index: 0 }],
  ["alt+Digit9", { do: "tab", index: 8 }],
])("%s is the window's", (text, want) => expect(commandOf(key(text))).toEqual(want));

test.each([
  "ctrl+KeyP", "ctrl+KeyC", "shift+KeyP", "KeyP", "alt+KeyP", "ctrl+alt+shift+KeyP", "meta+ctrl+shift+KeyP", "ctrl+shift+KeyX",
  "Tab", "shift+Tab", "alt+Tab", "ctrl+alt+Tab", "alt+Digit0", "Digit1", "ctrl+alt+Digit1", "alt+shift+Digit1", "ctrl+shift+Digit4", "ctrl+F7", "alt+F7", "ctrl+Space", "ctrl+shift+KeyS", "ctrl+alt+KeyS", "alt+shift+ArrowUp", "alt+Numpad1", "meta+alt+Digit1",
])("%s belongs to the program", (text) => expect(commandOf(key(text))).toBeNull());
