/**
 * A theme on the page: its colours as the tokens of tokens.css, which every
 * style reads, so the window changes with no other code. tokens.css holds
 * Deep water, which the first window of all shows before the core sends the
 * themes; a later one begins with the look of the last (lastLook.ts).
 */

import type { Theme } from "../core";
import { turned } from "./oklch";

/** The theme every chain ends at, and the one in use when the settings name an unknown theme. */
export const baseTheme = "deep-water";

/** How much of what lies behind the window shows through it unless the settings say so, from 0 to 1 (Standard in internal/glass). */
export const standardThrough = 0.5;

/**
 * A theme's tokens: --color-<role> for the well, --glass-<role> for what lies
 * on the glass and --syn-<name> for the code. hue is the colour of the Agent
 * on the screen, which some themes give to the glass, null for none; through
 * is how much shows through, from 0 to 1.
 */
export function themeTokens(theme: Theme, hue: number | null = null, through = standardThrough): [string, string][] {
  const named = (prefix: string, colours: Record<string, string>) => Object.entries(colours).map(([name, value]): [string, string] => [`--${prefix}-${name}`, value]);
  const agent = hue === null ? {} : Object.fromEntries(Object.entries(theme.agent ?? {}).map(([role, value]) => [role, turned(value, hue)]));
  const glass = { ...theme.glass, ...agent };
  if (glass.well) glass.well = wellOf(theme, through);
  return [...named("color", theme.colors), ...named("glass", glass), ...named("syn", theme.syntax)];
}

/**
 * The well of a theme for how much shows through: solid at 0, the theme's own
 * at the standard, and with two thirds of its smoke at 1. In a light theme it
 * gets no clearer than its own, since the bright glass under it would make it
 * grey. internal/theme holds the words on each of them readable.
 */
function wellOf({ glass: { well }, colors, ground }: Theme, through: number): string {
  const more = through / standardThrough - 1;
  if (more < 0) return `color-mix(in oklab, ${well} ${percent(1 + more)}, ${colors["paper-deep"]})`;
  if (more === 0 || ground === "light") return well;
  return `color-mix(in oklab, ${well} ${percent(1 - more / 3)}, transparent)`;
}

const percent = (part: number) => `${Math.round(1000 * part) / 10}%`;

/** What the window needs of a theme for its glass. */
export interface GlassTone {
  light: boolean;
  /** The glass' own colour, as CSS; its alpha is its strength. */
  tint: string;
  /** How much of what lies behind shows through, from 0 to 1. */
  through: number;
}

/** The tone of a theme's glass, with the colour of the Agent on the screen; before the first theme that of tokens.css. */
export function glassTone(theme: Theme | null, hue: number | null = null, through = standardThrough): GlassTone {
  const tint = theme ? Object.fromEntries(themeTokens(theme, hue))["--glass-tint"] : getComputedStyle(document.documentElement).getPropertyValue("--glass-tint");
  return { light: theme?.ground === "light", tint, through };
}

/** The theme the settings name; Deep water when it is no theme or one with a fault; null before the core sent any. */
export function chosenTheme(themes: readonly Theme[], id: string): Theme | null {
  return themes.find((t) => t.id === id) ?? themes.find((t) => t.id === baseTheme) ?? null;
}

const applied = new WeakMap<HTMLElement, Map<string, string>>();

/** Puts tokens on root in place of the last ones, and touches only what differs. */
export function applyTokens(root: HTMLElement, all: [string, string][], ground: Theme["ground"]): void {
  const tokens = new Map(all);
  const last = applied.get(root) ?? new Map<string, string>();
  for (const name of last.keys()) if (!tokens.has(name)) root.style.removeProperty(name);
  for (const [name, value] of tokens) if (last.get(name) !== value) root.style.setProperty(name, value);
  root.dataset.ground = ground;
  applied.set(root, tokens);
}

/** Puts a theme on root in place of the last one. */
export function applyTheme(root: HTMLElement, theme: Theme, hue: number | null = null, through = standardThrough): void {
  applyTokens(root, themeTokens(theme, hue, through), theme.ground);
}
