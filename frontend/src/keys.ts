/**
 * booster's keys: a table for each system, and what each key does. The window
 * takes only these, and every other key belongs to the program. A label comes
 * from the same table (keyOf), so it names the key that works.
 */

import type { BringingDone } from "./bringing";
import { system, type System } from "./system";
import type { ViewId } from "./views";

export type Command =
  | { do: "switch" | "new" | "close" | "overview" | "search" | "nextWaiting" | "map" | "copy" | "paste" | "rename" | "deliver" | "noAnswer" | "note" | "board" | "room" | "save" | "recent" | "everywhere" | "addProject" | "newAgent" | "setup" | "resetLayout" | "settings" | "settingsFile" | "past" | "recentPast" | "makeAgent" | "removeAgent" | "restart" }
  /** Opens a popup that brings repositories in; onDone runs once when it closes, with the Projects that came. */
  | { do: "importProjects" | "offers"; onDone?: BringingDone }
  /** In the Shells view: opens the shell of the checkout on the screen, or sets the view to follow the session again. */
  | { do: "shell" | "followSession" }
  /** In the code room: the list of checkouts. */
  | { do: "checkout" }
  /** With cards picked on the Board: sends them to a running session, or starts one with them. */
  | { do: "sendCards" | "startCards" }
  /** On the Board: starts the sort of the new notes now, or opens the archive. */
  | { do: "sortCards" | "archive" }
  /** In Files and Changes: numbers the files that a session wrote or shows them as before, or opens the list of the sessions that wrote. */
  | { do: "writtenOrder" | "orderSession" }
  /** Opens a view in the place, or folds it. */
  | { do: "view"; view: ViewId }
  /** The Agent's main session, or another of its sessions, by its place from 0; in the code room, a file's tab. */
  | { do: "tab"; index: number }
  /** The session after the one on the screen, or before it; in the code room, the file. */
  | { do: "step"; step: 1 | -1 }
  /** The next change of a review, or the one before. */
  | { do: "change"; step: 1 | -1 }
  /** The review's file in the editor, at the same line. */
  | { do: "edit" }
  /** Back to the place before the last jump in the code, or forward again. */
  | { do: "travel"; step: 1 | -1 };

export type Key = Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
type Digit = (typeof digits)[number];

function perDigit<K extends string, V>(name: (d: Digit) => K, value: (d: Digit) => V): Record<K, V> {
  return Object.fromEntries(digits.map((d) => [name(d), value(d)])) as Record<K, V>;
}

/** What the window's keys do, by the name they have in the tables. */
const commands = {
  switch: { do: "switch" },
  room: { do: "room" },
  new: { do: "new" },
  close: { do: "close" },
  rename: { do: "rename" },
  nextWaiting: { do: "nextWaiting" },
  deliver: { do: "deliver" },
  board: { do: "board" },
  overview: { do: "overview" },
  map: { do: "map" },
  agents: { do: "view", view: "agents" },
  files: { do: "view", view: "files" },
  changes: { do: "view", view: "changes" },
  activity: { do: "view", view: "activity" },
  cards: { do: "view", view: "cards" },
  shells: { do: "view", view: "shells" },
  ask: { do: "view", view: "ask" },
  note: { do: "note" },
  settings: { do: "settings" },
  search: { do: "search" },
  recent: { do: "recent" },
  recentInEditor: { do: "recent" },
  copy: { do: "copy" },
  paste: { do: "paste" },
  save: { do: "save" },
  nextChange: { do: "change", step: 1 },
  previousChange: { do: "change", step: -1 },
  editFile: { do: "edit" },
  back: { do: "travel", step: -1 },
  forward: { do: "travel", step: 1 },
  ...perDigit((d) => `tab${d}`, (d) => ({ do: "tab" as const, index: d - 1 })),
  nextTab: { do: "step", step: 1 },
  previousTab: { do: "step", step: -1 },
} satisfies Record<string, Command>;

/** A key that the window takes wherever the keys are, but for `leaves`. */
export type WindowKey = keyof typeof commands;

/** A key that works in one place only, which takes it there (isKey), or the editor's. */
export type PlaceKey = "submit" | "matchCase" | "words" | "regex" | "addRepository" | "tick" | "moveUp" | "moveDown" | "moveLeft" | "moveRight" | "cardSession" | "undo" | "definition" | "usages" | "documentation";

export type KeyName = WindowKey | PlaceKey;

/** The keys of one name: the first is the one its labels name. */
type Chords = readonly [string, ...string[]];

const linux: Record<KeyName, Chords> = {
  switch: ["Ctrl+Shift+P"],
  room: ["Ctrl+Shift+Space"],
  new: ["Ctrl+Shift+T"],
  close: ["Ctrl+Shift+W"],
  rename: ["Ctrl+Shift+R"],
  nextWaiting: ["Ctrl+Shift+J"],
  deliver: ["Ctrl+Shift+D"],
  board: ["Ctrl+Shift+B"],
  overview: ["Ctrl+Shift+O"],
  map: ["Ctrl+Shift+M"],
  agents: ["Ctrl+Shift+1"],
  files: ["Ctrl+Shift+2"],
  changes: ["Ctrl+Shift+3"],
  activity: ["Ctrl+Shift+4"],
  cards: ["Ctrl+Shift+5"],
  shells: ["Ctrl+Shift+`"],
  ask: ["Ctrl+Shift+Y"],
  note: ["Ctrl+Shift+N"],
  settings: ["Ctrl+,"], // GNOME's key for Preferences; a terminal has no code for it
  search: ["Ctrl+Shift+F"],
  recent: ["Ctrl+Shift+E"],
  recentInEditor: ["Ctrl+E"],
  copy: ["Ctrl+Shift+C"],
  paste: ["Ctrl+Shift+V"],
  save: ["Ctrl+S"],
  nextChange: ["F7"],
  previousChange: ["Shift+F7"],
  editFile: ["F4"],
  back: ["Ctrl+Alt+Left"],
  forward: ["Ctrl+Alt+Right"],
  ...perDigit((d) => `tab${d}`, (d): Chords => [`Alt+${d}`]),
  nextTab: ["Ctrl+Tab"],
  previousTab: ["Ctrl+Shift+Tab"],
  submit: ["Ctrl+Enter"],
  matchCase: ["Alt+C"],
  words: ["Alt+W"],
  regex: ["Alt+X"],
  addRepository: ["Alt+A"],
  tick: ["Alt+T"],
  moveUp: ["Alt+Shift+Up"],
  moveDown: ["Alt+Shift+Down"],
  moveLeft: ["Alt+Shift+Left"],
  moveRight: ["Alt+Shift+Right"],
  cardSession: ["Ctrl+Enter"],
  undo: ["Ctrl+Z"], // the Board's label; the key comes by the shell (shellKeys.ts)
  definition: ["Ctrl+B"],
  usages: ["Alt+F7"],
  documentation: ["Ctrl+Q"],
};

/**
 * On macOS Cmd stands where Linux has Ctrl, and a Ctrl key is the program's: only
 * Ctrl+Tab is the window's, as in macOS' own Terminal. A key differs from
 * that rule where macOS has another use for it. Cmd+Shift+3 to 6 take
 * pictures of the screen and Option with a key types a character ("[" on a
 * German keyboard), so the sessions have Cmd and a digit, the views Cmd+Option
 * and a digit, and the options of a search Cmd+Option and a letter. Each form of
 * Cmd with the backquote goes to the next window, so Shells has the 0. Copy,
 * paste and close are the ones of every Mac app: Cmd+W would otherwise do
 * nothing, and Cmd+Shift+W still works, for hands that know Linux. Cmd+Q quits,
 * so the documentation has JetBrains' Ctrl+J, which only the editor takes.
 */
const macos: Record<KeyName, Chords> = {
  switch: ["Cmd+Shift+P"],
  room: ["Cmd+Shift+Space"],
  new: ["Cmd+Shift+T"],
  close: ["Cmd+W", "Cmd+Shift+W"],
  rename: ["Cmd+Shift+R"],
  nextWaiting: ["Cmd+Shift+J"],
  deliver: ["Cmd+Shift+D"],
  board: ["Cmd+Shift+B"],
  overview: ["Cmd+Shift+O"],
  map: ["Cmd+Shift+M"],
  agents: ["Cmd+Option+1"],
  files: ["Cmd+Option+2"],
  changes: ["Cmd+Option+3"],
  activity: ["Cmd+Option+4"],
  cards: ["Cmd+Option+5"],
  shells: ["Cmd+Option+0"],
  ask: ["Cmd+Shift+Y"],
  note: ["Cmd+Shift+N"],
  settings: ["Cmd+,"],
  search: ["Cmd+Shift+F"],
  recent: ["Cmd+Shift+E"],
  recentInEditor: ["Cmd+E"],
  copy: ["Cmd+C"],
  paste: ["Cmd+V"],
  save: ["Cmd+S"],
  nextChange: ["F7"],
  previousChange: ["Shift+F7"],
  editFile: ["F4"],
  back: ["Cmd+Option+Left"],
  forward: ["Cmd+Option+Right"],
  ...perDigit((d) => `tab${d}`, (d): Chords => [`Cmd+${d}`]),
  nextTab: ["Ctrl+Tab"],
  previousTab: ["Ctrl+Shift+Tab"],
  submit: ["Cmd+Enter"],
  matchCase: ["Cmd+Option+C"],
  words: ["Cmd+Option+W"],
  regex: ["Cmd+Option+X"],
  addRepository: ["Cmd+Option+A"],
  tick: ["Cmd+Option+T"],
  moveUp: ["Option+Shift+Up"],
  moveDown: ["Option+Shift+Down"],
  moveLeft: ["Option+Shift+Left"],
  moveRight: ["Option+Shift+Right"],
  cardSession: ["Cmd+Enter"],
  undo: ["Cmd+Z"],
  definition: ["Cmd+B"],
  usages: ["Option+F7"],
  documentation: ["Ctrl+J"],
};

/** The table of each system. */
export const keyTables: Readonly<Record<System, Record<KeyName, Chords>>> = { linux, macos };

/** The key of a name, for a label: "Ctrl+Shift+P", on macOS "Cmd+Shift+P". */
export function keyOf(name: KeyName, on: System = system): string {
  return keyTables[on][name][0];
}

const codes: Record<string, string> = { "`": "Backquote", ",": "Comma", Up: "ArrowUp", Down: "ArrowDown", Left: "ArrowLeft", Right: "ArrowRight" };

/** A key as the tables write it, as an event has it. The physical key counts, so a letter is its place on the keyboard. */
export function chordOf(text: string): Key {
  const parts = text.split("+");
  const name = parts.pop()!;
  const code = codes[name] ?? (/^[A-Z]$/.test(name) ? `Key${name}` : /^\d$/.test(name) ? `Digit${name}` : name);
  return { code, ctrlKey: parts.includes("Ctrl"), shiftKey: parts.includes("Shift"), altKey: parts.includes("Alt") || parts.includes("Option"), metaKey: parts.includes("Cmd") };
}

const idOf = (k: Key) => [k.ctrlKey, k.shiftKey, k.altKey, k.metaKey, k.code].join();

const windowKeys = (Object.keys(commands) as WindowKey[]).map((name) => ({ name, command: commands[name] as Command }));

function taken(table: Record<KeyName, Chords>): ReadonlyMap<string, WindowKey> {
  return new Map(windowKeys.flatMap(({ name }) => table[name].map((chord) => [idOf(chordOf(chord)), name] as const)));
}

const takenOn: Record<System, ReadonlyMap<string, WindowKey>> = { linux: taken(linux), macos: taken(macos) };

/**
 * The name of a key the window takes, or null. The physical key counts, not its
 * character, so that the keys are the same with a Cyrillic layout.
 */
export function windowKey(k: Key, on: System = system): WindowKey | null {
  return takenOn[on].get(idOf(k)) ?? null;
}

/** What a key of the window does. */
export function commandFor(name: WindowKey): Command {
  return commands[name];
}

/** The command of a key, or null. */
export function commandOf(k: Key, on: System = system): Command | null {
  const name = windowKey(k, on);
  return name && commands[name];
}

/** Whether the event is the key of a name, for the place that takes it. Enter and the arrows count on the number pad too. */
export function isKey(ev: Key & Pick<KeyboardEvent, "key">, name: PlaceKey, on: System = system): boolean {
  return keyTables[on][name].some((text) => {
    const chord = chordOf(text);
    const code = /^(Enter|Arrow)/.test(chord.code) ? ev.key : ev.code;
    return idOf({ ...chord, code }) === idOf(chord) && idOf({ ...chord, ctrlKey: ev.ctrlKey, shiftKey: ev.shiftKey, altKey: ev.altKey, metaKey: ev.metaKey }) === idOf(chord);
  });
}

/** The modifier that opens a link and picks a row with a click: Ctrl, on macOS Cmd, where Ctrl and a click is a right click. */
export function clickModifier(on: System = system): "Ctrl" | "Cmd" {
  return on === "macos" ? "Cmd" : "Ctrl";
}

export function hasClickModifier(ev: Pick<MouseEvent, "ctrlKey" | "metaKey">, on: System = system): boolean {
  return on === "macos" ? ev.metaKey : ev.ctrlKey;
}

/** Where the keys are, for the keys that something else there needs more. */
export interface KeyPlace {
  /** The kind of the dialog that is open. */
  dialog: string | null;
  /** The keys are the editor's, not a terminal's. */
  editor: boolean;
  /** That editor is the code room's, with the files of a checkout. */
  file: boolean;
  /** It shows a review. */
  review: boolean;
  /** A text field has the keys, or text of the page is selected: the web view copies and pastes there by itself. */
  text: boolean;
}

/** Whether the window leaves one of its keys to what has the keys. */
export function leaves(name: WindowKey, at: KeyPlace, on: System = system): boolean {
  switch (commands[name].do) {
    case "copy":
    case "paste":
      // On Linux the web view's own keys for a text are others, so only a dialog and the editor keep these.
      return at.editor || at.dialog !== null || (on === "macos" && at.text);
    case "rename":
      return at.editor;
    case "save":
      return !at.editor; // in a terminal it is the program's
    case "recent":
      // In Recent the key that opened it moves down. Ctrl+E is the program's in a terminal, and no program gets Cmd+E.
      return at.dialog === "recent" || (name === "recentInEditor" && on === "linux" && !at.file);
    case "change":
    case "edit":
      return at.dialog !== null || !at.file || !at.review;
    case "travel":
      return at.dialog !== null || !at.file;
    default:
      return false;
  }
}

/** How soon a second Shift must follow the first, in ms. */
export const doubleShiftWithin = 400;

/**
 * Finds Shift pressed twice with no other key between, which opens Search
 * Everywhere. It reads every key down and gives true on the second Shift.
 */
export class DoubleShift {
  private last = -Infinity;

  down(k: Pick<KeyboardEvent, "key" | "repeat" | "ctrlKey" | "altKey" | "metaKey">, now: number): boolean {
    if (k.key !== "Shift" || k.ctrlKey || k.altKey || k.metaKey) {
      this.last = -Infinity;
      return false;
    }
    if (k.repeat) return false; // held down: still the same press
    const twice = now - this.last <= doubleShiftWithin;
    this.last = twice ? -Infinity : now;
    return twice;
  }
}
