/** What a new note begins with: whose it is, and what was on the screen. No DOM, no React. */

import type { Project, Session } from "./core";
import { kindNames, shortDir, tabTitle } from "./model";
import type { View } from "./ui";

/**
 * What the window shows, in words an agent reads: the frame of a note says
 * where the Operator was when they wrote it.
 */
export function contextOf(view: View, shown: Session | null, home: string, file?: { path: string; dir: string }): string {
  if (view === "board") return "the Board";
  if (view === "overview") return "the Overview";
  if (view === "settings") return "Settings";
  if (view === "setup") return "the setup";
  if (file) return `the file "${file.path}" (in ${shortDir(file.dir, home)})`;
  if (!shown) return "";
  return `the session "${tabTitle(shown)}" (${kindNames[shown.kind]} in ${shortDir(shown.worktree ?? shown.dir, home)})`;
}

/** The Project a new note is for: the one on the screen, else the last one used, else the first. */
export function projectFor(group: string, last: string, projects: Project[]): string {
  const known = (name: string) => projects.some((p) => p.name === name);
  if (known(group)) return group;
  if (known(last)) return last;
  return projects[0]?.name ?? "";
}

/** A new note that is not saved yet, with what the window showed when it began. */
export interface Draft {
  project: string;
  title: string;
  text: string;
  context: string;
  /** The Project that the window showed then; "" for none, or for several. Only a note of that one takes the context to other machines. */
  of: string;
}

export const noDraft: Draft = { project: "", title: "", text: "", context: "", of: "" };

/** Whether a draft says something, so that it is kept. */
export const isWritten = (d: Pick<Draft, "title" | "text">) => d.text.trim() !== "" || d.title.trim() !== "";

/** Reads a draft that the page kept; one that cannot be read is no draft. */
export function readDraft(kept: string): Draft {
  try {
    const d = JSON.parse(kept || "null") as Partial<Draft> | null;
    if (typeof d?.text === "string") return { project: String(d.project ?? ""), title: String(d.title ?? ""), text: d.text, context: String(d.context ?? ""), of: String(d.of ?? "") };
  } catch {
    // nothing that can be read
  }
  return noDraft;
}
