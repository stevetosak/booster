import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Core, Offer, OfferPlan } from "./core";
import { project } from "./fixtures";
import { groupsOf } from "./model";
import { bringAll, bringLabel, offerMore } from "./offers";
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
  expect(renderToStaticMarkup(<OfferLine offers={[pier, quay]} onOffer={nothing} />)).toMatch(/<button class="row offer-line"[^>]*>.*<span class="name">Clone or add 1 missing repository<\/span><\/button>/);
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
  expect(list(["app"], [pier])).toMatch(/class="row add" aria-current="false">.*Clone or add 1 missing repository.*class="row add after" aria-current="false">.*Add a Project…/);
  expect(list([], [pier])).toMatch(/class="row add" aria-current="true">(?:(?!<button).)*Clone or add 1 missing repository/);
  expect(list(["app"], [quay])).not.toContain("Clone or add");
});

const reef: Offer = { key: "git.example/harbour/reef", agents: ["harbour"] };

test("several can be ticked together, and not one that is put away or cloned now", () => {
  const html = popup([pier, reef, quay, { ...pier, key: "git.example/harbour/buoy", clone: { address: "a", dir: "/home/op/buoy", started: "", progress: "Receiving objects:  42% (21/50)" } }]);
  expect(html).toContain(">Tick all 2</button>");
  expect(html.match(/role="checkbox" aria-checked="false"/g)).toHaveLength(2);
  expect(html).toContain('<p class="row-more">Receiving objects:  42% (21/50)</p>');
});

test("a failed clone says why in its row while another one is chosen", () => {
  const html = popup([pier, { ...reef, clone: { address: "a", dir: "/home/op/reef", started: "", failed: "Permission denied, /home/op/reef" } }], pier.key);
  expect(html).toContain('<p class="row-more failed">Permission denied, ~/reef</p>');
});

test("one yes takes each ticked offer as its plan says, and one that is refused stops no other", async () => {
  const plan = (name: string, way: "add" | "clone"): OfferPlan => ({ key: `git.example/harbour/${name}`, way, dir: `/home/op/${name}`, name });
  const asked: string[] = [];
  const takes = {
    takeOffer: (yes: { key: string }) => {
      asked.push(yes.key);
      return yes.key.endsWith("pier") ? Promise.reject(new Error("the place is taken")) : Promise.resolve();
    },
  };
  const plans = [plan("pier", "clone"), plan("reef", "clone")];
  expect(bringLabel(plans)).toBe("Clone 2 repositories");
  expect(bringLabel([plan("pier", "add"), plan("reef", "clone")])).toBe("Clone 1 and add 1");
  expect(await bringAll(takes, plans)).toEqual({ "git.example/harbour/pier": "the place is taken" });
  expect(asked).toEqual(["git.example/harbour/pier", "git.example/harbour/reef"]);
});

test("a ticked row says what the yes does with it", () => {
  const plan: OfferPlan = { key: reef.key, way: "clone", dir: "/home/op/reef", name: "reef", address: "https://git.example/harbour/reef.git" };
  expect(offerMore(reef, true, plan, undefined, "/home/op")).toEqual({ text: "Clones https://git.example/harbour/reef.git into ~/reef", failed: false });
  expect(offerMore(reef, true, { ...plan, refused: "it is there" }, undefined, "/home/op")).toEqual({ text: "it is there", failed: true });
  expect(offerMore(reef, false, plan, undefined, "/home/op")).toBeNull();
});
