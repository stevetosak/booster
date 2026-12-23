import { useCallback, useEffect, useReducer, useRef, useState, type RefObject } from "react";
import type { Feed, FinishedSession } from "./core";
import { askKey, leaveNews, noNews, takeNews, type Asked, type News } from "./islandNews";
import { lightPath } from "./islandPlace";
import { runLight } from "./motion";

/** What the island shows by itself now, and how it leaves. */
export interface IslandNews {
  ask: Asked | null;
  /** How many questions wait behind that one. */
  more: number;
  word: FinishedSession | null;
  leave(): void;
}

interface At {
  feed: Feed | null;
  /** The session on the screen, whose question the Operator sees. */
  shown: string | null;
  /** Something of the Operator's is open in the island or over the window. */
  busy: boolean;
  /** Where the lights run. */
  lights: RefObject<SVGSVGElement>;
  pill: RefObject<HTMLElement>;
}

type Change = { do: "take"; feed: Feed; shown: string | null; busy: boolean; first: boolean } | { do: "leave" };

const change = (n: News, c: Change): News => (c.do === "leave" ? leaveNews(n) : takeNews(n, c.feed, c));

/**
 * The questions and the words that come to the island. The light of a question
 * runs from its row in the tree to the island first, and the island opens at
 * its end; one with no row on the screen opens it at once.
 */
export function useIslandNews({ feed, shown, busy, lights, pill }: At): IslandNews {
  const [news, dispatch] = useReducer(change, noNews);
  const first = useRef(true);
  useEffect(() => {
    if (!feed) return;
    dispatch({ do: "take", feed, shown, busy, first: first.current });
    first.current = false;
  }, [feed, shown, busy]);

  const front: Asked | undefined = news.asks[0];
  const key = front ? askKey(front) : null;
  /** The question whose light has come to the island. */
  const [come, setCome] = useState<string | null>(null);
  const waits = !busy && key !== null && come !== key;
  useEffect(() => {
    if (!waits || !front) return;
    let alive = true;
    void lightOf(front.session, lights.current, pill.current).then(() => alive && setCome(key));
    return () => {
      alive = false;
    };
  }, [waits, key]);

  return {
    ask: !busy && front && come === key ? front : null,
    more: Math.max(0, news.asks.length - 1),
    word: busy || front ? null : (news.words[0] ?? null),
    leave: useCallback(() => dispatch({ do: "leave" }), []),
  };
}

/** Runs the light of a session's question from its row to the island, where the window shows the row. */
async function lightOf(session: string, lights: SVGSVGElement | null, pill: HTMLElement | null): Promise<void> {
  const row = document.querySelector(`.agents-tool [data-card="s:${CSS.escape(session)}"]`);
  const list = row?.closest(".scroll");
  const well = document.querySelector(".well");
  if (!row || !list || !well || !lights || !pill) return;
  const radius = parseFloat(getComputedStyle(well).borderTopLeftRadius) || 0;
  const { x, y, width, height } = well.getBoundingClientRect();
  const d = lightPath(row.getBoundingClientRect(), list.getBoundingClientRect(), { x, y, width, height, radius }, pill.getBoundingClientRect());
  if (d) await runLight(lights, d);
}
