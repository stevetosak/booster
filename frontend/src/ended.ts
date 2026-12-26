import { clockTime } from "./past";
import type { Session, WayBack } from "./core";
import { kindNames } from "./model";
import { rowOfSession, type TreeView } from "./tree";

export const isEnded = (s: Pick<Session, "stopped">): boolean => !!s.stopped;

export interface EndedText {
  title: string;
  about: string;
  returns: boolean;
}

export function endedText(s: Session, taskOpen: boolean): EndedText {
  const program = kindNames[s.kind];
  const { at, why } = s.stopped!;
  if (s.restart === "program") return { title: `${program} is not found on this machine`, about: "The session comes back once it is installed.", returns: true };
  if (s.restart) return { title: `${program} starts again`, about: "It goes on in its conversation.", returns: true };
  if (why) return { title: `${program} did not start again`, about: `${why}. What it said last is above.`, returns: false };
  return { title: `${program} ended here at ${clockTime(at)}`, about: `${taskOpen ? "Its Task is still open. " : ""}The conversation is kept.`, returns: false };
}

export function hasOpenTask(view: TreeView | null, id: string): boolean {
  return rowOfSession(view, id)?.node.task?.status === "open";
}

export function wayText(way: WayBack): { text: string; closed: boolean } | null {
  if (!way.open) return { text: `It cannot come back: ${way.why}.`, closed: true };
  return way.branch ? { text: `Its checkout is gone. booster makes it again from the branch ${way.branch}.`, closed: false } : null;
}
