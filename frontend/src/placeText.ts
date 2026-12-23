/** What the island says of the place on the screen. No DOM, no React. */

import type { Session } from "./core";
import { sessionState, tabTitle, type Group } from "./model";
import type { View } from "./ui";

export interface PlaceText {
  name: string;
  what: string;
  /** The state of the session; none for a place without one. */
  state?: string;
  /** Another Project can take the place of this one. */
  switches: boolean;
}

const names: Record<Exclude<View, "sessions"> | "past" | "map", string> = { board: "Board", overview: "Overview", settings: "Settings", setup: "Setup", past: "Past sessions", map: "Every Agent" };

/**
 * The words for a room, by its Agent or its Project and the session that has
 * the agents' room, or for a place of its own. code is the branch in the code
 * room, which can be there for a checkout alone. only is the one Project that
 * the Board shows; "" for every one, and working how many agents work.
 */
export function placeText(place: Group | keyof typeof names, at: { agent?: string; session?: Session | null; code?: string; only?: string; working?: number } = {}): PlaceText {
  if (typeof place === "string") {
    const what = place === "board" ? at.only || "every Project" : place === "overview" ? "every Project" : place === "map" ? `${at.working || "none"} at work` : "";
    return { name: names[place], what, switches: false };
  }
  const { agent, session, code } = at;
  return { name: agent ?? place.name, what: session ? tabTitle(session) : (code ?? "no session"), state: session ? sessionState(session) : undefined, switches: true };
}
