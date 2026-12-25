/**
 * The look that the window had last. The next one starts in it, since the core
 * sends its themes only once the page is there. It is kept without the colour of
 * an Agent, since a window starts on the Board.
 */

import type { Theme } from "../core";
import { store, stored } from "../stored";
import { applyTokens, glassTone, themeTokens, type GlassTone } from "./apply";

const key = "booster.look";

interface Look {
  tokens: [string, string][];
  ground: Theme["ground"];
  tone: GlassTone;
}

export function keepLook(theme: Theme, through: number): void {
  const look: Look = { tokens: themeTokens(theme, null, through), ground: theme.ground, tone: glassTone(theme, null, through) };
  store(key, JSON.stringify(look));
}

/** Puts the last look on root and gives the tone of its glass; a first window gets that of tokens.css. */
export function showLastLook(root: HTMLElement): GlassTone {
  const look = lastLook();
  applyTokens(root, look?.tokens ?? [], look?.ground ?? "dark");
  return look?.tone ?? glassTone(null);
}

/** None when nothing is kept yet, or something that another booster kept in a form of its own. */
function lastLook(): Look | null {
  try {
    const { tokens, ground, tone }: Partial<Look> = JSON.parse(stored(key));
    return Array.isArray(tokens) && ground && tone ? { tokens, ground, tone } : null;
  } catch {
    return null;
  }
}
