/**
 * The window's actions, by name, for Search Everywhere: each one is a command
 * of the key map, so an action and its keys do the same. No DOM, no React.
 */

import { keyOf } from "./keys";
import type { Command } from "./keys";

/** Where the window is: it decides which actions work now. */
export interface ActionPlace {
  /** A Project or Folders is on the screen, not the Board, the Overview or Settings. */
  group: boolean;
  /** A Project is on the screen, in either room. */
  project: boolean;
  /** The code room is on the screen. */
  code: boolean;
  /** A session is on the screen. */
  session: boolean;
  /** A prompt waits in it that can be delivered now. */
  prompt: boolean;
  /** Its agent's last text asks the Operator something. */
  question: boolean;
  /** Its transcript covers its terminal. */
  transcript: boolean;
  /** The agents' room is on the screen, of an Agent whose main session is live. */
  agent: boolean;
  /** The code room shows a file. */
  file: boolean;
  /** Written order is on in an open view, and has the files of a session. */
  ordered: boolean;
  /** How many cards are picked on the Board, while it shows. */
  picked: number;
  /** Inbox has notes that no agent sorted yet, and none sorts them now. */
  unsorted: boolean;
  /** The Shells view keeps a shell that the Operator picked. */
  shellKept: boolean;
  /** A repository of kalfa's Agents is no Project here, put away or not. */
  offers: boolean;
  owner?: "agent" | "none";
  /** An agent's session lives, in whatever Project. */
  agents?: boolean;
  /** Another machine of the Operator's has work that can go on here. */
  elsewhere?: boolean;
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
  { name: "New Agent", keys: "", command: { do: "newAgent" } },
  { name: "Add a Project", keys: "", command: { do: "addProject" } },
  { name: "Import Projects", keys: "", command: { do: "importProjects" } },
  { name: "Clone or add repositories of your Agents that are not here", keys: "", command: { do: "offers" }, when: (p) => p.offers },
  { name: "Make this Project an Agent", keys: "", command: { do: "makeAgent" }, when: (p) => p.owner === "none" },
  { name: "Remove this Project's Agent", keys: "", command: { do: "removeAgent" }, when: (p) => p.owner === "agent" },
  { name: "Set up booster", keys: "", command: { do: "setup" } },
  { name: "The Board of cards", keys: keyOf("board"), command: { do: "board" } },
  { name: "The Overview of every Project", keys: keyOf("overview"), command: { do: "overview" } },
  { name: "Recent sessions and files", keys: keyOf("recent"), command: { do: "recent" } },
  { name: "All past sessions", keys: "", command: { do: "past" } },
  { name: "Show or hide the recent past sessions in the tree", keys: "", command: { do: "recentPast" } },
  { name: "Write a note", keys: keyOf("note"), command: { do: "note" } },
  { name: "Sort the new notes now", keys: "", command: { do: "sortCards" }, when: (p) => p.unsorted },
  { name: "The archive of cards", keys: "", command: { do: "archive" } },
  { name: "Send the picked cards to a session", keys: "", command: { do: "sendCards" }, when: (p) => p.picked > 0 },
  { name: "New session with the picked cards", keys: "", command: { do: "startCards" }, when: (p) => p.picked > 0 },
  { name: "Go to the next waiting agent", keys: keyOf("nextWaiting"), command: { do: "nextWaiting" } },
  { name: "Continue here with the work of another machine", keys: "", command: { do: "elsewhere" }, when: (p) => !!p.elsewhere },
  { name: "New session", keys: keyOf("new"), command: { do: "new" }, when: (p) => p.group },
  { name: "Switch the room", keys: keyOf("room"), command: { do: "room" }, when: (p) => p.project },
  { name: "The map of every Agent", keys: keyOf("map"), command: { do: "map" } },
  { name: "Agents view", keys: keyOf("agents"), command: { do: "view", view: "agents" } },
  { name: "Projects view", keys: "", command: { do: "view", view: "projects" } },
  { name: "Files view", keys: keyOf("files"), command: { do: "view", view: "files" }, when: (p) => p.project },
  { name: "Changes view", keys: keyOf("changes"), command: { do: "view", view: "changes" }, when: (p) => p.project },
  { name: "Written order", keys: "", command: { do: "writtenOrder" }, when: (p) => p.project },
  { name: "Number another session's writes", keys: "", command: { do: "orderSession" }, when: (p) => p.project && p.ordered },
  { name: "Activity view", keys: keyOf("activity"), command: { do: "view", view: "activity" } },
  { name: "Cards view", keys: keyOf("cards"), command: { do: "view", view: "cards" } },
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
  { name: "The agent's question needs no answer", keys: "", command: { do: "noAnswer" }, when: (p) => p.question },
  { name: "Restart all Agent sessions", keys: "", command: { do: "restart" }, when: (p) => !!p.agents },
  { name: "End the session", keys: keyOf("close"), command: { do: "close" }, when: (p) => p.session },
  { name: "Close the file", keys: keyOf("close"), command: { do: "close" }, when: (p) => p.code && p.file },
];

/** The actions that work where the window is, in a fixed order. */
export function actionsAt(p: ActionPlace): WindowAction[] {
  return entries.filter((e) => e.when?.(p) ?? true).map(({ name, keys, command }) => ({ name, keys, command }));
}
