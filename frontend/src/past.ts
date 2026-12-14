/** The past sessions: what a row says of one, and the list of all by their days. No DOM, no React. */

import { clockOf, dayOf } from "./activity";
import { verdictText } from "./cards";
import type { PastDetail, PastSession } from "./core";
import { kindNames } from "./model";

/** The past sessions over the main area: the list of all of them, or the one that is open. */
export interface PastAt {
  /** What the list is narrowed to; agent is as in a PastQuery. */
  text: string;
  agent: string;
  /** The one that is open. */
  session: string | null;
  /** The list is behind the one that is open, so that one step goes back to it. */
  listed: boolean;
}

/** The mark of a past session: its work is done, or its Task was closed and it is not, or nothing says it. */
export type PastMarkOf = "done" | "unmet" | "unknown";

export const markOf = (s: Pick<PastSession, "verdict">): PastMarkOf => (s.verdict === "holds" ? "done" : s.verdict === "not met" ? "unmet" : "unknown");

export const markNames: Record<PastMarkOf, string> = { done: "finished", unmet: "its Done when did not hold", unknown: "ended" };

/** What came of a session, on one line: the proof of its Task or why not, else how its Task or its thread stands. */
export function cameOf(s: PastSession): string {
  if (s.result) return s.result;
  if (s.verdict) return verdictText(s.verdict).text;
  if (s.role === "request" && s.thread) return threadStands[s.thread.status] ?? `the thread is ${s.thread.status}`;
  if (s.task) return s.task.status === "open" ? "its Task is still open" : "its Task is closed";
  return "";
}

const threadStands: Record<string, string> = { done: "the thread is done", dropped: "the thread was dropped" };

/** Whose a past session is: "harbour, worker", "harbour, yours", or its program's name where no Agent owns it. */
export function whoseOf(s: Pick<PastSession, "agent" | "role" | "kind">): string {
  return s.agent ? `${s.agent}, ${roleOf(s)}` : kindNames[s.kind];
}

/** What a session was for its Agent; one with no role the Operator started themselves. */
export const roleOf = (s: Pick<PastSession, "role">): string => s.role ?? "yours";

/** How long a session ran: "34 min", "2 h 5 min", "3 d 4 h". */
export function ranFor(s: Pick<PastSession, "started" | "ended">): string {
  const min = Math.round((Date.parse(s.ended) - Date.parse(s.started)) / 60_000);
  if (!(min >= 1)) return "under 1 min";
  const [d, h, m] = [Math.floor(min / 1440), Math.floor((min % 1440) / 60), min % 60];
  const parts = d > 0 ? [`${d} d`, h > 0 && `${h} h`] : [h > 0 && `${h} h`, m > 0 && `${m} min`];
  return parts.filter(Boolean).join(" ");
}

/** The time of a moment, whatever its day. */
export const clockTime = (iso: string): string => clockOf(iso, new Date(iso));

/** When a session ran: "14:05 to 14:39", with the day where it was not today. */
export function ranAt(s: Pick<PastSession, "started" | "ended">, now: Date): string {
  const [from, to] = [new Date(s.started), new Date(s.ended)];
  const day = dayOf(to, now);
  const start = from.toDateString() === to.toDateString() ? day : dayOf(from, now);
  return `${start}, ${clockTime(s.started)} to ${start === day ? "" : `${day}, `}${clockTime(s.ended)}`;
}

/** What started a past session. */
export function starterText(s: Pick<PastDetail, "starter" | "startedBy" | "role">): string {
  const by = s.starter;
  if (by?.kind === "shell") return "you, from a shell";
  if (by) return `${whoseOf({ ...by, kind: by.kind ?? "claude" })}: ${by.name}`;
  if (s.startedBy) return "a session that booster does not know any more";
  return s.role === "worker" || s.role === "orchestrator" || s.role === "request" ? "kalfa" : s.role === "main" ? "booster" : "you";
}

/** The sessions that ended on one day, the last first. */
export interface PastDay {
  name: string;
  sessions: PastSession[];
}

export function daysOf(all: readonly PastSession[], now: Date): PastDay[] {
  const days: PastDay[] = [];
  for (const s of all) {
    const name = dayOf(new Date(s.ended), now);
    if (days[days.length - 1]?.name !== name) days.push({ name, sessions: [] });
    days[days.length - 1].sessions.push(s);
  }
  return days;
}

/** Why a past session shows no transcript; "" where it has one. read says that the core found no file. */
export function noTranscript(s: Pick<PastDetail, "conversation" | "kind">, read: boolean): string {
  if (!s.conversation) return "booster cannot tell which transcript is this session's own, so it shows none. It ended before booster kept that.";
  return read ? `Its transcript is gone: ${kindNames[s.kind]} deletes an old one after some time.` : "";
}
