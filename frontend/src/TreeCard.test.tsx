import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Core } from "./core";
import { finished, node, session } from "./fixtures";
import { WindowFrame } from "./frame";
import { TreeCard } from "./TreeCard";
import type { CardOf } from "./treeCards";
import { GlassOfWindow } from "./useGlass";
import { WindowGlass } from "./windowGlass";

const html = (of: CardOf, glass = new WindowGlass(new WindowFrame(), async () => "")) =>
  renderToStaticMarkup(
    <GlassOfWindow.Provider value={glass}>
      <TreeCard id="c" of={of} at={{} as HTMLElement} core={{} as Core} home="/home/me" />
    </GlassOfWindow.Provider>,
  );
const since = new Date(Date.now() - 6 * 60_000).toISOString();

test("the card has what the work is for, then where it stands, with the mark of its state and its age", () => {
  const s = { ...session("s:waiting"), status: { state: "waiting" as const, since }, brief: { task: "Draw the <harbor>", status: "Asks which pier is the first", at: since } };
  const h = html({ row: { session: s, node: node("s"), end: "", done: false } });
  expect(h).toMatch(/^<div class="tree-card of-glass on-glass waiting" id="c" role="tooltip"><p>Draw the &lt;harbor&gt;<\/p><div><span class="state waiting"[^]*<p>Asks which pier is the first<i> · 6 min<\/i><\/p><\/div><\/div>$/);
});

test("the card of finished work has the check of its row", () => {
  const f = finished("w@harbor");
  expect(html({ row: { session: f, node: node("w"), end: "", done: false, finished: f } })).toMatch(/^<div class="tree-card of-glass on-glass finished"[^]*<div><span class="gdone"/);
});

test("the card is not seen before it has the glass of the window: it would show another ground first", async () => {
  const of: CardOf = { row: { session: session("s:idle"), node: node("s"), end: "", done: false } };
  const isHidden = (glass: WindowGlass) => html(of, glass).includes('style="opacity:0"');
  const frame = new WindowFrame();
  const glass = new WindowGlass(frame, async () => "/glass.png?1");
  expect(isHidden(glass)).toBe(false);
  frame.take({ n: 1, own: true, glass: true, round: true, maximized: false });
  expect(isHidden(glass)).toBe(true);
  await glass.renew();
  expect(isHidden(glass)).toBe(false);
});
