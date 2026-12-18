/**
 * What the Operator can do with a card, with a group of Inbox and with picked
 * cards: the entries of their menus, the ways out of an open card, and the
 * keys. No DOM, no React.
 */

import type { CardGroup } from "./board";
import { beforeWork, cardsText, mayGiveAgain, mayGo, mayPlace, startSession, startsElsewhere, startStuck } from "./cards";
import type { Card } from "./core";
import { isTopic, maySplit, partsOf } from "./joined";
import { isKey, keyOf } from "./keys";

export type CardCommand =
  | "open"
  /** To another column. */
  | "ready"
  | "inbox"
  | "hand"
  | "putBack"
  /** To another place of Ready, and of Inbox. */
  | "up"
  | "down"
  /** To its Project's agent once more, or to the one of this machine. */
  | "again"
  | "topic"
  | "later"
  | "outOfLater"
  /** Takes a card apart into the ones that it was made of. */
  | "split"
  /** The answer to what an agent found. */
  | "confirm"
  | "refuse"
  /** Opens the card that it is the same as, or that it waits for. */
  | "other"
  /** The answer to a result. */
  | "accept"
  | "sendBack"
  /** The session that works on it or has it, and the sessions that can get it. */
  | "session"
  | "send"
  | "start"
  | "edit"
  | "pick"
  | "delete";

export type GroupCommand =
  | "flip"
  /** The whole topic, as one Plan. */
  | "ready"
  | "rename"
  | "topic"
  | "later"
  | "sort"
  | "confirmAll";

/** A command as a menu or a button shows it. */
export interface Offer<C> {
  command: C;
  label: string;
  keys?: string;
  /** What the button's tip says besides. */
  tip?: string;
  ruleAbove?: boolean;
}

const closeLabel = (c: Card) => (c.mark?.kind === "built" ? "Close it, it is built" : "Close it as a duplicate");

const backLabel = (c: Card) => (isTopic(c) ? "Back to Inbox as a topic" : "Back to Inbox");
const splitWay = (c: Card) => ({ command: "split" as const, label: `Split into its ${cardsText(partsOf(c).length)}`, tip: "Each is a card again, as it was" });
/** The words of a whole topic are its name and its cards, which change in Inbox. */
const mayEdit = (c: Card) => beforeWork(c) && !isTopic(c);

/** A card can go to an agent as a prompt: it is open, and nobody works on it. */
export const maySend = (c: Card) => beforeWork(c);

/** The menu of a card. */
export function cardMenu(c: Card): Offer<CardCommand>[] {
  const out: Offer<CardCommand>[] = [{ command: "open", label: "Open", keys: "Enter" }];
  const group = (...offers: (Offer<CardCommand> | false | undefined)[]) => {
    const there = offers.filter((o): o is Offer<CardCommand> => !!o);
    out.push(...there.map((o, i) => (i === 0 ? { ...o, ruleAbove: true } : o)));
  };
  const work = c.work;
  if (c.mark && c.column === "inbox") group({ command: "confirm", label: closeLabel(c) }, { command: "refuse", label: "Keep it" });
  group(
    c.column === "inbox" && mayGo(c).includes("ready") && { command: "ready", label: "Move to Ready", keys: keyOf("moveRight") },
    mayPlace(c) && { command: "topic", label: "Move to a topic", keys: "T" },
    mayPlace(c) && (c.later ? { command: "outOfLater", label: "Out of Deferred", keys: "L" } : { command: "later", label: "Defer", keys: "L" }),
    c.column === "ready" && { command: "up", label: "Move up", keys: keyOf("moveUp") },
    c.column === "ready" && { command: "down", label: "Move down", keys: keyOf("moveDown") },
    c.column === "ready" && { command: "inbox", label: backLabel(c), keys: keyOf("moveLeft") },
    work?.result && { command: "accept", label: "Accept", keys: keyOf("moveRight") },
    work?.result && { command: "sendBack", label: "Send back" },
    mayGiveAgain(c) && againWay(c),
    hasSession(c) && { command: "session", label: sessionLabel(c), keys: keyOf("cardSession") },
  );
  if (maySend(c)) group({ command: "send", label: "Send to a session…" }, { command: "start", label: "New session with it…" });
  if (beforeWork(c)) group(mayEdit(c) && { command: "edit", label: "Edit", keys: "F2" }, maySplit(c) && splitWay(c), { command: "pick", label: "Pick it with others", keys: "Space" }, { command: "hand", label: "Done by hand" });
  if (c.column === "done") group({ command: "putBack", label: "Put it back in Inbox" }, { command: "delete", label: "Delete for good…" });
  return out;
}

const againWay = (c: Card) =>
  startsElsewhere(c)
    ? { command: "again" as const, label: "Start it here", tip: "Its Project’s agent on this machine gets the card" }
    : { command: "again" as const, label: "Give again", tip: "Its Project’s agent gets the card once more" };

/** Its work has a session or can get one, or the agent of one has the card. */
const hasSession = (c: Card) => c.column === "work" || c.column === "you" || !!startSession(c);

/** What the way to a card's session says: it answers a question there, goes to it, or starts one where none lives. */
export function sessionLabel(c: Card): string {
  if (startSession(c)) return "Go to its session";
  if (!c.work?.session) return "Start a session";
  return c.work.question ? "Answer in its session" : "Go to its session";
}

/** The ways out of an open card, the first one in the accent. */
export function cardWays(c: Card): (Offer<CardCommand> & { primary?: boolean })[] {
  const session = { command: "session" as const, label: sessionLabel(c), tip: c.work?.session || startSession(c) ? keyOf("cardSession") : `In the checkout of its Task (${keyOf("cardSession")})` };
  if (c.column === "done") return [{ command: "putBack", label: "Put it back in Inbox", tip: "The card is open again" }];
  if (c.mark && c.column === "inbox") {
    return [
      { command: "confirm", label: closeLabel(c), tip: "It goes to the archive, with its words", primary: true },
      { command: "refuse", label: "Keep it", tip: "It stays in Inbox as your note, and no agent marks it again" },
    ];
  }
  if (c.column === "inbox") {
    return [
      { command: "ready", label: "Move to Ready", tip: `Your yes to it: an agent starts it ${c.project ? "now" : "once it has a Project"} (${keyOf("moveRight")})`, primary: true },
      { command: "edit", label: "Edit", tip: "Change its words (F2)" },
      c.later ? { command: "outOfLater", label: "Out of Deferred", tip: "Back to its topic (L)" } : { command: "later", label: "Defer", tip: "Not for now: it goes to the foot of Inbox (L)" },
      { command: "hand", label: "Done by hand", tip: "No agent does it: the card goes to Done" },
      ...(maySplit(c) ? [splitWay(c)] : []),
    ];
  }
  if (c.column === "ready") {
    const stuck = startStuck(c);
    return [
      ...(stuck ? [{ ...againWay(c), primary: true }] : []),
      { command: "inbox", label: backLabel(c), tip: `No agent starts it (${keyOf("moveLeft")})`, primary: !stuck },
      ...(mayEdit(c) ? [{ command: "edit" as const, label: "Edit", tip: "Change its words (F2)" }] : []),
      ...(maySplit(c) ? [splitWay(c)] : []),
      ...(c.start?.state === "waits" || (startsElsewhere(c) && !stuck) ? [againWay(c)] : startSession(c) ? [session] : []),
    ];
  }
  if (c.work?.result) {
    const answers: (Offer<CardCommand> & { primary?: boolean })[] = [
      { command: "accept", label: "Accept", tip: `The card goes to Done (${keyOf("moveRight")})`, primary: true },
      { command: "sendBack", label: "Send back", tip: "Say what is missing" },
    ];
    return c.work.session ? [...answers, session] : answers;
  }
  return [{ ...session, primary: true }];
}

/** The menu of a group's row in Inbox. */
export function groupMenu(g: CardGroup, open: boolean): Offer<GroupCommand>[] {
  const flip: Offer<GroupCommand> = { command: "flip", label: open ? "Close the group" : "Open it", keys: "Enter" };
  switch (g.kind) {
    case "topic":
      return [flip, { command: "ready", label: g.cards.length < g.all ? `Move all ${g.all} to Ready as one Plan` : "Move to Ready as one Plan", keys: keyOf("moveRight"), ruleAbove: true }, { command: "rename", label: "Rename", keys: "F2" }, { command: "topic", label: "Move its cards to another topic", keys: "T" }, { command: "later", label: "Defer all of it", keys: "L" }];
    case "new":
      return [flip, { command: "sort", label: "Sort them now", ruleAbove: true }];
    case "close":
      return [flip, { command: "confirmAll", label: "Close all of them", ruleAbove: true }];
    default:
      return [flip];
  }
}

type Keys = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

const bare = (k: Keys) => !k.ctrlKey && !k.altKey && !k.metaKey && !k.shiftKey;
/** The menu key, or Shift+F10. */
export const asksMenu = (k: Keys) => k.key === "ContextMenu" || (k.shiftKey && !k.ctrlKey && !k.altKey && k.key === "F10");

/** The command of a key on a card; the letters by their place, so that they hold with another alphabet. Null for every other key. */
export function cardKey(k: Keys, c: Card): CardCommand | null {
  const move = moves.find((name) => isKey(k, name));
  if (move) return moveCommand(move, c);
  if (isKey(k, "cardSession")) return hasSession(c) ? "session" : null;
  if (!bare(k)) return null;
  if (k.key === "Enter") return "open";
  if (k.key === " ") return "pick";
  if (k.key === "F2") return mayEdit(c) ? "edit" : null;
  if (!mayPlace(c)) return null;
  if (k.code === "KeyT") return "topic";
  return k.code === "KeyL" ? (c.later ? "outOfLater" : "later") : null;
}

const moves = ["moveUp", "moveDown", "moveLeft", "moveRight"] as const;

/** The keys that move a row of the Projects view move a card too. A marked card has no yes yet, so it opens. */
function moveCommand(move: (typeof moves)[number], c: Card): CardCommand | null {
  if (move === "moveRight") {
    if (c.column === "inbox") return c.mark ? "open" : "ready";
    return c.work?.result ? "accept" : null;
  }
  if (c.column !== "ready") return null;
  return ({ moveLeft: "inbox", moveUp: "up", moveDown: "down" } as const)[move];
}

/** The keys that move a card: on one that no hand moves they say why. */
export const asksMove = (k: Keys) => moves.some((name) => isKey(k, name));

/** The command of a key on a group's row. */
export function groupKey(k: Keys, g: CardGroup): GroupCommand | null {
  if (g.kind === "topic" && isKey(k, "moveRight")) return "ready";
  if (!bare(k)) return null;
  if (k.key === "Enter" || k.key === " ") return "flip";
  if (g.kind !== "topic") return null;
  return k.key === "F2" ? "rename" : k.code === "KeyT" ? "topic" : k.code === "KeyL" ? "later" : null;
}
