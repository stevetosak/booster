/** The steps that bring cards back to where they stood. No DOM, no React. */

import type { Card, CardPlace } from "./core";

export type BackStep = { card: string; place: CardPlace } | { card: string; putBack: true };

/**
 * What takes cards from where they are now to where they were: was has each as
 * it was, with the order of Ready then. A card that was closed is put back
 * first. An agent's mark on it does not come back, since the core takes a card
 * that is put back for one whose mark was wrong.
 */
export function stepsBack(was: readonly Card[], now: readonly Card[], ready: readonly string[]): BackStep[] {
  const steps: BackStep[] = [];
  // From the last one of Ready to the first, so that each finds the one that it stood before.
  for (const before of [...was].sort((a, b) => ready.indexOf(b.id) - ready.indexOf(a.id))) {
    const after = now.find((c) => c.id === before.id);
    if (!after) continue;
    if (after.closed && !before.closed) steps.push({ card: before.id, putBack: true });
    const column = after.closed ? "inbox" : after.column;
    const place: CardPlace = {};
    if (before.column === "ready") Object.assign(place, { ...(column === "ready" ? {} : { column: "ready" }), before: ready[ready.indexOf(before.id) + 1] ?? "" });
    else if (before.column === "inbox" && column !== "inbox") place.column = "inbox";
    if ((before.topic ?? "") !== (after.topic ?? "")) place.topic = before.topic ?? "";
    // A topic takes a card out of Later, so Later goes with it.
    if (before.later && (!after.later || place.topic !== undefined)) place.later = true;
    if (!before.later && after.later && place.topic === undefined) place.later = false;
    if (Object.keys(place).length > 0) steps.push({ card: before.id, place });
  }
  return steps;
}
