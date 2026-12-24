import { Component, type RefObject } from "react";
import type { Card } from "./core";
import type { Box } from "./islandPlace";
import { glideIn, isCalm, shrinkAway } from "./motion";

/** The cards that went to another column, by their ids. */
export function movedCards(was: readonly Card[], now: readonly Card[]): string[] {
  const columns = new Map(was.map((c) => [c.id, c.column]));
  return now.filter((c) => columns.has(c.id) && columns.get(c.id) !== c.column).map((c) => c.id);
}

/** More at once are no movement that an eye can follow, as after a lost connection. */
const most = 4;

/** Where the hand let go of cards, and when, in ms of the page's clock. */
export interface LetGo {
  ids: readonly string[];
  box: Box;
  at: number;
}

/** How long after it the cards still come from there, in ms: later they go by themselves. */
const letGoCounts = 2000;

/** Where a card starts on its way. */
interface Start {
  id: string;
  box: Box;
}

interface Props {
  cards: readonly Card[];
  root: RefObject<HTMLElement>;
  /** The last drag's. */
  letGo: RefObject<LetGo | null>;
  /** Something covers the Board, so nothing moves. */
  covered: boolean;
}

/**
 * Lets a card that goes to another column glide there, as when its agent asks:
 * the place that it had closes, and the one that it gets opens. It is a class,
 * since only a class hears of a change before the page has it, while the card
 * still stands in its old place.
 */
export class CardGlide extends Component<Props, object, Start[] | null> {
  getSnapshotBeforeUpdate(was: Props): Start[] | null {
    const { cards, root, letGo, covered } = this.props;
    if (was.cards === cards || covered || isCalm() || !root.current || isStacked(root.current)) return null;
    const ids = movedCards(was.cards, cards);
    if (ids.length > most) return null;
    const hand = letGo.current && performance.now() - letGo.current.at < letGoCounts ? letGo.current : null;
    return ids.flatMap((id) => {
      const tile = tileOf(root.current!, id);
      if (!tile || !isSeen(tile)) return [];
      const box = hand?.ids.includes(id) ? hand.box : tile.getBoundingClientRect();
      shrinkAway(tile);
      return [{ id, box }];
    });
  }

  componentDidUpdate(_was: Props, _state: object, starts: Start[] | null): void {
    const root = this.props.root.current;
    if (!root || !starts) return;
    for (const { id, box } of starts) {
      const tile = tileOf(root, id);
      if (tile && isSeen(tile)) glideIn(tile, box, root);
    }
  }

  render() {
    return null;
  }
}

const tileOf = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`);

/** Some of it is in the part of its list that is on the screen. */
function isSeen(tile: HTMLElement): boolean {
  const list = tile.closest(".board-list")!.getBoundingClientRect();
  const { top, bottom } = tile.getBoundingClientRect();
  return bottom > list.top && top < list.bottom;
}

/** In a narrow window the columns stand under each other in one list, and a place that closes moves the one that opens. */
const isStacked = (root: HTMLElement) => getComputedStyle(root.querySelector(".board-rest")!).display !== "grid";
