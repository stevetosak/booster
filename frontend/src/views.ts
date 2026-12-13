/** The views of the window's slots, the slots and the places. No DOM, no React. */

import { keyOf } from "./keys";

/** The slots: the top and the bottom of each side, and the bottom panel under the main area. */
export const slots = ["leftTop", "leftBottom", "rightTop", "rightBottom", "bottom"] as const;
export type Slot = (typeof slots)[number];

/** The places that remember which views are open: the Board, the Overview, a Project's two rooms, and Settings. */
export const places = ["board", "overview", "agents", "code", "settings"] as const;
export type Place = (typeof places)[number];

export type ViewId = "agents" | "projects" | "files" | "changes" | "activity" | "cards" | "ask" | "shells";

export interface ViewInfo {
  id: ViewId;
  title: string;
  /** The key that opens and folds it, as its tip names it; "" for none. */
  keys: string;
  /** The slot it starts in, and goes back to when the layout puts it in none. */
  home: Slot;
  /** It serves only a Project's rooms: on the Board, on the Overview, in Folders and in Settings it leaves the stripe. */
  project: boolean;
}

/** Every view, in the order that their buttons start in. */
export const views: readonly ViewInfo[] = [
  { id: "agents", title: "Agents", keys: keyOf("agents"), home: "leftTop", project: false },
  { id: "projects", title: "Projects", keys: "", home: "leftTop", project: false },
  { id: "files", title: "Files", keys: keyOf("files"), home: "leftTop", project: true },
  { id: "changes", title: "Changes", keys: keyOf("changes"), home: "leftTop", project: true },
  { id: "activity", title: "Activity", keys: keyOf("activity"), home: "rightTop", project: false },
  { id: "cards", title: "Cards", keys: keyOf("cards"), home: "rightTop", project: false },
  { id: "ask", title: "Ask about code", keys: keyOf("ask"), home: "rightTop", project: true },
  { id: "shells", title: "Shells", keys: keyOf("shells"), home: "bottom", project: false },
];

export function viewOf(id: ViewId): ViewInfo {
  return views.find((v) => v.id === id)!;
}

/** A view's title with its key, for a tip: "Files (Ctrl+Shift+2)". */
export function titled(title: string, keys: string): string {
  return keys ? `${title} (${keys})` : title;
}

export function isView(id: unknown): id is ViewId {
  return views.some((v) => v.id === id);
}

export function isSlot(s: unknown): s is Slot {
  return (slots as readonly unknown[]).includes(s);
}

export const slotNames: Record<Slot, string> = {
  leftTop: "Left, top",
  leftBottom: "Left, bottom",
  rightTop: "Right, top",
  rightBottom: "Right, bottom",
  bottom: "The bottom panel",
};

/** The side a slot is on; the bottom panel is on none. */
export function sideOf(slot: Slot): "left" | "right" | null {
  if (slot === "leftTop" || slot === "leftBottom") return "left";
  if (slot === "rightTop" || slot === "rightBottom") return "right";
  return null;
}
