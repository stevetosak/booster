import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { archiveGroup, groupOf, inColumn, isOpen, nextTo, rowKey, takes, topicGroup, type BoardChange, type BoardSource, type BoardState, type CardGroup, type Destination } from "./board";
import { beforeWork, cardsText, fixedWhy, mayGo, mayPlace, quoted, startSession, startsElsewhere } from "./cards";
import type { CardCommand, GroupCommand } from "./cardCommands";
import { stepsBack } from "./cardUndo";
import type { Card, CardEdit, CardPlace, Column, Core, Share, Size, Topic } from "./core";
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

  const readArchive = useCallback(() => void core.archivedCards().then(setArchive, () => setArchive((a) => a ?? [])), [core]);
  // The archive is read while something shows it: its own group, or a duplicate of one of its cards.
  const ofArchive = state.done === archiveGroup || source.cards.some((c) => c.mark?.of && !source.cards.some((x) => x.id === c.mark!.of));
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
    async (list: readonly Card[], call: (c: Card) => Promise<Card>, text: (now: readonly Card[]) => string, after: { lands?: string; reveals?: boolean; undone?: () => Promise<unknown> } = {}) => {
      if (list.length === 0) return;
      const { state, source } = now.current;
      const ids = list.map((c) => c.id);
      const next = byKeys.current ? nextTo(ids, source, state, new Date()) : null;
      const ready = inColumn(source, "ready").map((c) => c.id);
      goTo(next ?? ids[0], byKeys.current);
      change({ do: "card", card: null });
      change({ do: "unpick" });
      land([...ids, ...(after.lands ? [after.lands] : [])]);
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
      if (done.length > 0) {
        const was = list.slice(0, done.length);
        keepUndo(async () => {
          for (const s of stepsBack(was, done, ready)) await ("place" in s ? put(s.card, s.place) : core.putCardBack(s.card, true));
          await after.undone?.();
          goTo(was[0].id, byKeys.current);
          land(was.map((c) => c.id));
        });
        if (after.reveals) change({ do: "reveal", card: done[0] });
      }
      say(fault || text(done), done.length > 0);
    },
    [core, put, change, goTo, land, say, keepUndo, byKeys],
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
        case "inbox":
          return void changeCards(list, (c) => put(c.id, { column: "inbox" }), () => (one ? `${quoted(list[0])} is back in Inbox: no agent starts it.` : `${list.length} cards are back in Inbox.`), { reveals: true });
        case "done": {
          const marked = list.filter((c) => c.mark);
          if (marked.length > 0) return confirm(marked);
          return void changeCards(list, (c) => core.closeCard(c.id, c.work?.result ? "accepted" : "hand"), () => (one ? `${quoted(list[0])} is done.` : `${list.length} cards are done.`));
        }
      }
    },
    [core, put, cardsOf, changeCards, confirm],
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
        () => keepUndo(() => put(card.id, { before: ready[from + 1] ?? "" })),
        (e: unknown) => say(`${quoted(card)} stays where it is: ${why(e)}`),
      );
    },
    [put, goTo, keepUndo, say, byKeys],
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
          const other = card.mark?.of ?? card.start?.for;
          return other && change({ do: "card", card: other });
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
        case "confirm":
          return confirm([card]);
        case "refuse":
          return void changeCards([card], (c) => core.refuseMark(c.id), () => `${quoted(card)} stays in Inbox as your note, and no agent marks it again.`, { reveals: true });
        case "putBack":
          return void changeCards([card], (c) => core.putCardBack(c.id), () => `${quoted(card)} is back in Inbox.`, { reveals: true });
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
    [core, change, dialog, dispatch, move, shift, place, outOfLater, confirm, changeCards, cardsOf, goTo, byKeys],
  );

  const runGroup = useCallback(
    (command: GroupCommand, g: CardGroup, at?: Point) => {
      const key = rowKey(g.id);
      dialog(null);
      goTo(key, byKeys.current);
      switch (command) {
        case "flip":
          return change({ do: "flip", group: g.id });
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
    [core, change, dialog, place, confirm, goTo, say, byKeys],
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
            await asked((yes) => core.editCard(card.id, was, yes));
            // On its way to another Project it can have left its topic.
            if (card.topic && now.topic !== card.topic) await put(card.id, { topic: card.topic, ...(card.later ? { later: true } : {}) });
          });
        },
        (e: unknown) => say(e instanceof KeptHere ? `${quoted(card)} stays in ${card.project}, on this machine.` : `${quoted(card)} stays as it was: ${why(e)}`),
      );
    },
    [core, asked, put, drafts, keepUndo, say],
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
    () => ({ state, source, archive, readArchive, find, change, run, openMenu, askProject, runGroup, move, place, edit, sendBack, rename, confirm, remove, answerShare, add, undo, refuseMove, say, word, renames, landed, at, goTo, drafts, root, sheet, takeKeys, focus }),
    [state, source, archive, readArchive, find, change, run, openMenu, askProject, runGroup, move, place, edit, sendBack, rename, confirm, remove, answerShare, add, undo, refuseMove, say, word, renames, landed, at, goTo, drafts, focus],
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

