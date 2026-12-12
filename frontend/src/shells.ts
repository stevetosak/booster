/**
 * The shells of the Shells view, which are the Operator's own and no Agent's:
 * one per checkout, one in a folder of no Project, and one in the home folder
 * that always has its tab. No DOM, no React.
 */

import type { Project, Session } from "./core";
import { checkoutName, shortDir } from "./model";

/** The place whose shell one is, by its folder: its checkout, or its own folder in no Project. */
export function placeOfShell(s: Session): string {
  return s.worktree ?? s.dir;
}

/** A tab of the view: a running shell, or the home folder's before its shell runs. */
export interface ShellTab {
  key: string;
  place: string;
  shell: Session | null;
  /** The place's name. */
  label: string;
  /** What tells the shell from the others of its place: the Operator's name for it, else its number from the second on. */
  more: string;
}

/** What the tab says: "booster", "booster 2". */
export function tabName(t: Pick<ShellTab, "label" | "more">): string {
  return [t.label, t.more].filter(Boolean).join(" ");
}

/**
 * A tab per running shell, so that a second one of a checkout, as `booster
 * new` starts it, has a tab too: the places in the order of their first shell,
 * and the home folder last.
 */
export function shellTabs(shells: readonly Session[], projects: readonly Project[], home: string): ShellTab[] {
  const places = new Map<string, Session[]>();
  for (const s of shells) places.set(placeOfShell(s), [...(places.get(placeOfShell(s)) ?? []), s]);
  const inHome = places.get(home) ?? [];
  places.delete(home);
  const tabsOf = (place: string, there: Session[]) =>
    there.map((shell, i): ShellTab => ({ key: shell.id, place, shell, label: placeLabel(place, projects, home), more: shell.name || (i > 0 ? String(i + 1) : "") }));
  return [
    ...[...places].flatMap(([place, there]) => tabsOf(place, there)),
    ...(inHome.length > 0 ? tabsOf(home, inHome) : [{ key: home, place: home, shell: null, label: placeLabel(home, projects, home), more: "" }]),
  ];
}

/** A place's name: "booster", "booster · feat/shells", or a folder as "~/notes". */
export function placeLabel(place: string, projects: readonly Project[], home: string): string {
  if (place === home) return "~";
  for (const p of projects) {
    const branch = p.worktrees?.find((w) => w.dir === place);
    if (branch || p.dir === place) return checkoutName(p, place, branch?.branch);
  }
  return shortDir(place, home);
}

/** What the Operator chose in the view. */
export interface ShellPick {
  /** The place whose shell the view keeps; null while it follows the session on the screen. */
  kept: string | null;
  /** The shell of each place that was shown last. */
  last: Readonly<Record<string, string>>;
}

export const followSession: ShellPick = { kept: null, last: {} };

/** Keeps a shell, or the home folder before its shell runs. */
export function keep(pick: ShellPick, tab: Pick<ShellTab, "place" | "shell">): ShellPick {
  return { kept: tab.place, last: tab.shell ? { ...pick.last, [tab.place]: tab.shell.id } : pick.last };
}

/** What the view shows: a place, and its shell when one runs there. */
export interface ShellShown {
  place: string;
  shell: Session | null;
  /** The Operator picked it; else it is the place of the session on the screen. */
  kept: boolean;
}

/**
 * The shell that the view shows: the kept one, else the one of the followed
 * place. Of a place with several it is the one shown last, else the first
 * started. A kept place whose last shell ended gives way to the followed one,
 * but the home folder's, which starts again.
 */
export function shownShell(pick: ShellPick, followed: string, shells: readonly Session[], home: string): ShellShown {
  const at = (place: string): Session | null => {
    const there = shells.filter((s) => placeOfShell(s) === place);
    return there.find((s) => s.id === pick.last[place]) ?? there[0] ?? null;
  };
  if (pick.kept !== null) {
    const shell = at(pick.kept);
    if (shell || pick.kept === home) return { place: pick.kept, shell, kept: true };
  }
  return { place: followed, shell: at(followed), kept: false };
}

/** A shell that ended this soon after it came, in ms, may have a fault in its start. */
const tooSoon = 3000;

/**
 * Keeps the shell of the home folder there without being asked for: it starts
 * when the view first shows its place, and again after it ended. One that ended
 * at once, or never came, does not start again by itself, so a fault in the
 * shell's own files makes no endless row of shells.
 */
export class HomeShell {
  private since: number | null = null;
  private asked = false;
  private faulty = false;

  /** The next look at the place starts it. */
  get ready(): boolean {
    return !this.asked && !this.faulty;
  }

  /** Takes whether it runs, and whether the view shows its place; true when it is to start now. */
  due(runs: boolean, looked: boolean, now: number): boolean {
    if (runs) {
      this.since ??= now;
      this.asked = this.faulty = false;
      return false;
    }
    if (this.since !== null) {
      this.faulty = now - this.since <= tooSoon;
      this.since = null;
    }
    if (!looked || !this.ready) return false;
    this.asked = true;
    return true;
  }
}
