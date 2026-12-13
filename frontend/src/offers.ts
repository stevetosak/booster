/** The repositories of kalfa's Agents that are no Project on this machine, as the window tells of them. No DOM, no React. */

import type { Offer, OfferPlan, Reach } from "./core";
import { shortDir } from "./model";
import { plural } from "./overview";

/** A repository's name, the last part of its key. */
export const offerName = (key: string): string => key.slice(key.lastIndexOf("/") + 1);

/** The host of a key. */
export const hostOf = (key: string): string => key.slice(0, key.indexOf("/"));

/** A clone of it runs now. */
export const isCloning = (o: Offer): boolean => !!o.clone && !o.clone.failed;

/** What the quiet line in the Agents and the Projects views says, and the offer that it leads to. */
export interface OffersLine {
  text: string;
  key: string;
  cloning: boolean;
}

/** The line of the offers: a clone that runs, else one that failed, else how many there are. None when the Operator put all of them away. */
export function offersLine(offers: readonly Offer[]): OffersLine | null {
  const line = (o: Offer, text: string): OffersLine => ({ text, key: o.key, cloning: isCloning(o) });
  const running = offers.filter(isCloning);
  if (running.length > 0) return line(running[0], running.length === 1 ? `Cloning ${offerName(running[0].key)}` : `Cloning ${running.length} repositories`);
  const open = offers.filter((o) => !o.away);
  const failed = open.find((o) => o.clone?.failed);
  if (failed) return line(failed, `${offerName(failed.key)} is not cloned`);
  return open.length > 0 ? line(open[0], `${plural(open.length, "repository is", "repositories are")} not here`) : null;
}

/** The offer that Switch Project names for what was typed: the first one with it in its name; with nothing typed the one of the line. */
export function offerFor(query: string, offers: readonly Offer[]): OffersLine | null {
  const typed = query.trim().toLowerCase();
  if (!typed) return offersLine(offers);
  const o = offers.find((o) => offerName(o.key).includes(typed));
  return o ? { text: `${offerName(o.key)} is not here`, key: o.key, cloning: isCloning(o) } : null;
}

/** What stands at the end of an offer's row: how its clone stands, else the Agents that own it, where the repository's name does not say it. */
export function offerState(o: Offer): string {
  if (!o.clone) {
    if (o.agents.length === 1 && o.agents[0] === offerName(o.key)) return "";
    return `${o.agents.length === 1 ? "Agent" : "Agents"} ${o.agents.join(", ")}`;
  }
  if (o.clone.failed) return "not cloned";
  const done = /(\d{1,3})%/.exec(o.clone.progress ?? "");
  return done ? `cloning, ${done[1]}%` : "cloning";
}

/** What the yes does, before it is said, in the order of the sentence. */
export interface OfferSays {
  text: string;
  /** The address of a clone, or the checkout that is there. */
  what: string;
  /** The new folder of a clone. */
  into?: string;
  then: string;
  /** The Project's name. */
  name: string;
}

export function offerSays(plan: OfferPlan, home: string): OfferSays {
  if (plan.way === "add") return { text: "Its checkout is here already:", what: shortDir(plan.dir, home), then: "becomes the Project", name: plan.name };
  return { text: "Clones", what: plan.address ?? "", into: shortDir(plan.dir, home), then: "and adds it as the Project", name: plan.name };
}

/** What the Operator changed of an offer before the yes; what is missing is for the core to propose. */
export interface OfferEdits {
  /** The folder's field by the offer's key, as it was typed. */
  dirs: Readonly<Record<string, string>>;
  /** SSH or HTTPS by host: what reaches one repository reaches the others there. */
  reach: Readonly<Record<string, Reach>>;
}

export const noEdits: OfferEdits = { dirs: {}, reach: {} };
