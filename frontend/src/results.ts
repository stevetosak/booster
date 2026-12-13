/** The results of an Agent's work that wait for a session's next prompt, in words. No DOM, no React. */

import type { WaitingResult } from "./core";

export interface Results {
  count: number;
  /** "1 result waits", or "3 results wait". */
  text: string;
  /** What each one says, the oldest first, on a line of its own. */
  lines: string;
}

function said(list: readonly WaitingResult[]): Results | null {
  if (list.length === 0) return null;
  return { count: list.length, text: list.length === 1 ? "1 result waits" : `${list.length} results wait`, lines: list.map((r) => r.text).join("\n") };
}

/** All that wait for a session, also those that the Operator saw. */
export const resultsIn = (all: readonly WaitingResult[], session: string) => said(all.filter((r) => r.session === session));

/** Those that the Operator has not seen, for an Agent's sessions together: the mark on its header. */
export const newOf = (all: readonly WaitingResult[], agent: string) => said(all.filter((r) => !r.seen && r.agent === agent));

/** Those that the Operator has not seen, for one session: the mark on its row. */
export const newIn = (all: readonly WaitingResult[], session: string) => said(all.filter((r) => !r.seen && r.session === session));

/** What brings the results to their session. */
export const broughtBy = ({ count }: Results) => `your next prompt brings ${count === 1 ? "it" : "them"}`;
