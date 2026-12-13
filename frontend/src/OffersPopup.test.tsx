import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Core, Offer } from "./core";
import { project } from "./fixtures";
import { groupsOf } from "./model";
import { OfferLine } from "./OfferLine";
import { OffersPopup } from "./OffersPopup";
import { SwitchProject } from "./SwitchProject";

const nothing = () => {};
const core = { offerPlan: () => new Promise(nothing) } as unknown as Core;
const pier: Offer = { key: "git.example/harbour/pier", agents: ["harbour", "ledger"] };
const quay: Offer = { key: "git.example/harbour/quay", agents: ["harbour"], away: true };
const popup = (offers: Offer[], first?: string) => renderToStaticMarkup(<OffersPopup core={core} home="/home/op" offers={offers} first={first} onDismiss={nothing} />);

test("the line is a button with its words, and nothing with no offer", () => {
  expect(renderToStaticMarkup(<OfferLine offers={[]} onOffer={nothing} />)).toBe("");
  expect(renderToStaticMarkup(<OfferLine offers={[quay]} onOffer={nothing} />)).toBe("");
  expect(renderToStaticMarkup(<OfferLine offers={[pier, quay]} onOffer={nothing} />)).toMatch(/<button class="row offer-line"[^>]*>.*<span class="name">1 repository is not here<\/span><\/button>/);
});

test("the popup names each repository with its place and its Agents, the ones put away last, and waits for the core's plan", () => {
  const html = popup([quay, pier]);
  expect(html.indexOf(">pier<")).toBeLessThan(html.indexOf("Put away</h3>"));
  expect(html.indexOf("Put away</h3>")).toBeLessThan(html.indexOf(">quay<"));
  expect(html).toContain("Agents harbour, ledger");
  expect(html).toContain(">git.example/harbour<");
  expect(html).toMatch(/<button type="button" class="btn primary" disabled="">Clone<\/button>/);
  expect(html).not.toContain("Enter clones");
});

test("the popup opens on the offer that led to it, and takes one back that is put away", () => {
  const html = popup([pier, quay], quay.key);
  expect(html).toMatch(/aria-current="true" title="git\.example\/harbour\/quay"/);
  expect(html).toContain(">Take back</button>");
});

test("an offer that is gone leaves none chosen, so that no Enter takes another one", () => {
  const html = popup([pier, quay], "git.example/harbour/gone");
  expect(html).not.toContain('aria-current="true"');
  expect(html).not.toContain("<input");
  expect(html).not.toContain("btn primary");
});

test("a clone that runs says from where, to where and how far, and can only be stopped", () => {
  const html = popup([{ ...pier, clone: { address: "git@git.example:harbour/pier.git", dir: "/home/op/Projects/pier", started: "", progress: "Receiving objects:  42% (21/50)" } }]);
  expect(html).toContain("<code>git@git.example:harbour/pier.git</code>");
  expect(html).toContain('<input readonly=""');
  expect(html).toContain('value="~/Projects/pier"');
  expect(html).toContain("Receiving objects:  42% (21/50)");
  expect(html).toContain(">Stop</button>");
  expect(html).not.toContain("Put away");
  expect(html).not.toContain("btn primary");
});

test("a clone that failed says why, with the home folder as ~, and can be tried again", () => {
  const html = popup([{ ...pier, clone: { address: "a", dir: "/home/op/pier", started: "", failed: "fatal: no access to /home/op/pier" } }]);
  expect(html).toContain("fatal: no access to ~/pier");
  expect(html).toContain(">Clone again</button>");
});

test("with no offer left the popup says so", () => {
  expect(popup([])).toContain("Every repository of your Agents is here.");
});

test("Switch Project leads to an offer before Add a Project, selected when no Project matches", () => {
  const list = (names: string[], offers: Offer[]) =>
    renderToStaticMarkup(<SwitchProject groups={groupsOf({ projects: names.map((n) => project(n)), sessions: [] }).filter((g) => g.project)} offers={offers} onSelect={nothing} onOffer={nothing} onAdd={nothing} onDismiss={nothing} />);
  expect(list(["app"], [pier])).toMatch(/class="row add" aria-current="false">.*1 repository is not here.*class="row add after" aria-current="false">.*Add a Project…/);
  expect(list([], [pier])).toMatch(/class="row add" aria-current="true">(?:(?!<button).)*1 repository is not here/);
  expect(list(["app"], [quay])).not.toContain("not here");
});
