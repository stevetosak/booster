import { ArrowRight, CircleAlert, Combine, Folder, Hourglass, ListChecks, Search, SendHorizontal, SquarePlus, X } from "lucide-react";
import { useCallback, useMemo, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { archiveGroup, chips, doneGroups, inboxGroups, isOpen, rowKey, shelfGroup, stopsOf, type CardGroup } from "./board";
import { beside, isArrow, type Arrow, type Box } from "./boardNav";
import { Chips, DoneColumn, InboxColumn, PlainColumn, type BoardOf } from "./BoardParts";
import { asksMenu, asksMove, cardKey, groupKey, groupMenu, type CardCommand, type GroupCommand } from "./cardCommands";
import { CardGlance } from "./CardSheet";
import { cardsText, mayPlace } from "./cards";
import { useNow } from "./clock";
import type { Session } from "./core";
import { mergeWhy } from "./joined";
import { takeKey } from "./input";
import { hasClickModifier, keyOf } from "./keys";
import { plural } from "./overview";
import type { Point } from "./popup";
import { onScreen, type BoardWays } from "./useBoard";
import { useCardDrag } from "./useCardDrag";
import { useHoverCard } from "./useHoverCard";

interface Props {
  board: BoardWays;
  sessions: readonly Session[];
  home: string;
  /** A dialog or a menu is over the Board, so no card shows itself on hover. */
  covered: boolean;
  onNew(): void;
  onProjects(projects: readonly string[], at: Point): void;
  onProblems(at: Point): void;
}

/** How often the ages on the cards are read again, in ms: they count minutes. */
export const ageEvery = 30_000;

/** The cards and the rows that the arrows go between. */
const stops = "[data-key]";

/**
 * The Board: the Operator's notes as cards, in the columns Inbox, Ready, In
 * work, For you and Done. Its tiles carry what they are in data attributes,
 * and the handlers are here: a click or Enter opens a card, a drag, the menu
 * and the keys move one.
 */
export function BoardPage({ board, sessions, home, covered, onNew, onProjects, onProblems }: Props) {
  const { state, source, root } = board;
  const now = useNow(ageEvery);
  const drag = useCardDrag(board);
  const hover = useHoverCard(root);
  const glance = useRef<HTMLElement>(null);
  const cards = useMemo(() => [...source.cards, ...(board.archive ?? [])], [source.cards, board.archive]);
  // The Tab key comes to the card or the row that had the keys last, or to the first one.
  const stopsNow = stopsOf(source, state, board.archive, now);
  const stop = board.at && stopsNow.includes(board.at) ? board.at : stopsNow[0];
  const of: BoardOf = { board, cards, sessions, home, now, project: state.project, picked: state.picked, open: state.open, landed: board.landed, at: stop };

  const groupAt = useCallback((id: string): CardGroup | undefined => [...inboxGroups(source, state, new Date()), ...doneGroups(source, state, new Date())].find((g) => g.id === id), [source, state]);

  const flip = (id: string) => {
    if (id.startsWith(shelfGroup(""))) return board.change({ do: "shelf", project: id.slice(shelfGroup("").length) });
    const g = groupAt(id);
    if (g) board.runGroup("flip", g);
    else if (id === archiveGroup) board.change({ do: "flip", group: id });
  };

  const onClick = (ev: MouseEvent) => {
    if (drag.justEnded()) return;
    const t = ev.target as Element;
    const key = t.closest<HTMLElement>("[data-key]");
    const command = t.closest<HTMLElement>("[data-do]")?.dataset.do;
    if (!key || t.closest("input")) return;
    hover.close();
    const card = board.find(key.dataset.card);
    if (card) {
      if (command) return board.run(command as CardCommand, card);
      board.goTo(card.id);
      if (hasClickModifier(ev)) return board.run("pick", card);
      return state.open === card.id ? board.change({ do: "card", card: null }) : board.run("open", card);
    }
    const id = key.dataset.group!;
    const g = groupAt(id);
    if (command && g) return board.runGroup(command as GroupCommand, g);
    board.goTo(rowKey(id));
    flip(id);
  };

  const onContextMenu = (ev: MouseEvent) => {
    const t = ev.target as Element;
    if (t.closest("input")) return;
    ev.preventDefault();
    const key = t.closest<HTMLElement>("[data-key]");
    if (!key) return;
    hover.close();
    const of = board.find(key.dataset.card) ?? groupAt(key.dataset.group ?? "");
    if (of) board.openMenu(of, { x: ev.clientX, y: ev.clientY });
  };

  /** The keys go to the next card or row in a direction. */
  const step = (from: HTMLElement | null, key: Arrow): HTMLElement | null => {
    const all = [...(root.current?.querySelectorAll<HTMLElement>(stops) ?? [])];
    if (!from) return all[0] ?? null;
    const box = (el: HTMLElement): Box => el.getBoundingClientRect();
    return beside(box(from), all.filter((el) => el !== from).map((el) => ({ el, box: box(el) })), key)?.el ?? null;
  };
  const goTo = (el: HTMLElement | null) => {
    if (!el) return;
    board.goTo(el.dataset.key!);
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    const t = ev.target as HTMLElement;
    if (t instanceof HTMLInputElement) {
      if (!t.closest(".board-filter")) return;
      if (ev.key === "ArrowDown") {
        takeKey(ev);
        goTo(step(null, "ArrowDown"));
      } else if (ev.key === "Escape") {
        takeKey(ev);
        if (state.query) board.change({ do: "narrow", query: "" });
        else board.focus();
      }
      return;
    }
    if (ev.key === "Escape" && state.picked.length > 0) {
      takeKey(ev);
      return board.change({ do: "unpick" });
    }
    const el = t.closest<HTMLElement>("[data-key]");
    if (!el && t !== root.current) return; // a button of the line above or below
    if (isArrow(ev.key) && !ev.altKey && !ev.ctrlKey && !ev.shiftKey) {
      takeKey(ev);
      return goTo(step(el ?? (board.at ? onScreen(board.at) : null), ev.key));
    }
    if (!el) return;
    const card = board.find(el.dataset.card);
    const g = card ? undefined : groupAt(el.dataset.group ?? "");
    if (asksMenu(ev)) {
      takeKey(ev);
      hover.close();
      return (card ?? g) && board.openMenu((card ?? g)!);
    }
    if (card) {
      const command = cardKey(ev, card);
      if (command) {
        takeKey(ev);
        hover.close();
        board.run(command, card);
      } else if (asksMove(ev)) {
        takeKey(ev);
        if (card.column === "work" || card.work?.question) board.refuseMove(card);
      }
      return;
    }
    if (!g) {
      if ((ev.key === "Enter" || ev.key === " ") && el.dataset.group) {
        takeKey(ev);
        flip(el.dataset.group);
      }
      return;
    }
    const command = groupKey(ev, g);
    if (!command || !groupMenu(g, isOpen(g.id, state)).some((o) => o.command === command)) return;
    takeKey(ev);
    board.runGroup(command, g);
  };

  const { all, each } = useMemo(() => chips(source), [source]);
  const shown = hover.at && !state.open && !covered ? board.find(hover.at.key) : undefined;
  return (
    <section
      className="board-place"
      aria-label="The Board"
      ref={root}
      tabIndex={-1}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
      {...drag.handlers}
      onPointerOver={hover.handlers.onPointerOver}
      onPointerLeave={hover.handlers.onPointerLeave}
      onFocus={hover.handlers.onFocus}
      onBlur={hover.handlers.onBlur}
      onPointerDown={(ev) => {
        hover.close();
        drag.handlers.onPointerDown(ev);
      }}
    >
      <div className="board-bar">
        <label className="filter board-filter">
          <Search />
          <span className="visually-hidden">Filter the cards</span>
          <input type="text" value={state.query} placeholder="Type to filter the cards" autoComplete="off" spellCheck={false} onChange={(ev) => board.change({ do: "narrow", query: ev.target.value })} />
        </label>
        <Chips all={all} each={each} project={state.project} onChoose={(project) => board.change({ do: "narrow", project })} onRest={onProjects} />
        {source.problems.length > 0 && (
          <button
            className="icon-btn board-trouble"
            type="button"
            title={`${plural(source.problems.length, "thing", "things")} to know of where the cards lie`}
            aria-haspopup="dialog"
            onClick={(ev) => {
              const r = ev.currentTarget.getBoundingClientRect();
              onProblems({ x: r.left, y: r.bottom + 4 });
            }}
          >
            <CircleAlert />
            <span className="visually-hidden">Where the cards lie</span>
          </button>
        )}
      </div>
      <div className="board-area">
        <div className="board-cols">
          <InboxColumn of={of} onNew={onNew} />
          <div className="board-rest">
            <PlainColumn id="ready" of={of} />
            <PlainColumn id="work" of={of} />
            <PlainColumn id="you" of={of} />
            <DoneColumn of={of} />
          </div>
        </div>
      </div>
      {state.picked.length > 0 && <PickBar board={board} />}
      {shown && <CardGlance card={shown} source={source} cards={cards} sessions={sessions} home={home} now={now} beside={() => onScreen(shown.id)} sheet={glance} />}
    </section>
  );
}

/** What the Operator can do with the picked cards together. */
function PickBar({ board }: { board: BoardWays }) {
  const { picked } = board.state;
  const cards = picked.flatMap((id) => board.find(id) ?? []);
  const [first] = cards;
  if (!first) return null;
  const marked = cards.every((c) => c.mark);
  const places = cards.every(mayPlace);
  const why = mergeWhy(cards);
  /** Where the cards cannot become one the button stays, with the reason for a hand and for a screen reader. */
  const join = (plan: boolean, title: string) => ({
    type: "button" as const,
    title: why || title,
    "aria-disabled": why ? true : undefined,
    "aria-describedby": why ? "board-why" : undefined,
    onClick: () => !why && board.merge(picked, plan),
  });
  return (
    <div className="board-picked" role="toolbar" aria-label="The picked cards">
      <strong role="status">{cardsText(cards.length)} picked</strong>
      {marked ? (
        <button className="btn" type="button" title="Yes to each: they go to the archive, with your words" onClick={() => board.confirm(cards)}>
          Close them
        </button>
      ) : (
        <>
          <button className="btn primary" {...join(false, "Every note stays, and an agent gives the card one title and goal")}>
            <Combine />
            Merge into one card
          </button>
          <button className="btn" {...join(true, "One card; an agent writes the Plan and its steps")}>
            <ListChecks />
            Make one Plan
          </button>
          {places && (
            <button className="btn" type="button" title="They stand together in Inbox (T)" onClick={(ev) => board.run("topic", first, pointAbove(ev.currentTarget))}>
              <Folder />
              Move to a topic
            </button>
          )}
          {cards.some((c) => c.column === "inbox") && (
            <button className="btn" type="button" title={`Your yes to them: an agent starts them now (${keyOf("moveRight")})`} onClick={() => board.move(picked, "ready")}>
              <ArrowRight />
              Move to Ready
            </button>
          )}
          {places && (
            <button className="btn" type="button" title="Not for now: they go to the foot of Inbox (L)" onClick={() => board.run("later", first)}>
              <Hourglass />
              Later
            </button>
          )}
          <button className="btn board-short" type="button" aria-label="Send to a session…" title="Send to a session: an agent that runs gets them as one prompt" onClick={() => board.run("send", first)}>
            <SendHorizontal />
            <span>Send to a session…</span>
          </button>
          <button className="btn board-short" type="button" aria-label="New session with them…" title="New session with them: a new agent gets them as its first prompt" onClick={() => board.run("start", first)}>
            <SquarePlus />
            <span>New session with them…</span>
          </button>
          {why && (
            <span className="board-why" id="board-why">
              {why}
            </span>
          )}
        </>
      )}
      <button className="btn" type="button" title="Esc" onClick={() => board.change({ do: "unpick" })}>
        <X />
        Clear
      </button>
    </div>
  );
}

const pointAbove = (el: HTMLElement): Point => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top - 8 };
};
