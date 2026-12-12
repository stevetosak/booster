/** A session's transcript as the page shows it. No DOM, no React. */

import type { Kind, OutputHit, TranscriptTurn } from "./core";
import type { Marks } from "./match";
import { kindNames } from "./model";

/** The transcript that has the agents' room, in the place of the session's terminal. */
export interface TranscriptAt {
  session: string;
  /** The turn that the search found, from 0. */
  turn: number;
  /** What the search looked for, which the transcript marks. */
  query: string;
}

/** Who says a turn. */
export function speaker(who: TranscriptTurn["who"], kind: Kind): string {
  return who === "you" ? "You" : kindNames[kind];
}

/** Which turn a hit is: "turn 3, you". */
export function turnText(hit: Pick<OutputHit, "turn" | "who">, kind: Kind): string {
  return `turn ${hit.turn + 1}, ${hit.who === "you" ? "you" : kindNames[kind]}`;
}

/** Where a query stands in a text, by the core's own rule: neither the case nor the white space counts. */
export function queryMarks(text: string, query: string): Marks {
  const words = query.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const re = new RegExp(words.map((w) => w.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("\\s+"), "giu");
  return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}
