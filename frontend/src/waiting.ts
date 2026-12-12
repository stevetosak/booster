/** The prompts that wait in a session for its agent's next turn, in words. No DOM, no React. */

import type { Session } from "./core";

export interface Held {
  /** How many wait, and why: "1 prompt waits: your text is not sent". */
  text: string;
  /** How the first one starts, for a tip. */
  first: string;
  /** Only the Operator can let it go on: their unsent text, or a menu they opened. */
  yours: boolean;
  /** Deliver now can type it; into a question or a menu the core types none. */
  deliverable: boolean;
}

const whys: Record<string, string> = {
  turn: " for the end of the turn",
  question: ": the agent asks you",
  draft: ": your text is not sent",
  panel: ": a menu is open",
};

/** What holds a session's prompts; null when none waits, or only for the moment that the agent takes to be quiet. */
export function heldOf(s: Pick<Session, "waiting">): Held | null {
  const w = s.waiting;
  const why = w && whys[w.reason];
  if (!why) return null;
  return {
    text: (w.count === 1 ? "1 prompt waits" : `${w.count} prompts wait`) + why,
    first: w.first,
    yours: w.reason === "draft" || w.reason === "panel",
    deliverable: w.reason === "draft" || w.reason === "turn",
  };
}
