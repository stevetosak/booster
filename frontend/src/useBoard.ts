import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { archiveGroup, groupOf, inColumn, isOpen, keyInInbox, nextTo, rowKey, takes, topicCards, topicGroup, type BoardChange, type BoardSource, type BoardState, type CardGroup, type Destination } from "./board";
import { beforeWork, cardsText, fixedWhy, mayGo, mayPlace, quoted, startSession, startsElsewhere } from "./cards";
import type { CardCommand, GroupCommand } from "./cardCommands";
import { startedAgain, startsIn, stepsBack, undoStarts, wordsBack, type BackStep } from "./cardUndo";
import type { Card, CardEdit, CardPlace, Column, Core, Share, Size, Topic } from "./core";
import { findCard, isPlan, isTopic, mergeWhy, partsOf, staysText, stepsText } from "./joined";
import { plural } from "./overview";
import type { Point } from "./popup";
import { KeptHere } from "./share";
import type { Action, Dialog } from "./ui";
import { useShareQuestion } from "./useShareQuestion";

/** A few words at the foot of the window about what a command did. */
export interface Word {
  text: string;
  /** Undo takes back what it tells of. */
  undo: boolean;
}

/** What a new note has. */
export interface NewNote {
  project: string;
  title: string;
  text: string;
  context: string;
  /** The Project that the window showed; "" for none, or for several. */
  of: string;
}

interface Parts {
  core: Core;
  state: BoardState;
  source: BoardSource;
  dispatch(action: Action): void;
  /** The size of a terminal here, for a session that starts to get a card's words. */
  size(): Size;
  /** The question whether text goes to the Operator's other machines is on the screen. */
  asks: boolean;
  /** Gives a note that was taken back to the note box again. */
  onTakenBack(note: NewNote): void;
}

export interface BoardWays {
  state: BoardState;
  source: BoardSource;
  /** The cards that left Done, the last closed first; null before the first read. */
  archive: readonly Card[] | null;
  /** Reads the archive, which is in no feed. */
  readArchive(): void;
  /** A card by its id, also one of the archive. */
  find(id: string | null | undefined): Card | undefined;
  change(c: BoardChange): void;
  run(command: CardCommand, card: Card, at?: Point): void;
  /** Opens the menu of a card or of a group, at a point or under it. */
  openMenu(of: Card | CardGroup, at?: Point): void;
  /** Offers another Project for a card. */
  askProject(card: Card, at: Point): void;
  runGroup(command: GroupCommand, group: CardGroup, at?: Point): void;
  /** Puts cards in a column, in Ready before one that is there. */
  move(ids: readonly string[], to: Column, before?: string): void;
  /** Makes one card of several, or one whose work is a Plan. */
  merge(ids: readonly string[], plan: boolean): void;
  /** Puts a whole topic in Ready as one Plan, before a card that is there. */
  topicToReady(topic: string, before?: string): void;
  /** Puts cards of Inbox in a topic, in Later or on their own. */
  place(ids: readonly string[], to: Destination): void;
  edit(card: Card, edit: CardEdit): void;
  sendBack(card: Card, words: string): void;
  /** Keeps the name that the Operator typed for a topic; null keeps the old one. */
  rename(name: string | null): void;
  confirm(cards: readonly Card[]): void;
  remove(card: Card): void;
  /** Answers whether the text that the dialog shows goes to the Operator's other machines. */
  answerShare(yes: boolean): void;
  /** Lets the words of a topic go to the Operator's other machines, where its cards are. */
  letTopicGo(t: Topic): void;
  add(note: NewNote): Promise<void>;
  /** Takes the last command back; false when there is none. */
  undo(): boolean;
  /** Says why no hand moves a card. */
  refuseMove(card: Card): void;
  say(text: string): void;
  word: Word | null;
  /** The group of Inbox whose name is a field now. */
  renames: string | null;
  /** The cards and the groups that a command just brought to their place. */
  landed: ReadonlySet<string>;
  /** What has the keys on the Board: a card's id, or a group's row; none before the first. */
  at: string | null;
  /** With keys, it takes them as soon as it is on the screen. */
  goTo(key: string | null, keys?: boolean): void;
  /** What an edit or an answer was when its card closed before it was saved, by the card. */
  drafts: Map<string, Record<string, string>>;
  root: RefObject<HTMLElement>;
  sheet: RefObject<HTMLElement>;
  takeKeys: MutableRefObject<boolean>;
  /** Gives the keys to the Board: to the open card, to the card that had them, or to the place. */
  focus(): void;
}

/** How many commands Undo takes back, one after another. */
const undoDepth = 30;
/** How long a word stands at the foot, in ms: longer where it offers Undo. */
const wordFor = { plain: 5000, undo: 9000 };
/** How long a card that came to its place is marked, in ms. */
const landedFor = 1500;

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
const noCards: ReadonlySet<string> = new Set();
const topicAgain = (c: Card) => `${quoted(c)} is a topic of Inbox again, with its ${cardsText(partsOf(c).length)}`;
const readyIn = (cards: readonly Card[]) => cards.filter((c) => c.column === "ready").length;

/** The Board's commands: each calls the core, says what it did and can be taken back; the feed then shows it. */
export function useBoard({ core, state, source, dispatch, size, asks, onTakenBack }: Parts): BoardWays {
  const [archive, setArchive] = useState<readonly Card[] | null>(null);
  const [word, setWord] = useState<Word | null>(null);
  const [renames, setRenames] = useState<string | null>(null);
  const [landed, setLanded] = useState(noCards);
  const [at, setAt] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const takeKeys = useRef(false);
  const past = useRef<(() => Promise<unknown>)[]>([]);
  /** The cards that an Undo made anew, by the ids that they had: what is older in Undo knows only those. */
  const renewed = useRef(new Map<string, string>());
  const [drafts] = useState(() => new Map<string, Record<string, string>>());

  /** The commands read what the Board is when they run. */
  const now = useRef({ state, source, archive, at, renames });
  now.current = { state, source, archive, at, renames };
  const byKeys = useLastInput();

  const change = useCallback((c: BoardChange) => dispatch({ type: "board", change: c }), [dispatch]);
  const dialog = useCallback((d: Dialog | null) => dispatch({ type: "dialog", dialog: d }), [dispatch]);

  const { asked, answer } = useShareQuestion(useCallback((share: Share) => dialog({ kind: "share", share }), [dialog]), asks);
  const answerShare = useCallback(
    (yes: boolean) => {
      answer(yes);
      dialog(null);
    },
    [answer, dialog],
  );
  const put = useCallback((card: string, place: CardPlace) => asked((yes) => core.placeCard(card, place, yes)), [core, asked]);

  const apart = useCallback((card: string) => asked((yes) => core.splitCard(card, yes)), [core, asked]);
  const join = useCallback((cards: readonly string[], plan: boolean) => asked((yes) => core.mergeCards(cards, plan, yes)), [core, asked]);
  const planOf = useCallback((topic: string, before: string) => asked((yes) => core.topicToReady(topic, before, yes)), [core, asked]);
  const putBack = useCallback((card: string, mark = false) => asked((yes) => core.putCardBack(card, mark, yes)), [core, asked]);

  const readArchive = useCallback(() => void core.archivedCards().then(setArchive, () => setArchive((a) => a ?? [])), [core]);
  // The archive is read while something shows it: its own group, or a duplicate of one of its cards.
  const ofArchive = state.done === archiveGroup || source.cards.some((c) => c.mark?.of && !findCard(source.cards, c.mark.of));
  useEffect(() => {
    if (ofArchive) readArchive();
  }, [ofArchive, source.cards, readArchive]);

  const leave = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((text: string, undo = false) => {
    setWord({ text, undo });
    clearTimeout(leave.current);
    leave.current = setTimeout(() => setWord(null), undo ? wordFor.undo : wordFor.plain);
  }, []);
  const fades = useRef<ReturnType<typeof setTimeout>>(undefined);
  const land = useCallback((keys: readonly string[]) => {
    setLanded(new Set(keys));
    clearTimeout(fades.current);
    fades.current = setTimeout(() => setLanded(noCards), landedFor);
  }, []);
  useEffect(
    () => () => {
      clearTimeout(leave.current);
      clearTimeout(fades.current);
    },
    [],
  );

  const find = useCallback((id: string | null | undefined) => (id ? (source.cards.find((c) => c.id === id) ?? archive?.find((c) => c.id === id)) : undefined), [source.cards, archive]);

  const goTo = useCallback((key: string | null, keys = false) => {
    takeKeys.current = keys;
    setAt(key);
  }, []);

  const focus = useCallback(() => {
    const { at: key, renames } = now.current;
    if (renames) return; // the menu that opened the topic's name closes, and its field has the keys
    const held = key && root.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    (sheet.current ?? (held || root.current))?.focus({ preventScroll: true });
  }, []);

  const keepUndo = useCallback((back: () => Promise<unknown>) => {
    past.current = [...past.current, back].slice(-undoDepth);
  }, []);

  /** The id that a card has now. */
  const idNow = useCallback((id: string) => {
    let is = id;
    while (renewed.current.has(is)) is = renewed.current.get(is)!;
    return is;
  }, []);

  /** A card that an Undo made anew takes the place of the old one, with the words that this one had. */
  const renew = useCallback(
    async (was: Card, made: Card) => {
      renewed.current.set(was.id, made.id);
      const { yours, agents } = wordsBack(was, made);
      if (Object.keys(yours).length > 0) await core.editCard(made.id, yours);
      if (Object.keys(agents).length > 0) await core.shapeCard(made.id, agents);
    },
    [core],
  );

  const goBack = useCallback(
    async (steps: readonly BackStep[]) => {
      for (const s of steps) {
        const id = idNow(s.card);
        if ("putBack" in s) await putBack(id, true);
        else if ("topic" in s) await renew({ ...s.topic, id }, await planOf(s.topic.topic!, idNow(s.before)));
        else await put(id, s.place.before ? { ...s.place, before: idNow(s.place.before) } : s.place);
      }
    },
    [planOf, put, putBack, idNow, renew],
  );

  const undo = useCallback(() => {
    const back = past.current.pop();
    if (!back) return false;
    setWord(null);
    change({ do: "card", card: null });
    back().catch((e: unknown) => say(`It cannot be undone: ${why(e)}`));
    return true;
  }, [change, say]);

  /**
   * Runs a change of one card after another, says what it did, and keeps how
   * it is taken back. The keys go to the next card in the same place, so that
   * several can be judged in a row; after a click the card keeps them.
   */
  const changeCards = useCallback(
    async (list: readonly Card[], call: (c: Card) => Promise<Card>, text: (now: readonly Card[]) => string, after: { lands?: string; reveals?: boolean; keyOf?: (c: Card) => string; undone?: () => Promise<unknown> } = {}) => {
      if (list.length === 0) return;
      const { state, source } = now.current;
      const ids = list.map((c) => c.id);
      const keys = list.map(after.keyOf ?? ((c) => c.id));
      const next = byKeys.current ? nextTo(ids, source, state, new Date()) : null;
      const ready = inColumn(source, "ready").map((c) => c.id);
      goTo(next ?? keys[0], byKeys.current);
      change({ do: "card", card: null });
      change({ do: "unpick" });
      land([...keys, ...(after.lands ? [after.lands] : [])]);
      const done: Card[] = [];
      let fault = "";
      for (const c of list) {
        try {
          done.push(await call(c));
        } catch (e) {
          fault = `${quoted(c)} stays as it was: ${why(e)}`;
          break;
        }
      }
      const was = list.slice(0, done.length);
      const back = stepsBack(was, done, ready);
      const starts = startsIn(back);
      // Nothing brings back a mark that was refused, nor the close of a card that was put back.
      const undoes = back.length > 0 || !!after.undone;
      if (done.length > 0) {
        keepUndo(async () => {
          if (!undoes) throw new Error(`${quoted(was[0])} stays as it is now.`);
          await goBack(back);
          await after.undone?.();
          const ids = was.map((c) => idNow(c.id));
          goTo(ids[0], byKeys.current);
          land(ids);
          if (starts > 0) say(startedAgain(starts, quoted(was[0])));
        });
        if (after.reveals) change({ do: "reveal", card: done[0] });
      }
      say((fault || text(done)) + undoStarts(starts, was.length), done.length > 0 && undoes);
    },
    [change, goTo, land, say, keepUndo, goBack, idNow, byKeys],
  );

  const cardsOf = useCallback((ids: readonly string[]) => ids.flatMap((id) => now.current.source.cards.filter((c) => c.id === id)), []);

  /** The Operator says yes to what an agent found. */
  const confirm = useCallback(
    (cards: readonly Card[]) => {
      const count = (kind: "duplicate" | "built") => cards.filter((c) => c.mark?.kind === kind).length;
      const found = [count("duplicate") > 0 && plural(count("duplicate"), "duplicate", "duplicates"), count("built") > 0 && `${count("built")} already built`].filter(Boolean).join(", ");
      const text = cards.length === 1 ? `${quoted(cards[0])} is closed. It is in the archive, with your words.` : `${cards.length} cards are closed: ${found}. They are in the archive, with your words.`;
      void changeCards(cards, (c) => core.closeCard(c.id, c.mark!.kind), () => text);
    },
    [core, changeCards],
  );

  const move = useCallback(
    (ids: readonly string[], to: Column, before?: string) => {
      const list = cardsOf(ids).filter((c) => mayGo(c).includes(to));
      const one = list.length === 1;
      switch (to) {
        case "ready":
          return void changeCards(list, (c) => put(c.id, { column: "ready", ...(before === undefined ? {} : { before }) }), () => (one ? `${quoted(list[0])} is Ready: an agent starts it now.` : `${list.length} cards are Ready: an agent starts them now.`));
        case "inbox": {
          const text = one && isTopic(list[0]) ? `${topicAgain(list[0])}: no agent starts it.` : one ? `${quoted(list[0])} is back in Inbox: no agent starts it.` : `${list.length} cards are back in Inbox.`;
          return void changeCards(list, (c) => put(c.id, { column: "inbox" }), () => text, { reveals: !isTopic(list[0]), keyOf: keyInInbox });
        }
        case "done": {
          const marked = list.filter((c) => c.mark);
          if (marked.length > 0) return confirm(marked);
          return void changeCards(list, (c) => core.closeCard(c.id, c.work?.result ? "accepted" : "hand"), () => (one ? `${quoted(list[0])} is done.` : `${list.length} cards are done.`));
        }
      }
    },
    [core, put, cardsOf, changeCards, confirm],
  );

  /** The one place that makes a card of several. */
  const merge = useCallback(
    (ids: readonly string[], plan: boolean) => {
      const list = cardsOf(ids);
      if (mergeWhy(list)) return;
      const starts = readyIn(list);
      const ready = inColumn(now.current.source, "ready").map((c) => c.id);
      join(ids, plan).then(
        (made) => {
          change({ do: "unpick" });
          change({ do: "reveal", card: made });
          goTo(made.id, byKeys.current);
          land([made.id]);
          keepUndo(async () => {
            const parts = await apart(idNow(made.id));
            await goBack(stepsBack(list.map((c) => ({ ...c, id: idNow(c.id) })), parts, ready.map(idNow)));
            goTo(parts[0].id, byKeys.current);
            land(parts.map((c) => c.id));
            if (starts > 0) say(startedAgain(starts, quoted(list.find((c) => c.column === "ready")!)));
          });
          say(`${list.length} cards are one ${plan ? "Plan" : "card"} in Inbox, with every note.${undoStarts(starts, list.length)}`, true);
        },
        (e: unknown) => say(`The ${list.length} cards stay as they were: ${why(e)}`),
      );
    },
    [join, apart, cardsOf, change, goBack, goTo, idNow, land, keepUndo, say, byKeys],
  );

  /** The one place that makes a Plan of a topic: the Operator's yes to all of it. */
  const topicToReady = useCallback(
    (topic: string, before = "") => {
      const { source } = now.current;
      const { later, marked } = topicCards(topic, source.cards);
      const name = `“${source.topics.find((t) => t.id === topic)?.name ?? "The topic"}”`;
      planOf(topic, before).then(
        (made) => {
          goTo(made.id, byKeys.current);
          land([made.id]);
          keepUndo(async () => {
            await put(idNow(made.id), { column: "inbox" });
            goTo(keyInInbox(made), byKeys.current);
            land([topicGroup(topic)]);
          });
          say(`${name} is Ready as one Plan of ${stepsText(partsOf(made).length)}: an agent starts it now.${staysText(later, marked)}`, true);
        },
        (e: unknown) => say(`${name} stays in Inbox: ${why(e)}`),
      );
    },
    [planOf, put, goTo, idNow, land, keepUndo, say, byKeys],
  );

  /** Takes a card apart into the ones that it was made of; a part that was in Ready is there again. */
  const split = useCallback(
    (card: Card) => {
      const ready = inColumn(now.current.source, "ready").map((c) => c.id);
      apart(card.id).then(
        (parts) => {
          change({ do: "card", card: null });
          change({ do: "unpick" });
          change({ do: "reveal", card: parts[0] });
          goTo(parts[0].id, byKeys.current);
          land(parts.map((c) => c.id));
          keepUndo(async () => {
            const made = await join(parts.map((c) => idNow(c.id)), isPlan(card));
            await renew(card, made);
            await goBack(stepsBack([card], [{ ...made, id: card.id }], ready));
            goTo(made.id, byKeys.current);
            land([made.id]);
            if (card.column === "ready") say(startedAgain(1, quoted(card)));
          });
          const starts = readyIn(parts);
          const started = starts > 0 ? ` ${starts === 1 ? "One of them is" : `${starts} of them are`} in Ready again, where an agent starts ${starts === 1 ? "it" : "them"}.` : "";
          say(`${quoted(card)} is ${cardsText(parts.length)} again, each as it was.${started}${undoStarts(card.column === "ready" ? 1 : 0, 1)}`, true);
        },
        (e: unknown) => say(`${quoted(card)} stays one card: ${why(e)}`),
      );
    },
    [join, apart, change, goBack, goTo, idNow, land, keepUndo, renew, say, byKeys],
  );

  const place = useCallback(
    (ids: readonly string[], to: Destination) => {
      const list = cardsOf(ids).filter(mayPlace);
      if (list.length === 0) return;
      const { state } = now.current;
      const group = to.to === "later" ? "later" : to.to && to.to !== "alone" ? topicGroup(to.to) : undefined;
      /** A new topic, or one of that name for the cards that go to the other machines and one for those that stay. */
      const made: Topic[] = [];
      const topicFor = async (c: Card) => {
        if (to.to) return to.to;
        const fits = made.find((t) => takes(t, c));
        if (fits) return fits.id;
        const topic = await core.addTopic(to.name, c.id);
        made.push({ ...topic, of: c.shared ? "shared" : "local" });
        return topic.id;
      };
      const call = async (c: Card) => {
        if (to.to === "later") return put(c.id, { later: true });
        if (to.to === "alone") return put(c.id, { topic: "" });
        return put(c.id, { topic: await topicFor(c) });
      };
      const many = list.length > 1;
      const where = to.to === "alone" ? `on ${many ? "their" : "its"} own` : `in ${to.to === "later" ? "Later" : `“${to.name}”`}`;
      void changeCards(list, call, () => `${many ? `${list.length} cards are` : `${quoted(list[0])} is`} ${where} now. The agent leaves ${many ? "them" : "it"} there.`, {
        ...(group && !isOpen(group, state) ? { lands: group } : {}),
        undone: () => Promise.all(made.map((t) => core.deleteTopic(t.id))),
      });
    },
    [core, put, cardsOf, changeCards],
  );

  const outOfLater = useCallback(
    (cards: readonly Card[]) => {
      const { source } = now.current;
      const topic = source.topics.find((t) => t.id === cards[0]?.topic);
      const text = cards.length > 1 ? `${cardsText(cards.length)} are out of Later.` : `${quoted(cards[0])} is ${topic ? `back in “${topic.name}”` : "out of Later, on its own"}.`;
      void changeCards(cards, (c) => put(c.id, { later: false }), () => text, topic && !isOpen(topicGroup(topic.id), now.current.state) ? { lands: topicGroup(topic.id) } : {});
    },
    [put, changeCards],
  );

  /** One step up or down in Ready. */
  const shift = useCallback(
    (card: Card, by: 1 | -1) => {
      const ready = inColumn(now.current.source, "ready").map((c) => c.id);
      const from = ready.indexOf(card.id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= ready.length) return;
      const before = by < 0 ? ready[to] : (ready[to + 1] ?? "");
      goTo(card.id, byKeys.current);
      put(card.id, { before }).then(
        () => keepUndo(() => put(idNow(card.id), { before: idNow(ready[from + 1] ?? "") })),
        (e: unknown) => say(`${quoted(card)} stays where it is: ${why(e)}`),
      );
    },
    [put, goTo, idNow, keepUndo, say, byKeys],
  );

  const refuseMove = useCallback((card: Card) => say(`${quoted(card)} does not move by hand. ${card.made ? "booster made it from a Task, and it goes with the Task." : fixedWhy(card)}`), [say]);

  const run = useCallback(
    (command: CardCommand, card: Card, at?: Point) => {
      const picked = now.current.state.picked;
      /** A key on a picked card is for all that are picked. */
      const several = picked.includes(card.id) ? picked : [card.id];
      const point = at ?? pointOf(card.id);
      dialog(null);
      if (command !== "session") goTo(card.id, byKeys.current);
      switch (command) {
        case "open":
          return change({ do: "card", card: card.id });
        case "edit":
          return change({ do: "card", card: card.id, mode: "edit" });
        case "sendBack":
          return change({ do: "card", card: card.id, mode: "back" });
        case "other": {
          // One that became a part of another card is read there.
          const other = findCard([...now.current.source.cards, ...(now.current.archive ?? [])], card.mark?.of ?? card.start?.for);
          return other && change({ do: "card", card: other.holder.id });
        }
        case "pick":
          return change({ do: "pick", card: card.id });
        case "ready":
          return move(several, "ready");
        case "inbox":
          return move(several, "inbox");
        case "hand":
        case "accept":
          return move([card.id], "done");
        case "up":
          return shift(card, -1);
        case "down":
          return shift(card, 1);
        case "again":
          return void core.giveCard(card.id).then(
            () => say(startsElsewhere(card) ? `${quoted(card)} starts on this machine now.` : `${quoted(card)} is given again.`),
            (e: unknown) => say(`${quoted(card)} is not given again: ${why(e)}`),
          );
        case "topic":
          return dialog({ kind: "topics", cards: several, ...point });
        case "later":
          return place(several, { to: "later", name: "Later" });
        case "outOfLater":
          return outOfLater(cardsOf(several).filter((c) => c.later));
        case "split":
          return split(card);
        case "confirm":
          return confirm([card]);
        case "refuse":
          return void changeCards([card], (c) => core.refuseMark(c.id), () => `${quoted(card)} stays in Inbox as your note, and no agent marks it again.`, { reveals: true });
        case "putBack":
          return void changeCards([card], (c) => putBack(c.id), () => (isTopic(card) ? `${topicAgain(card)}.` : `${quoted(card)} is back in Inbox.`), { reveals: !isTopic(card), keyOf: keyInInbox });
        case "delete":
          return dialog({ kind: "deleteCard", card: card.id });
        case "send":
          return dialog({ kind: "send", cards: several });
        case "start":
          return dialog({ kind: "new", group: cardsOf(several)[0]?.project ?? card.project, cards: several });
        case "session": {
          const id = card.work?.session ?? startSession(card);
          if (id) return dispatch({ type: "session", id });
          return dialog({ kind: "new", group: card.task?.project ?? card.project, ...(card.work?.checkout ? { dir: card.work.checkout } : {}) });
        }
      }
    },
    [core, change, dialog, dispatch, move, shift, place, outOfLater, split, confirm, changeCards, cardsOf, putBack, goTo, say, byKeys],
  );

  const runGroup = useCallback(
    (command: GroupCommand, g: CardGroup, at?: Point) => {
      const key = rowKey(g.id);
      dialog(null);
      goTo(key, byKeys.current);
      switch (command) {
        case "flip":
          return change({ do: "flip", group: g.id });
        case "ready":
          return topicToReady(g.topic!);
        case "rename":
          return setRenames(g.id);
        case "topic":
          return dialog({ kind: "topics", cards: g.cards.map((c) => c.id), ...(at ?? pointOf(key)) });
        case "later":
          return place(g.cards.map((c) => c.id), { to: "later", name: "Later" });
        case "confirmAll":
          return confirm(g.cards);
        case "sort":
          return void core.sortCards().catch((e: unknown) => say(`Inbox is not sorted: ${why(e)}`));
      }
    },
    [core, change, dialog, place, topicToReady, confirm, goTo, say, byKeys],
  );

  const openMenu = useCallback(
    (of: Card | CardGroup, at?: Point) => {
      const key = "kind" in of ? rowKey(of.id) : of.id;
      goTo(key, byKeys.current);
      const point = at ?? pointOf(key);
      dialog("kind" in of ? { kind: "groupMenu", cardGroup: of.id, ...point } : { kind: "cardMenu", card: of.id, ...point });
    },
    [dialog, goTo, byKeys],
  );
  const askProject = useCallback((card: Card, at: Point) => dialog({ kind: "cardProject", card: card.id, ...at }), [dialog]);

  const letTopicGo = useCallback(
    (t: Topic) =>
      void core.letTopicGo(t).then(
        () => say(`“${t.name}” is on your other machines too, with its cards.`),
        (e: unknown) => say(`“${t.name}” stays on this machine: ${why(e)}`),
      ),
    [core, say],
  );

  const rename = useCallback(
    (name: string | null) => {
      const { renames, source } = now.current;
      const topic = source.topics.find((t) => topicGroup(t.id) === renames);
      setRenames(null);
      if (renames) goTo(rowKey(renames), byKeys.current);
      if (!topic || !name || name === topic.name) return;
      core.renameTopic(topic.id, name).then(
        () => keepUndo(() => core.renameTopic(topic.id, topic.name)),
        (e: unknown) => say(`The topic keeps its name: ${why(e)}`),
      );
    },
    [core, goTo, keepUndo, say, byKeys],
  );

  const edit = useCallback(
    (card: Card, edit: CardEdit) => {
      drafts.delete(card.id);
      if (Object.keys(edit).length === 0) return;
      const was: CardEdit = Object.fromEntries(Object.keys(edit).map((k) => [k, k === "text" ? card.notes[0]?.text : (card[k as "project" | "title" | "goal" | "doneWhen"] ?? "")]));
      asked((yes) => core.editCard(card.id, edit, yes)).then(
        (now) => {
          if (edit.project === card.project) return; // it only went where its Project's cards lie
          keepUndo(async () => {
            const id = idNow(card.id);
            await asked((yes) => core.editCard(id, was, yes));
            // On its way to another Project it can have left its topic.
            if (card.topic && now.topic !== card.topic) await put(id, { topic: card.topic, ...(card.later ? { later: true } : {}) });
          });
        },
        (e: unknown) => {
          const { project: _, ...typed } = edit;
          const kept = Object.keys(typed).length > 0;
          if (kept) drafts.set(card.id, { ...typed, ...drafts.get(card.id) }); // what they typed is there at the next Edit
          say(e instanceof KeptHere ? `${quoted(card)} stays in ${card.project}, on this machine.` : `${quoted(card)} stays as it was: ${why(e)}${kept ? ". Your text is there when you edit it again" : ""}`);
        },
      );
    },
    [core, asked, put, drafts, idNow, keepUndo, say],
  );

  const sendBack = useCallback(
    (card: Card, words: string) => {
      core.sendCardBack(card.id, words, size()).then(
        () => {
          drafts.delete(card.id);
          change({ do: "card", card: null });
          goTo(card.id, byKeys.current);
          land([card.id]);
          say(`${quoted(card)} is In work again, with your words as the next prompt.`);
        },
        (e: unknown) => say(`${quoted(card)} is not sent back: ${why(e)}`),
      );
    },
    [core, drafts, change, goTo, land, say, size, byKeys],
  );

  const remove = useCallback(
    (card: Card) => {
      dialog(null);
      change({ do: "card", card: null });
      core.deleteCard(card.id).then(
        () => {
          readArchive();
          say(`${quoted(card)} is deleted.`);
        },
        (e: unknown) => say(`${quoted(card)} stays: ${why(e)}`),
      );
    },
    [core, dialog, change, readArchive, say],
  );

  const add = useCallback(
    async (note: NewNote) => {
      const card = await core.addCard(note);
      keepUndo(async () => {
        const is = now.current.source.cards.find((c) => c.id === card.id);
        if (is && !beforeWork(is)) throw new Error("its work has begun");
        await core.deleteCard(card.id);
        onTakenBack(note); // its words are nowhere else
      });
      goTo(card.id);
      land([card.id, "new"]);
      if (groupOf(card, now.current.source) === "new" && !isOpen("new", now.current.state)) change({ do: "flip", group: "new" });
      say("Your note is in Inbox.", true);
    },
    [core, keepUndo, goTo, land, change, say, onTakenBack],
  );

  return useMemo(
    () => ({ state, source, archive, readArchive, find, change, run, openMenu, askProject, runGroup, move, merge, topicToReady, place, edit, sendBack, rename, confirm, remove, answerShare, letTopicGo, add, undo, refuseMove, say, word, renames, landed, at, goTo, drafts, root, sheet, takeKeys, focus }),
    [state, source, archive, readArchive, find, change, run, openMenu, askProject, runGroup, move, merge, topicToReady, place, edit, sendBack, rename, confirm, remove, answerShare, letTopicGo, add, undo, refuseMove, say, word, renames, landed, at, goTo, drafts, focus],
  );
}

/** Whether the last command came by a key, and not by the pointer. */
function useLastInput(): MutableRefObject<boolean> {
  const keys = useRef(false);
  useEffect(() => {
    const onKey = () => (keys.current = true);
    const onPointer = () => (keys.current = false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);
  return keys;
}

/** The element of a card or a group's row on the screen: the Board's own before the Cards view's. */
export function onScreen(key: string): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
  return [...all].find((el) => el.offsetParent !== null) ?? null;
}

/** Where a menu or a list drops from for it. */
function pointOf(key: string): Point {
  const r = onScreen(key)?.getBoundingClientRect();
  return r ? { x: r.left + 24, y: r.bottom - 6 } : { x: 24, y: 80 };
}

