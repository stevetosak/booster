/**
 * The window's actions, by name, for Search Everywhere: each one is a command
 * of the key map, so an action and its keys do the same. No DOM, no React.
 */

import { keyOf } from "./keys";
import type { Command } from "./keys";

/** Where the window is: it decides which actions work now. */
export interface ActionPlace {
  /** A Project or Folders is on the screen, not the Overview, Notes or Settings. */
  group: boolean;
  /** A Project is on the screen, in either room. */
  project: boolean;
  /** The code room is on the screen. */
  code: boolean;
  /** A session is on the screen. */
  session: boolean;
  /** A prompt waits in it that can be delivered now. */
  prompt: boolean;
  /** Its transcript covers its terminal. */
  transcript: boolean;
  /** The agents' room is on the screen, of an Agent whose main session is live. */
  agent: boolean;
  /** The code room shows a file. */
  file: boolean;
  /** Written order is on in an open view, and has the files of a session. */
  ordered: boolean;
  /** How many open notes are chosen in the Notes place; none elsewhere. */
  notes: number;
  /** The Notes place has a done note to bring back: the one on the right, or the last one marked. */
  doneNote: boolean;
  /** The Shells view keeps a shell that the Operator picked. */
  shellKept: boolean;
}

export interface WindowAction {
  name: string;
  keys: string;
  command: Command;
}

interface Entry extends WindowAction {
  when?(p: ActionPlace): boolean;
}

const entries: Entry[] = [
  { name: "Switch Project", keys: keyOf("switch"), command: { do: "switch" } },
  { name: "Add a Project", keys: "", command: { do: "addProject" } },
  { name: "The Overview of every Project", keys: keyOf("overview"), command: { do: "overview" } },
  { name: "Recent sessions and files", keys: keyOf("recent"), command: { do: "recent" } },
  { name: "Write a note", keys: keyOf("note"), command: { do: "note" } },
  { name: "Open the Notes", keys: keyOf("notes"), command: { do: "notes" } },
  { name: "Send the note to a session", keys: "", command: { do: "sendNotes" }, when: (p) => p.notes === 1 },
  { name: "Send the picked notes to a session", keys: "", command: { do: "sendNotes" }, when: (p) => p.notes > 1 },
  { name: "New session with the note", keys: "", command: { do: "startNotes" }, when: (p) => p.notes === 1 },
  { name: "New session with the picked notes", keys: "", command: { do: "startNotes" }, when: (p) => p.notes > 1 },
  { name: "Edit the note", keys: "", command: { do: "editNote" }, when: (p) => p.notes === 1 },
  { name: "Mark the note done", keys: "", command: { do: "noteDone" }, when: (p) => p.notes === 1 },
  { name: "Put the done note back", keys: "", command: { do: "noteBack" }, when: (p) => p.doneNote },
  { name: "Go to the next waiting agent", keys: keyOf("nextWaiting"), command: { do: "nextWaiting" } },
  { name: "New session", keys: keyOf("new"), command: { do: "new" }, when: (p) => p.group },
  { name: "Switch the room", keys: keyOf("room"), command: { do: "room" }, when: (p) => p.project },
  { name: "Agents view", keys: keyOf("agents"), command: { do: "view", view: "agents" } },
  { name: "Projects view", keys: "", command: { do: "view", view: "projects" } },
  { name: "Files view", keys: keyOf("files"), command: { do: "view", view: "files" }, when: (p) => p.project },
  { name: "Changes view", keys: keyOf("changes"), command: { do: "view", view: "changes" }, when: (p) => p.project },
  { name: "Written order", keys: "", command: { do: "writtenOrder" }, when: (p) => p.project },
  { name: "Number another session's writes", keys: "", command: { do: "orderSession" }, when: (p) => p.project && p.ordered },
  { name: "Activity view", keys: keyOf("activity"), command: { do: "view", view: "activity" } },
  { name: "Notes view", keys: keyOf("notesView"), command: { do: "view", view: "notes" } },
  { name: "Ask about code", keys: keyOf("ask"), command: { do: "view", view: "ask" }, when: (p) => p.project },
  { name: "Shells view", keys: keyOf("shells"), command: { do: "view", view: "shells" } },
  { name: "Open a shell here", keys: "", command: { do: "shell" } },
  { name: "Let Shells follow the session", keys: "", command: { do: "followSession" }, when: (p) => p.shellKept },
  { name: "Show another checkout", keys: "", command: { do: "checkout" }, when: (p) => p.code },
  { name: "Settings", keys: keyOf("settings"), command: { do: "settings" } },
  { name: "Open the settings file", keys: "", command: { do: "settingsFile" } },
  { name: "Reset the layout", keys: "", command: { do: "resetLayout" } },
  { name: "Find in files", keys: keyOf("search"), command: { do: "search" }, when: (p) => p.code },
  { name: "Search the scrollback", keys: keyOf("search"), command: { do: "search" }, when: (p) => p.session && !p.transcript },
  { name: "Save the files", keys: keyOf("save"), command: { do: "save" }, when: (p) => p.code },
  { name: "Go to the Agent's main session", keys: keyOf("tab1"), command: { do: "tab", index: 0 }, when: (p) => p.agent },
  { name: "Go to the next session", keys: keyOf("nextTab"), command: { do: "step", step: 1 }, when: (p) => p.session },
  { name: "Go to the session before", keys: keyOf("previousTab"), command: { do: "step", step: -1 }, when: (p) => p.session },
  { name: "Rename the session", keys: keyOf("rename"), command: { do: "rename" }, when: (p) => p.session },
  { name: "Deliver the waiting prompt now", keys: keyOf("deliver"), command: { do: "deliver" }, when: (p) => p.prompt },
  { name: "End the session", keys: keyOf("close"), command: { do: "close" }, when: (p) => p.session },
  { name: "Close the file", keys: keyOf("close"), command: { do: "close" }, when: (p) => p.code && p.file },
];

/** The actions that work where the window is, in a fixed order. */
export function actionsAt(p: ActionPlace): WindowAction[] {
  return entries.filter((e) => e.when?.(p) ?? true).map(({ name, keys, command }) => ({ name, keys, command }));
}
