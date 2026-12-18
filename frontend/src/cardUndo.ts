/** The steps that bring cards back to where they stood. No DOM, no React. */

import { readyText } from "./cards";
import type { Card, CardPlace, CardWords } from "./core";
import { isTopic } from "./joined";

export type BackStep =
  | { card: string; place: CardPlace }
  | { card: string; putBack: true }
  /** The card of a whole topic is gone once the topic is in Inbox, so it is made anew, as topic was and in front of before. */
  | { card: string; topic: Card; before: string };

/**
 * What takes cards from where they are now to where they were: was has each as
 * it was, with the order of Ready then. A card that was closed is put back
 * first, with the mark that an agent gave it.
 */
export function stepsBack(was: readonly Card[], now: readonly Card[], ready: readonly string[]): BackStep[] {
  const steps: BackStep[] = [];
  // From the last one of Ready to the first, so that each finds the one that it stood before.
  for (const before of [...was].sort((a, b) => ready.indexOf(b.id) - ready.indexOf(a.id))) {
    const after = now.find((c) => c.id === before.id);
    if (!after) continue;
    if (after.closed && !before.closed) steps.push({ card: before.id, putBack: true });
    const column = after.closed ? "inbox" : after.column;
    const next = ready[ready.indexOf(before.id) + 1] ?? "";
    if (before.column === "ready" && column !== "ready" && isTopic(before)) {
      steps.push({ card: before.id, topic: before, before: next });
      continue;
    }
    const place: CardPlace = {};
    if (before.column === "ready") Object.assign(place, { ...(column === "ready" ? {} : { column: "ready" }), before: next });
    else if (before.column === "inbox" && column !== "inbox") place.column = "inbox";
    if ((before.topic ?? "") !== (after.topic ?? "")) place.topic = before.topic ?? "";
    // A topic takes a card out of Deferred, so that goes with it.
    if (before.later && (!after.later || place.topic !== undefined)) place.later = true;
    if (!before.later && after.later && place.topic === undefined) place.later = false;
    if (Object.keys(place).length > 0) steps.push({ card: before.id, place });
  }
  return steps;
}

/** How many cards these steps put in Ready again, where an agent gets each of them. */
export const startsIn = (steps: readonly BackStep[]) => steps.filter((s) => "topic" in s || ("place" in s && s.place.column === "ready")).length;

/** What an Undo starts, for the word that offers it: n of all the cards that it brings back go to an agent again. */
export function undoStarts(n: number, all: number): string {
  if (n === 0) return "";
  return ` Undo puts ${all === 1 ? "it" : n === all ? "them" : `${n} of them`} back in Ready, where an agent starts ${n === 1 ? "it" : "them"}.`;
}

/** What an Undo started: n of the cards as they were, of which those of Ready are there again. */
export const startedAgain = (n: number, was: readonly Card[]) => readyText(was.filter((c) => c.column === "ready").slice(0, n), true);

/** What a card said that its new one does not say: the Operator's words as theirs, and an agent's as an agent's. */
export function wordsBack(was: Card, now: Card): { yours: CardWords; agents: CardWords } {
  const out = { yours: {} as CardWords, agents: {} as CardWords };
  for (const part of ["title", "goal", "doneWhen"] as const) {
    if (was[part] && was[part] !== now[part]) out[was.yours?.includes(part) ? "yours" : "agents"][part] = was[part];
  }
  return out;
}
