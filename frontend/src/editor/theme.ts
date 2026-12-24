/**
 * booster's editor theme, made from tokens.css, so that the window and the
 * editor share one set of values. Amber stays the waiting agent's alone, and
 * magenta marks only the cursor and the focus.
 */

import { cssColor } from "../theme/colors";
import { cssToHex } from "./color";

/** The theme's name, for workbench.colorTheme. */
export const themeName = "booster";

/** A VS Code colour theme, as its JSON file has it. */
export interface Theme {
  name: string;
  type: "dark";
  colors: Record<string, string>;
  tokenColors: { scope: string[]; settings: { foreground?: string; fontStyle?: string } }[];
  semanticHighlighting: boolean;
}

/** Reads a token of tokens.css by its name, without "--": the page gives getComputedStyle. */
export type TokenReader = (name: string) => string;

/** "#rrggbb" with an alpha added. */
function alpha(hex: string, a: number): string {
  return hex.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
}

/**
 * The editor's theme from the page's tokens as they are now: the theme's
 * colours once they are on the page. A colour the editor cannot read, such as
 * "#fff" or hsl(), goes through the page's canvas first.
 */
export function pageTheme(): Theme {
  const style = getComputedStyle(document.documentElement);
  return themeOf((name) => {
    const value = style.getPropertyValue(`--${name}`).trim();
    return cssToHex(value) ? value : cssColor(value, "#000000");
  });
}

/** How the editor takes a new theme; none before its services start. */
let take: ((theme: Theme) => Promise<void>) | null = null;

/** The editor's services say how they take a theme, once they start: the page then needs no import of theirs, which are large. */
export function onTheme(taker: (theme: Theme) => Promise<void>): void {
  take = taker;
}

/** Gives the editor the page's theme as it is now; before it starts, its start reads the page. */
export async function themeEditor(): Promise<void> {
  await take?.(pageTheme());
}

export function themeOf(read: TokenReader): Theme {
  const c = (name: string) => {
    const hex = cssToHex(read(name));
    if (!hex) throw new Error(`the token --${name} is not a colour the editor can take: ${read(name) || "missing"}`);
    return hex;
  };
  const [paper, paper2, paper4, deep] = [c("color-paper"), c("color-paper-2"), c("color-paper-4"), c("color-paper-deep")];
  const none = "#00000000";
  const [ink, ink2, faint, rule, ruleStrong, edge] = [c("color-ink"), c("color-ink-2"), c("color-faint"), c("color-rule"), c("color-rule-strong"), c("color-edge")];
  const [accent, focus, stop, ok, blue, muted] = [c("color-accent"), c("color-focus"), c("color-stop"), c("color-ok"), c("color-git-modified"), c("color-muted")];
  const diff = { add: c("color-diff-add"), del: c("color-diff-del"), addWord: c("color-diff-add-word"), delWord: c("color-diff-del-word") };
  const syn = { keyword: c("syn-keyword"), string: c("syn-string"), func: c("syn-func"), type: c("syn-type"), comment: c("syn-comment"), number: c("syn-number") };
  return {
    name: themeName,
    type: "dark",
    semanticHighlighting: false,
    colors: {
      foreground: ink2,
      focusBorder: focus,
      // The code lies on the well's glass; what stays while the code scrolls under it is solid.
      "editor.background": none,
      "editor.foreground": ink,
      "editorGutter.background": none,
      "editorStickyScroll.background": paper,
      "editorStickyScrollHover.background": paper2,
      "editorLineNumber.foreground": faint,
      "editorLineNumber.activeForeground": ink2,
      "editorCursor.foreground": accent,
      "editor.lineHighlightBackground": alpha(ink, 0.06),
      "editor.lineHighlightBorder": none,
      "editor.selectionBackground": alpha(blue, 0.3),
      "editor.inactiveSelectionBackground": alpha(blue, 0.16),
      "editor.selectionHighlightBackground": alpha(paper4, 0.9),
      "editor.wordHighlightBackground": alpha(paper4, 0.9),
      "editor.wordHighlightStrongBackground": alpha(paper4, 0.9),
      "editor.findMatchBackground": alpha(blue, 0.45),
      "editor.findMatchHighlightBackground": alpha(blue, 0.2),
      "editorBracketMatch.background": alpha(paper4, 0.9),
      "editorBracketMatch.border": ruleStrong,
      "editorIndentGuide.background1": rule,
      "editorIndentGuide.activeBackground1": ruleStrong,
      "editorWhitespace.foreground": rule,
      "editorRuler.foreground": rule,
      "editorOverviewRuler.border": none,
      "editorOverviewRuler.findMatchForeground": alpha(blue, 0.6),
      "editorOverviewRuler.errorForeground": alpha(stop, 0.7),
      "editorError.foreground": stop,
      "editorWidget.background": paper2,
      "editorWidget.border": rule,
      "editorSuggestWidget.background": paper2,
      "editorSuggestWidget.border": rule,
      "editorSuggestWidget.foreground": ink2,
      "editorSuggestWidget.selectedBackground": paper4,
      "editorSuggestWidget.highlightForeground": ink,
      "editorHoverWidget.background": paper2,
      "editorHoverWidget.border": rule,
      // The preview of a definition that has several places.
      "peekView.border": ruleStrong,
      "peekViewTitle.background": paper2,
      "peekViewTitleLabel.foreground": ink,
      "peekViewTitleDescription.foreground": muted,
      "peekViewEditor.background": deep,
      "peekViewEditorGutter.background": deep,
      "peekViewEditorStickyScroll.background": deep,
      "peekViewEditorStickyScrollGutter.background": deep,
      "peekViewEditor.matchHighlightBackground": alpha(blue, 0.3),
      "peekViewEditor.matchHighlightBorder": none,
      "peekViewResult.background": paper2,
      "peekViewResult.fileForeground": ink,
      "peekViewResult.lineForeground": ink2,
      "peekViewResult.matchHighlightBackground": alpha(blue, 0.3),
      "peekViewResult.selectionBackground": paper4,
      "peekViewResult.selectionForeground": ink,
      "badge.background": paper4,
      "badge.foreground": ink2,
      "input.background": deep,
      "input.border": edge,
      "input.foreground": ink,
      "inputOption.activeBorder": focus,
      "minimap.background": none,
      "scrollbar.shadow": none,
      "scrollbarSlider.background": alpha(ruleStrong, 0.6),
      "scrollbarSlider.hoverBackground": alpha(edge, 0.7),
      "scrollbarSlider.activeBackground": edge,
      "widget.shadow": "#00000066",
      // The review: the lines and words that a change adds and removes.
      "diffEditor.insertedLineBackground": diff.add,
      "diffEditor.removedLineBackground": diff.del,
      "diffEditor.insertedTextBackground": diff.addWord,
      "diffEditor.removedTextBackground": diff.delWord,
      // The gutter shows a bar by the code instead (styles/diff.css).
      "diffEditorGutter.insertedLineBackground": none,
      "diffEditorGutter.removedLineBackground": none,
      "diffEditorOverview.insertedForeground": alpha(ok, 0.6),
      "diffEditorOverview.removedForeground": alpha(stop, 0.6),
      "diffEditor.border": rule,
      "diffEditor.diagonalFill": alpha(rule, 0.45),
      "diffEditor.unchangedRegionBackground": alpha(ink, 0.05),
      "diffEditor.unchangedRegionForeground": muted,
      "diffEditor.unchangedRegionShadow": none,
    },
    tokenColors: [
      { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: syn.comment } },
      { scope: ["keyword", "storage", "constant.language", "entity.name.tag", "variable.language"], settings: { foreground: syn.keyword } },
      { scope: ["string", "markup.inline.raw"], settings: { foreground: syn.string } },
      { scope: ["constant.numeric", "constant.character.escape", "constant.other"], settings: { foreground: syn.number } },
      { scope: ["entity.name.function", "support.function", "meta.function-call", "entity.other.attribute-name"], settings: { foreground: syn.func } },
      {
        scope: [
          "entity.name.type", "entity.name.class", "entity.name.namespace", "support.type", "support.class",
          // Go's built-in types, which its grammar files under storage.type.
          "storage.type.numeric", "storage.type.string", "storage.type.boolean", "storage.type.byte", "storage.type.error", "storage.type.rune", "storage.type.uintptr",
        ],
        settings: { foreground: syn.type },
      },
      { scope: ["variable", "meta.object-literal.key", "punctuation"], settings: { foreground: ink } },
      { scope: ["support.type.property-name"], settings: { foreground: syn.type } },
      { scope: ["markup.heading"], settings: { foreground: syn.func, fontStyle: "bold" } },
      { scope: ["markup.bold"], settings: { fontStyle: "bold" } },
      { scope: ["markup.italic"], settings: { fontStyle: "italic" } },
      { scope: ["markup.underline.link"], settings: { foreground: syn.type } },
      { scope: ["invalid"], settings: { foreground: stop } },
    ],
  };
}
