/**
 * A theme on the page: its colours as the tokens of tokens.css, which every
 * style reads, so the window changes with no other code. tokens.css holds
 * tosak Dark, which the page shows before the core sends the themes.
 */

import type { Theme } from "../core";

/** The theme every chain ends at, and the one in use when the settings name an unknown theme. */
export const baseTheme = "tosak-dark";

/** A theme's tokens: --color-<role> for the window's colours, --syn-<name> for the code's. */
export function themeTokens(theme: Theme): [string, string][] {
  return [
    ...Object.entries(theme.colors).map(([role, value]): [string, string] => [`--color-${role}`, value]),
    ...Object.entries(theme.syntax).map(([name, value]): [string, string] => [`--syn-${name}`, value]),
  ];
}

/** The theme the settings name; tosak Dark when it is no theme or one with a fault; null before the core sent any. */
export function chosenTheme(themes: readonly Theme[], id: string): Theme | null {
  return themes.find((t) => t.id === id) ?? themes.find((t) => t.id === baseTheme) ?? null;
}

const applied = new WeakMap<HTMLElement, string[]>();

/** Puts a theme's tokens on root in place of the last theme's; null leaves tokens.css's. */
export function applyTheme(root: HTMLElement, theme: Theme | null): void {
  for (const name of applied.get(root) ?? []) root.style.removeProperty(name);
  const tokens = theme ? themeTokens(theme) : [];
  for (const [name, value] of tokens) root.style.setProperty(name, value);
  applied.set(root, tokens.map(([name]) => name));
}
