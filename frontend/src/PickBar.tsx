import { ArrowRight, Combine, Folder, Hourglass, ListChecks, SendHorizontal, SquarePlus, X } from "lucide-react";
import { cardsText, mayPlace } from "./cards";
import { mergeWhy } from "./joined";
import { keyOf } from "./keys";
import type { Point } from "./popup";
import type { BoardWays } from "./useBoard";

/** What the Operator can do with the picked cards together: a small island at the foot of the Board, which is not there while none is picked. */
export function PickBar({ board }: { board: BoardWays }) {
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
    <div className="foot-island board-picked" role="toolbar" aria-label="The picked cards">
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
              Defer
            </button>
          )}
          <button className="icon-btn" type="button" title="Send to a session: an agent that runs gets them as one prompt" onClick={() => board.run("send", first)}>
            <SendHorizontal />
            <span className="visually-hidden">Send to a session…</span>
          </button>
          <button className="icon-btn" type="button" title="New session with them: a new agent gets them as its first prompt" onClick={() => board.run("start", first)}>
            <SquarePlus />
            <span className="visually-hidden">New session with them…</span>
          </button>
        </>
      )}
      <button className="icon-btn" type="button" title="Pick none (Esc)" onClick={() => board.change({ do: "unpick" })}>
        <X />
        <span className="visually-hidden">Pick none</span>
      </button>
      {!marked && why && (
        <span className="board-why" id="board-why">
          {why}
        </span>
      )}
    </div>
  );
}

const pointAbove = (el: HTMLElement): Point => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top - 8 };
};
