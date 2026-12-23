/** The Claude account's usage limits, as the rings of the dock show them. No DOM, no React. */

import type { Limits, LimitWindow } from "./core";

export interface LimitText {
  /** "5h" or "7d". */
  name: string;
  percent: number;
  /** The tip: "5 hours: 31% used, resets at 14:00". */
  tip: string;
}

/** The limits at a moment: one past its reset is left out until an agent reports the next one. */
export function limitTexts(limits: Limits | undefined, now: Date): LimitText[] {
  const text = (w: LimitWindow | undefined, name: string, long: string): LimitText[] => {
    if (!w || Date.parse(w.resetsAt) <= now.getTime()) return [];
    const percent = Math.round(w.percent);
    return [{ name, percent, tip: `${long}: ${percent}% used, resets ${resetText(new Date(w.resetsAt), now)}` }];
  };
  return [...text(limits?.fiveHour, "5h", "5 hours"), ...text(limits?.sevenDay, "7d", "7 days")];
}

/** The ms until the first limit resets, when the rings must change on their own; null when none will. */
export function untilReset(limits: Limits | undefined, now: Date): number | null {
  const left = [limits?.fiveHour, limits?.sevenDay].flatMap((w) => (w ? [Date.parse(w.resetsAt) - now.getTime()] : [])).filter((ms) => ms > 0);
  return left.length > 0 ? Math.min(...left) : null;
}

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "at 14:00" today, else "on Wednesday at 09:00": no limit is longer than a week. */
function resetText(at: Date, now: Date): string {
  const time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  return at.toDateString() === now.toDateString() ? `at ${time}` : `on ${weekdays[at.getDay()]} at ${time}`;
}
