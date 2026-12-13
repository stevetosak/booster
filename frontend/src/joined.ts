/** A card that was made of others: several that the Operator put together, or a whole topic as one Plan. No DOM, no React. */

import type { Card } from "./core";
import { plural } from "./overview";

/** The cards that a card was made of, as they were then; none for a card of its own. */
export const partsOf = (c: Card): readonly Card[] => c.joined?.cards ?? [];

/** A whole topic as one Plan: its name is the topic's, and in Inbox it is the topic again. */
export const isTopic = (c: Card) => c.joined?.how === "topic";
export const isPlan = (c: Card) => !!c.joined?.plan;

/** Its parts, the parts of these, and so on. */
export const allParts = (c: Card): Card[] => partsOf(c).flatMap((p) => [p, ...allParts(p)]);

/** What a card was made of, on one line; "" for a card of its own. */
export function joinedText(c: Card): string {
  if (!c.joined) return "";
  const notes = plural(c.notes.length, "note", "notes");
  if (isTopic(c)) return `Plan, ${stepsText(partsOf(c).length)}, ${notes}`;
  return `${notes} as one ${isPlan(c) ? "Plan" : "card"}`;
}

export const stepsText = (n: number) => plural(n, "step", "steps");

/** What of a topic stays in Inbox when the others go to Ready, as a sentence after another one; "" where nothing does. */
export function staysText(later: number, marked: number): string {
  if (later + marked === 0) return "";
  const cards = (n: number, first: boolean) => (first ? plural(n, "card", "cards") : String(n));
  const what = [later > 0 && `${cards(later, true)} for later`, marked > 0 && `${cards(marked, later === 0)} with a mark`].filter(Boolean).join(" and ");
  return ` ${what} ${later + marked === 1 ? "stays" : "stay"} in Inbox.`;
}

/** How far the Plan of a card is; "" while its page was not read, or has no step yet. */
export function progressText(c: Card): string {
  const plan = c.work?.plan;
  if (!plan || plan.total === 0) return "";
  return `${plan.done} of ${stepsText(plan.total)} done${plan.part ? "" : ", of the whole page"}`;
}

/** The Projects that a card is about: its own, and those of its parts. */
export const projectsIn = (c: Card): string[] => [...new Set([c.project, ...allParts(c).map((p) => p.project)])];

/** A card by its id, also where it is a part of another one now, and the card that has its place on the Board. */
export function findCard(cards: readonly Card[], id: string | undefined): { card: Card; holder: Card } | undefined {
  if (!id) return undefined;
  const own = cards.find((c) => c.id === id);
  if (own) return { card: own, holder: own };
  for (const holder of cards) {
    const card = allParts(holder).find((p) => p.id === id);
    if (card) return { card, holder };
  }
  return undefined;
}

/** Why these cards cannot become one, in words; "" when they can. The core refuses the same. */
export function mergeWhy(cards: readonly Card[]): string {
  if (cards.length < 2) return "Pick a second card to make them one.";
  if (cards.some(isTopic)) return "One of them is a whole topic, which is one Plan already.";
  if (cards.some((c) => c.task)) return "One of them is tied to a Task.";
  const projects = [...new Set(cards.map((c) => c.project))];
  if (projects.length > 1) return `One card has one Project, and these are of ${projects.slice(0, -1).join(", ")} and ${projects[projects.length - 1]}.`;
  return "";
}

/** A card can be taken apart: its work has not begun, and nothing about it waits for an answer. A topic is its cards again in Inbox, so it needs no split. */
export const maySplit = (c: Card) => !!c.joined && !isTopic(c) && !c.made && !c.mark && !c.task && (c.column === "inbox" || c.column === "ready");
