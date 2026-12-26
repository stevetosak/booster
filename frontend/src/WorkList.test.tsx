import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { Elsewhere, WorkElsewhere } from "./core";
import { workKey } from "./elsewhere";
import { session, work } from "./fixtures";
import { ClickFace, WorkList } from "./WorkList";

const now = new Date("2026-12-26T20:04:00Z");
const nothing = () => {};
const draw = (works: WorkElsewhere[], chosen = works[0], more: Partial<Elsewhere> = {}) =>
  renderToStaticMarkup(
    <WorkList state={{ stand: "on", works, clicks: [], problems: [], ...more }} chosen={workKey(chosen)} onChoose={nothing} projectOf={(key) => key.split("/").pop()} sessions={[{ ...session("s1@harbor:asks"), title: "Which hours are quiet?" }]} home="/home/me" now={now} wayOut={<button type="button">Update kalfa</button>} onContinue={nothing} onSession={nothing} onDismiss={nothing} />,
  );
/** The rows, as "true Snow", and "- " before a part. */
const rows = (html: string) => [...html.matchAll(/<button type="button" tabindex="-1"( class="[^"]*")?[^>]*aria-pressed="(true|false)".*?<span class="name">([^<]*)/g)].map(([, c, on, name]) => `${/\bpart\b/.test(c ?? "") ? "- " : ""}${on} ${name}`);
/** The last button: its text, and whether it is off. */
const button = (html: string) => /<button class="act first"[^>]*?( disabled="")?(?: aria-busy="\w+")?>([^<]*)<\/button>/.exec(html)?.slice(1).map((s) => s ?? "on");
const refused = (reason: string) => ({ refused: { reason, message: `why ${reason}` } });

describe("the list", () => {
  test("the other machine is the head, an orchestrator has its parts below it, and one with a session in work has the mark", () => {
    const lead = work("winter", { role: "orchestrator" });
    const html = draw([work("feat-lamp", { from: { machine: "macbook", inWork: true } }), lead, work("feat-snow", { partOf: "winter" })], lead);
    expect(html).toMatch(/<h2><svg[^]*?<\/svg><span class="name">macbook<\/span><\/h2>/);
    expect(rows(html)).toEqual(["false Lamp", "true Winter", "- false Snow"]);
    expect(html.match(/class="state working" title="A session was in work/g)).toHaveLength(1);
    expect(html).toContain('class="part lit"'); // the light goes through the parts
    expect(button(html)).toEqual(["on", "Continue all 2 here"]);
  });

  test("works on several machines: each row names its own", () => {
    const html = draw([work("a"), work("b", { from: { machine: "desk" } })]);
    expect(html).toContain('<span class="name">Your other machines</span>');
    expect(html).toContain('<span class="of">desk</span>');
  });

  test("a work that left the list gives its place to the first one", () => {
    expect(rows(draw([work("a"), work("b")], work("gone")))).toEqual(["true A", "false B"]);
  });
});

describe("the button", () => {
  test("off with the reason of the work", () => {
    const html = draw([work("a", refused("no-checkout")), work("b")]);
    expect(button(html)).toEqual([' disabled=""', "Continue here"]);
    expect(html).toMatch(/<li class="no">[^]*?Why no-checkout/);
    expect(html).not.toContain("Update kalfa");
  });

  test("a reason that every work has stands once above the list, with its way out", () => {
    const html = draw([work("a", refused("old-kalfa")), work("b", refused("old-kalfa"))]);
    expect(html).toMatch(/class="shut" role="alert"[^]*title="Why old-kalfa">kalfa here is too old, so no work can come over<[^]*Update kalfa[^]*class="branches"/);
    expect(html).not.toContain('<li class="no">');
    expect(html).toContain("is-shut");
    expect(button(html)).toEqual([' disabled=""', "Continue here"]);
  });

  test("a session here that asks shows its question, and the button leads to it", () => {
    const html = draw([work("a", { session: { host: "booster", id: "s1", state: "asking" }, ...refused("asks") })]);
    expect(html).toContain("still asks you this");
    expect(html).toContain('class="here-asks"><p>“Merge it?”</p>');
    expect(button(html)).toEqual(["on", "Go to it"]);
  });

  test("while the work comes the light runs, the button is off, and to close stops nothing", () => {
    const a = work("a");
    const html = draw([a], a, { clicks: [{ at: now.toISOString(), work: a }] });
    expect(html).toContain('class="way runs"');
    expect(html).toContain("also when you close this");
    expect(button(html)?.[0]).toBe(' disabled=""');
  });

  test("after a refusal the same click is there again", () => {
    const a = work("a");
    const html = draw([a], a, { clicks: [{ at: now.toISOString(), work: a, ...refused("offline") }] });
    expect(html).toContain("Why offline");
    expect(button(html)).toEqual(["on", "Continue here"]);
  });
});

test("the word after a click has both machines, and after a refusal the way back to the work", () => {
  const face = (more: object) => renderToStaticMarkup(<ClickFace click={{ at: "", work: work("feat-tides"), ...more }} here="desk" home="/home/me" onOpen={nothing} />);
  const came = face({ came: { from: "macbook", how: "started", session: { host: "booster", id: "s1" }, notes: [] } });
  expect(came).toMatch(/desk<\/span>[^]*macbook<\/span>[^]*Tides goes on here/);
  expect(came).not.toContain("Look at it");
  expect(face(refused("offline"))).toMatch(/macbook<\/span>[^]*Tides did not come here[^]*Why offline[^]*Look at it/);
});
