import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Offer } from "./core";
import { project, session } from "./fixtures";
import { groupsOf, type Group } from "./model";
import { SwitchProject } from "./SwitchProject";

const noop = () => {};
const all = groupsOf({ projects: [project("harbor"), project("ledger")], sessions: ["a@harbor:waiting", "b@harbor:working", "c"].map(session) });
const buoy: Offer = { key: "git.example/fleet/buoy", agents: ["buoy"] };
const text = (node: ReactNode) => renderToStaticMarkup(node).replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
const open = (offers: Offer[] = [], groups: Group[] = all) => <SwitchProject groups={groups} offers={offers} onSelect={noop} onOffer={noop} onAdd={noop} onDismiss={noop} />;
const chosen = (node: ReactNode) => /aria-current="true" title="([^"]*)"/.exec(renderToStaticMarkup(node))![1];

test("the Projects come first, then Folders, what is not here yet, and the way to add one", () => {
  expect(text(open([buoy]))).toContain("|harbor|ledger|Folders|Not here yet|Add one…|");
  expect(text(open([{ ...buoy, away: true }]))).toContain("|Folders|Add one…|");
});

test("where no Project fits, what is not here yet is chosen, and else the way to add one", () => {
  expect([chosen(open()), chosen(open([buoy], [])), chosen(open([], []))]).toEqual(["harbor", "Clone or add 1 missing repository", "Add a Project"]);
});

test("the foot says what the chosen one holds and what Enter does", () => {
  expect(text(open())).toContain("|harbor|2 sessions: 1 waits for you, 1 works|Enter opens it|");
});

test("a Project's state stands at its mark, and one with no agent has none", () => {
  const tiles = renderToStaticMarkup(open()).match(/<button.*?<\/button>/g)!;
  expect(tiles.map((t) => /class="state (\w+)"/.exec(t)?.[1] ?? "")).toEqual(["waiting", "", "", ""]);
});
