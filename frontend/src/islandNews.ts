/** What comes to the island by itself: an agent's question, and a word that work is done. No DOM, no React. */

import type { Feed, FinishedSession, Session } from "./core";
import { sessionState, shownOf } from "./model";

/** A question that has not left the island yet: whose it is, and since when it stands. */
export interface Asked {
  session: string;
  since: string;
}

export interface News {
  /** What the island told, or had no need to tell: a question or a finished session comes to it once. */
  told: ReadonlySet<string>;
  /** The questions that wait for their turn, the first asked first. */
  asks: readonly Asked[];
  words: readonly FinishedSession[];
}

export const noNews: News = { told: new Set(), asks: [], words: [] };

/** How many words of finished work wait for each other at most; the tree keeps the rows of all. */
const maxWords = 3;

export const askKey = (a: Asked): string => `${a.session} ${a.since}`;

/** What a session asks now; null when it does not wait for the Operator. */
export function askedBy(s: Session): Asked | null {
  return sessionState(s) === "waiting" ? { session: s.id, since: shownOf(s)!.since } : null;
}

/**
 * Takes what the feed says now. A question comes once, and goes when it is
 * answered, when another one takes its place, or when its session is on the
 * screen. busy says that something of the Operator's is open in the island or
 * over the window: a question waits for its end, a word is not worth that.
 * With first, the window has only just opened: what stands already is no news.
 */
export function takeNews(n: News, feed: Feed, at: { shown: string | null; busy: boolean; first?: boolean }): News {
  const stands = feed.sessions.flatMap((s) => askedBy(s) ?? []);
  const done = feed.finished ?? [];
  const fresh = (key: string) => !at.first && !n.told.has(key);
  const newAsks = stands.filter((a) => fresh(askKey(a)));
  const asks = [...n.asks, ...newAsks].filter((a) => a.session !== at.shown && stands.some((s) => askKey(s) === askKey(a)));
  const newWords = done.filter((f) => fresh(f.id));
  const words = at.busy || asks.length > 0 ? [] : [...n.words, ...newWords].slice(-maxWords);
  const told = [...stands.map(askKey), ...done.map((f) => f.id)];
  if (told.every((k) => n.told.has(k)) && sameList(asks, n.asks) && sameList(words, n.words)) return n;
  return { told: new Set([...n.told, ...told]), asks, words };
}

/** What was in the island leaves it: the question, else the word. */
export function leaveNews(n: News): News {
  return n.asks.length > 0 ? { ...n, asks: n.asks.slice(1) } : { ...n, words: n.words.slice(1) };
}

const sameList = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);
