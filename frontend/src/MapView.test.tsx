import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Core } from "./core";
import { agent, tree } from "./fixtures";
import { WindowFrame } from "./frame";
import { MapView, type MapViewProps } from "./MapView";
import { treeView } from "./tree";
import { WindowGlass } from "./windowGlass";

const nothing = () => {};
const html = (more: Partial<MapViewProps> = {}) => {
  const of = tree([agent("quay")]);
  return renderToStaticMarkup(
    <MapView
      core={{} as Core} glass={new WindowGlass(new WindowFrame(), async () => "")} tree={of} view={treeView(of, [])} error="" live={[]} results={[]} home="/home/me" current={null} offers={[]} opening={new Set()} rising={new Map()} asking={new Map()} focus={{ current: null }} open
      onFold={nothing} onSession={nothing} onFinished={nothing} onOpenAgent={nothing} onOffer={nothing} onProject={nothing} onNewAgent={nothing} onMenu={nothing} onFinishedMenu={nothing} onAgentMenu={nothing} {...more}
    />,
  );
};

test("nothing of the map is in the page before it opens", () => {
  expect(html({ open: false })).toBe("");
});
test("it has the title of the tree, and the button that folds it with its key", () => {
  expect(html()).toMatch(/<h2>Agents<\/h2><button class="map-key"[^>]*title="Fold the map into the tree \(Ctrl\+Shift\+M\)"/);
});
test("with no Agent it says what stands here, and offers one", () => {
  expect(html({ view: treeView(tree([]), []) })).toMatch(/No Agents yet[^]*btn primary[^>]*>New Agent</);
  expect(html()).not.toContain("No Agents yet");
});
test("a tree that cannot be read says why", () => {
  expect(html({ view: null, tree: null, error: "kalfa is not here" })).toContain("The Agents cannot be read: kalfa is not here");
});
test("the lights find the picture of each letter in the page", () => {
  expect([...html().matchAll(/data-letter="(\w+)"/g)].map((m) => m[1])).toEqual(["request", "question", "answer"]);
});
