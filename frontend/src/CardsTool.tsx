import { ChevronRight, Combine, Copy, Inbox, ListChecks, PackageCheck, Plus, SquareKanban } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { inboxGroups, inColumn, noFilter, type BoardSource, type CardGroup } from "./board";
import { ageEvery } from "./BoardPage";
import { columnTitle, doingOf, isRaw, movedAt, movedOnADay, nameOf, sessionOf } from "./cards";
import { asksMenu } from "./cardCommands";
import { CardGlance } from "./CardSheet";
import { useNow } from "./clock";
import type { Card, Session } from "./core";
import { takeKey } from "./input";
import { isPlan, joinedText, progressText } from "./joined";
import { keyOf } from "./keys";
import { ageText } from "./overview";
import { ProjectMark } from "./ProjectMark";
import { ViewFrame, type FrameOf } from "./Slots";
import { StateMark } from "./StateMark";
import { onScreen, type BoardWays } from "./useBoard";
import { useHoverCard } from "./useHoverCard";

interface Props {
  frame: FrameOf;
  board: BoardWays;
  /** The Project on the screen, whose cards it shows; "" for every Project's. */
  project: string;
  sessions: readonly Session[];
  /** The session on the screen, whose card is marked. */
  shown: string | null;
  home: string;
  covered: boolean;
  onNew(): void;
  onBoard(): void;
}

/** The Cards view: the Board's cards of the Project on the screen in one list, what waits for the Operator first. Inbox has its groups here too. */
export function CardsTool({ frame, board, project, sessions, shown, home, covered, onNew, onBoard }: Props) {
  const now = useNow(ageEvery);
  const root = useRef<HTMLDivElement>(null);
  const glance = useRef<HTMLElement>(null);
  const hover = useHoverCard(root);
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const { state, find } = board;
  const source: BoardSource = board.source;
  const filter = { ...noFilter, project };
  const line = (c: Card, i: number) => <Line key={c.id} card={c} turn={i + 1} owner={!project} session={sessionOf(c, sessions)} here={!!shown && c.work?.session === shown} open={state.open === c.id} home={home} now={now} />;
  const groupLine = (g: CardGroup) =>
    g.kind === "alone" ? (
      line(g.cards[0], 0)
    ) : (
      <div key={g.id}>
        <button className={unfolded === g.id ? "cards-line of-group unfolded" : "cards-line of-group"} type="button" data-fold={g.id} aria-expanded={unfolded === g.id} title={g.about}>
          <ChevronRight />
          <span className="t">{g.name}</span>
          <span className="board-age">{g.cards.length}</span>
        </button>
        {unfolded === g.id && <div className="cards-under">{g.cards.map(line)}</div>}
      </div>
    );
  const sections = (["you", "work", "ready", "inbox"] as const).map((id) => ({ id, cards: inColumn(source, id, filter) })).filter((s) => s.cards.length > 0);

  const onClick = (ev: MouseEvent) => {
    const el = (ev.target as Element).closest<HTMLElement>("[data-fold], [data-card]");
    if (!el) return;
    hover.close();
    if (el.dataset.fold) return setUnfolded((id) => (id === el.dataset.fold ? null : el.dataset.fold!));
    const card = find(el.dataset.card);
    if (!card) return;
    if (state.open === card.id) return board.change({ do: "card", card: null });
    board.run("open", card);
  };
  const onContextMenu = (ev: MouseEvent) => {
    ev.preventDefault();
    const card = find((ev.target as Element).closest<HTMLElement>("[data-card]")?.dataset.card);
    hover.close();
    if (card) board.openMenu(card, { x: ev.clientX, y: ev.clientY });
  };
  const onKeyDown = (ev: KeyboardEvent) => {
    const el = (ev.target as Element).closest<HTMLElement>("button");
    if (!el) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      const all = [...root.current!.querySelectorAll<HTMLElement>(".cards-line")];
      takeKey(ev);
      return all[all.indexOf(el) + (ev.key === "ArrowDown" ? 1 : -1)]?.focus();
    }
    const card = asksMenu(ev) && find(el.dataset.card);
    if (!card) return;
    takeKey(ev);
    hover.close();
    board.openMenu(card);
  };

  const over = hover.at && !state.open && !covered ? find(hover.at.key) : undefined;
  return (
    <ViewFrame
      view="cards"
      frame={frame}
      className="cards-tool"
      of={project || "every Project"}
      acts={
        <>
          <button className="icon-btn" type="button" title={`Write a note (${keyOf("note")})`} onClick={onNew}>
            <Plus />
            <span className="visually-hidden">Write a note</span>
          </button>
          <button className="icon-btn" type="button" title={`Open the Board (${keyOf("board")})`} onClick={onBoard}>
            <SquareKanban />
            <span className="visually-hidden">Open the Board</span>
          </button>
        </>
      }
    >
      <div className="scroll" ref={root} onClick={onClick} onContextMenu={onContextMenu} onKeyDown={onKeyDown} {...hover.handlers}>
        {sections.length === 0 && (
          <div className="empty-state">
            <strong>{project ? `No cards of ${project}.` : "No cards yet."}</strong>
            <span>{keyOf("note")} writes a note from anywhere. It becomes a card in Inbox.</span>
          </div>
        )}
        {sections.map((s) => (
          <section key={s.id} aria-label={columnTitle(s.id)}>
            <h3>
              {columnTitle(s.id)} <span className="n">{s.cards.length}</span>
            </h3>
            {s.id === "inbox" ? inboxGroups(source, filter, now).map(groupLine) : s.cards.map(line)}
          </section>
        ))}
        {over && <CardGlance card={over} source={source} cards={source.cards} sessions={sessions} home={home} now={now} beside={() => onScreen(over.id)} sheet={glance} />}
      </div>
    </ViewFrame>
  );
}

/** One card on one line: where it stands, its name, what an agent found, whose it is, and its age. */
function Line({ card, turn, owner, session, here, open, home, now }: { card: Card; turn: number; owner: boolean; session: Session | undefined; here: boolean; open: boolean; home: string; now: Date }) {
  const age = card.column === "ready" ? "" : card.column === "work" ? doingOf(card, session, home, now).age : ageText(movedAt(card), now, movedOnADay(card));
  return (
    <button className={["cards-line", isRaw(card) && "raw", open && "open"].filter(Boolean).join(" ")} type="button" data-key={card.id} data-card={card.id} aria-current={here || undefined} title={[joinedText(card), progressText(card)].filter(Boolean).join(", ") || undefined}>
      {card.column !== "inbox" && (
        <span className="lead">
          {card.work?.question ? <StateMark state="waiting" bare /> : card.work?.result ? <Inbox /> : card.column === "work" ? <StateMark state={doingOf(card, session, home, now).state} bare /> : turn}
        </span>
      )}
      <span className="t">{nameOf(card)}</span>
      {card.joined && (isPlan(card) ? <ListChecks /> : <Combine />)}
      {card.mark && (card.mark.kind === "built" ? <PackageCheck /> : <Copy />)}
      {owner && <ProjectMark project={card.project} named />}
      {age && <span className="board-age">{age}</span>}
    </button>
  );
}
