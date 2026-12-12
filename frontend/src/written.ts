/** Which files the agents wrote in a checkout, and the order in which one session wrote them. No DOM, no React. */

import type { Session, WrittenHere } from "./core";
import { tabTitle } from "./model";

/** Written order: the files of one session, numbered by their first writes. */
export interface Order {
  /** The session whose files have the numbers; none when no live session wrote here. */
  session?: Session;
  /** A file's number, 1 for the first. */
  numbers: ReadonlyMap<string, number>;
  /** The folders that hold a numbered file. */
  folders: ReadonlySet<string>;
}

/** The live sessions that wrote in the checkout, the first started first. */
export function writersIn(here: WrittenHere | null, sessions: readonly Session[]): Session[] {
  return (here?.sessions ?? []).flatMap((w) => sessions.find((s) => s.id === w.session) ?? []);
}

/**
 * The order of the session that the Operator picked, else of the one on the
 * screen, else of the one started last. Who wrote last does not count: with
 * two agents at work the numbers would jump between them.
 */
export function orderOf(here: WrittenHere, sessions: readonly Session[], picked: string | null, shown: string | null): Order {
  const writers = writersIn(here, sessions);
  const session = writers.find((s) => s.id === picked) ?? writers.find((s) => s.id === shown) ?? writers[writers.length - 1];
  const files = here.sessions.find((w) => w.session === session?.id)?.files ?? [];
  return { session, numbers: new Map(files.map((path, i) => [path, i + 1])), folders: new Set(files.flatMap(foldersOf)) };
}

/** Every folder above a file: "a/b/c.go" is in "a" and in "a/b". */
function foldersOf(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** The order dims a row: the session wrote neither the file nor one in the folder. With no session nothing is dimmed. */
export function isDimmed(order: Order | null, path: string): boolean {
  return !!order?.session && !order.numbers.has(path) && !order.folders.has(path);
}

/** How the bar's menu names a writer: two sessions may have the same name. */
export function writerLabel(s: Session, here: WrittenHere | null): string {
  return `${tabTitle(s)} · ${filesText(here?.sessions.find((w) => w.session === s.id)?.files.length ?? 0)}`;
}

export const filesText = (n: number): string => (n === 1 ? "1 file" : `${n} files`);

/** What tells that the agents wrote since the last look: it changes with every write, also of the same file. */
export function writesOf(sessions: readonly Session[]): string {
  return sessions.flatMap((s) => (s.lastWrite ? `${s.id} ${s.lastWrite}` : [])).join("\n");
}
