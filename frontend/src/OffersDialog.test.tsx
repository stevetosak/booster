import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Core, Offer, OfferPlan } from "./core";
import { bringAll, bringLabel } from "./offers";
import { OfferLine } from "./OfferLine";
import { OffersDialog } from "./OffersDialog";

const nothing = () => {};
const core = { offerPlan: () => new Promise(nothing) } as unknown as Core;
const offer = (name: string, more: Partial<Offer> = {}): Offer => ({ key: `git.example/harbour/${name}`, agents: ["harbour"], ...more });
const pier = offer("pier", { agents: ["harbour", "ledger"] });
const quay = offer("quay", { away: true });
const reef = offer("reef");
const open = (offers: Offer[], first?: string) => renderToStaticMarkup(<OffersDialog core={core} home="/home/op" offers={offers} first={first} onDismiss={nothing} />);
/** The mark of an offer, from its button to the end of it. */
const tile = (html: string, name: string) => new RegExp(`<button[^>]* title="git\\.example/harbour/${name}".*?</button>`).exec(html)![0];

test("the line is a button with its words, and nothing with no offer", () => {
  expect(renderToStaticMarkup(<OfferLine offers={[]} onOffer={nothing} />)).toBe("");
  expect(renderToStaticMarkup(<OfferLine offers={[quay]} onOffer={nothing} />)).toBe("");
  expect(renderToStaticMarkup(<OfferLine offers={[pier, quay]} onOffer={nothing} />)).toMatch(/<button class="row offer-line"[^>]*>.*<span class="name">Clone or add 1 missing repository<\/span><\/button>/);
});

test("each repository is a mark with its name, the ones put away last, and the yes waits for the core's plan", () => {
  const html = open([quay, pier]);
  expect(html.indexOf('title="git.example/harbour/pier"')).toBeLessThan(html.indexOf('title="git.example/harbour/quay"'));
  expect(tile(html, "pier")).toMatch(/aria-current="true".*>pi<.*>pier</);
  expect(tile(html, "quay")).toMatch(/class="mark-tile away".*put away/);
  expect(html).toContain("The Agents harbour, ledger own it.");
  expect(html).toMatch(/<button type="button" class="act first" disabled="">Clone</);
});

test("it opens on the offer that led to it, and takes one back that is put away", () => {
  const html = open([pier, quay], quay.key);
  expect(tile(html, "quay")).toContain('aria-current="true"');
  expect(html).toContain(">Take back</button>");
});

test("an offer that is gone leaves none chosen, so that no Enter takes another one", () => {
  const html = open([pier, quay], "git.example/harbour/gone");
  expect(html).not.toContain('aria-current="true"');
  expect(html).not.toContain("<input");
  expect(html).not.toContain("act first");
});

test("a clone that runs fills its mark, says from where, to where and how far, and can only be stopped", () => {
  const html = open([{ ...pier, clone: { address: "git@git.example:harbour/pier.git", dir: "/home/op/Projects/pier", started: "", progress: "Receiving objects:  42% (21/50)" } }]);
  expect(tile(html, "pier")).toMatch(/<i class="fill" style="--p:42%"><\/i>.*pier<small> 42%<\/small>/);
  expect(html).toContain("<code>git@git.example:harbour/pier.git</code>");
  expect(html).toContain('<input readonly=""');
  expect(html).toContain('value="~/Projects/pier"');
  expect(html).toContain("Receiving objects:  42% (21/50)");
  expect(html).toContain(">Stop</button>");
  expect(html).not.toContain("Put away");
  expect(html).not.toContain("act first");
});

test("a clone that failed has a cross at its mark, says why, with the home folder as ~, and can be tried again", () => {
  const html = open([{ ...pier, clone: { address: "a", dir: "/home/op/pier", started: "", failed: "fatal: no access to /home/op/pier" } }, reef]);
  expect(tile(html, "pier")).toContain('class="tick no"');
  expect(tile(html, "reef")).not.toContain('class="tick no"');
  expect(html).toContain("fatal: no access to ~/pier");
  expect(html).toContain(">Clone again<");
});

test("with no offer left it says so", () => {
  expect(open([])).toContain("Every repository of your Agents is here.");
});

test("several can be ticked together, and not one that is put away or cloned now", () => {
  const html = open([pier, reef, quay, offer("buoy", { clone: { address: "a", dir: "/home/op/buoy", started: "", progress: "Receiving objects:  42% (21/50)" } })]);
  expect(html).toContain(">Tick all 2</button>");
  expect(html.match(/role="checkbox" aria-checked="false" aria-label="Bring (\w+)"/g)).toHaveLength(2);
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
