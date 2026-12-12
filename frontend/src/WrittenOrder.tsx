import { ChevronDown, ListOrdered } from "lucide-react";
import { keepFocus } from "./input";
import { tabTitle } from "./model";
import type { Point } from "./popup";
import { filesText, type Order } from "./written";

/** The agents' writes as Files and Changes both show them. */
export interface Writes {
  /** The path of the file that an agent wrote last in the checkout. */
  last?: string;
  /** Written order is on. */
  ordered: boolean;
  /** The order; null while it is off, and until the core sent the files. */
  order: Order | null;
  onOrdered(): void;
  /** Opens the list of the sessions that wrote here, at a point. */
  onSessions(at: Point): void;
}

/** The switch of Written order in a view's header. */
export function OrderButton({ writes }: { writes: Writes }) {
  return (
    <button className="icon-btn" type="button" title="Written order: number the files a session wrote" aria-pressed={writes.ordered} onClick={writes.onOrdered}>
      <ListOrdered />
      <span className="visually-hidden">Written order</span>
    </button>
  );
}

/** The button of the bar, which also the key way to the list finds. */
export const orderSessionClass = "order-session";

/** The bar over the list: whose files have the numbers, and the way to another session. */
export function OrderBar({ writes }: { writes: Writes }) {
  const { order, onSessions } = writes;
  if (!order) return null;
  if (!order.session) return <div className="order-bar">No agent wrote a file here yet.</div>;
  return (
    <div className="order-bar" onMouseDown={keepFocus}>
      Order of{" "}
      <button
        className={orderSessionClass}
        type="button"
        title="The session whose writes are numbered"
        aria-haspopup="menu"
        onClick={(ev) => {
          const r = ev.currentTarget.getBoundingClientRect();
          onSessions({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{tabTitle(order.session)}</span>
        <ChevronDown />
      </button>{" "}
      <span className="count">{filesText(order.numbers.size)}, 1 the first</span>
    </div>
  );
}

/** The mark of the file that an agent wrote last. */
export function WrittenMark({ writes, path }: { writes: Writes; path: string }) {
  if (writes.last !== path) return null;
  return <span className="wmark" role="img" aria-label="An agent wrote this file last" title="An agent wrote this file last" />;
}
