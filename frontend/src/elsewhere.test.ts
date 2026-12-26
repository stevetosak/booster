import { describe, expect, test } from "vitest";
import type { CodeElsewhere, WorkClick, WorkElsewhere } from "./core";
import { cameWords, clickKey, machineOf, newEnd, offerOf, reasonOf, refusedWords, shutWords, whyNone, workRows, type Fact } from "./elsewhere";
import { codeThere, work } from "./fixtures";

const now = new Date("2026-12-26T20:04:00Z");
const at = "2026-12-26T20:03:00Z";
const click = (w: WorkElsewhere, more: Partial<WorkClick> = {}): WorkClick => ({ at, work: w, ...more });
const offer = (w: WorkElsewhere, more: Partial<Parameters<typeof offerOf>[1]> & { parts?: WorkElsewhere[] } = {}) => offerOf({ work: w, parts: more.parts ?? [] }, { none: null, now, home: "/home/me", ...more });
/** The facts as "code: 3 commits come". */
const says = (facts: Fact[]) => facts.map((f) => `${f.kind}: ${f.name ? `${f.name}, ` : ""}${f.text}`);

describe("the list", () => {
  test("an orchestrator has its parts right below it, and the others stay in kalfa's order", () => {
    const rows = workRows([work("feat-snow", { partOf: "winter" }), work("feat-lamp"), work("winter", { role: "orchestrator" }), work("feat-sign", { partOf: "winter" }), work("feat-left", { partOf: "gone" })]);
    expect(rows.map((r) => (r.isPart ? "- " : "") + r.work.id)).toEqual(["feat-lamp", "winter", "- feat-snow", "- feat-sign", "feat-left"]);
    expect(rows[1].parts.map((p) => p.id)).toEqual(["feat-snow", "feat-sign"]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  test("it is of one machine, or of several", () => {
    const desk = work("b", { from: { machine: "desk" } });
    expect(machineOf([work("a"), work("c")])).toBe("macbook");
    expect(machineOf([work("a"), desk])).toBe("");
  });

  test("a reason that lies with this machine stands once, where every work has it", () => {
    const no = (reason: string) => ({ refused: { reason, message: `why ${reason}` } });
    expect(whyNone([work("a", no("old-kalfa")), work("b", no("old-kalfa"))])?.message).toBe("why old-kalfa");
    expect(whyNone([work("a", no("sync-blocked"))])?.message).toBe("why sync-blocked");
    expect(whyNone([work("a", no("old-kalfa")), work("b")])).toBeNull();
    expect(whyNone([work("a", no("no-checkout")), work("b", no("no-checkout"))])).toBeNull();
    expect(whyNone([])).toBeNull();
  });
});

describe("before the click", () => {
  test("it says when the machine was heard of, whether a session was in work, what comes and what stays", () => {
    const o = offer(work("feat-tides", { next: "the hour of now stays in view; then the test" }));
    expect([o.name, o.next, o.way, o.yes]).toEqual(["Tides", "Next: the hour of now stays in view", "go", "Continue here"]);
    expect(says(o.facts)).toEqual([
      "heard: macbook was heard of 4 min ago. No session was in work on it then.",
      "code: 3 commits and 4 changed files come",
      "stays: 2 files that git does not track stay on macbook",
    ]);
  });

  test("a session in work there: what it did since does not come along", () => {
    const [first] = offer(work("a", { from: { machine: "macbook", said: "2026-12-26T20:00:00Z", inWork: true } })).facts;
    expect(first).toEqual({ kind: "busy", text: "macbook was heard of 4 min ago. A session was in work on it then. What it did after that does not come along." });
  });

  test("where kalfa does not know it, nothing is said of a session", () => {
    expect(says(offer(work("a", { from: { machine: "macbook", said: "2026-12-26T20:03:40Z" } })).facts)[0]).toBe("heard: macbook was heard of just now.");
    expect(offer(work("a", { from: { machine: "macbook" }, code: undefined })).facts).toEqual([]);
  });

  test.each<[string, CodeElsewhere, string]>([
    ["one commit", codeThere({ commits: 1, edits: false }), "1 commit comes"],
    ["edits of an unknown number", codeThere({ commits: 0, files: undefined }), "changed files come"],
    ["one of each", codeThere({ commits: 1, files: 1 }), "1 commit and 1 changed file come"],
    ["all of it on origin", codeThere({ commits: 0, edits: false }), "Its branch comes, as origin has it"],
    ["none", codeThere({ state: "none", commits: 0, edits: false }), "No unfinished code is known there"],
    ["held", codeThere({ state: "held", commits: 0, edits: false, why: "the secret scan stopped it" }), "Its code does not come: the secret scan stopped it"],
  ])("the code: %s", (_, code, text) => {
    expect(offer(work("a", { code })).facts.find((f) => f.kind === "code")?.text).toBe(text);
  });

  test("what stays: files that git does not track, and those that kalfa left out", () => {
    const stays = (untracked: number, leftOut: number) => offer(work("a", { code: codeThere({ untracked, leftOut }) })).facts.find((f) => f.kind === "stays")?.text;
    expect(stays(0, 0)).toBeUndefined();
    expect(stays(1, 0)).toBe("1 file that git does not track stays on macbook");
    expect(stays(0, 1)).toBe("1 file that kalfa left out stays on macbook");
    expect(stays(2, 1)).toBe("2 files that git does not track and 1 that kalfa left out stay on macbook");
  });

  test("a click that would be refused is off, with kalfa's reason, also one that booster never heard of", () => {
    for (const reason of ["checkout-in-use", "a-new-one"]) {
      const o = offer(work("a", { refused: { reason, message: "Another session works there." } }));
      expect([o.way, o.yes, says(o.facts)[0]]).toEqual(["off", "Continue here", "no: Another session works there."]);
      expect(o.facts.some((f) => f.kind === "stays")).toBe(false);
    }
    // The reason has the words on the code already.
    const held = offer(work("a", { code: codeThere({ state: "held", why: "the scan" }), refused: { reason: "code-held", message: "It did not go out: the scan" } }));
    expect(says(held.facts)[1]).toBe("code: Its code does not come");
  });

  test("a session here that still asks: the button leads to it", () => {
    const o = offer(work("a", { session: { host: "booster", id: "s1", state: "asking" }, refused: { reason: "asks", message: "It asks." } }));
    expect([o.way, o.yes, o.next]).toEqual(["asks", "Go to it", "Your session here had this work before"]);
  });

  test("a reason that stands above the list does not stand here too, and the button is off", () => {
    const refused = { reason: "old-kalfa", message: "kalfa here is too old" };
    const o = offer(work("a", { refused }), { none: refused });
    expect(o.way).toBe("off");
    expect(o.facts.map((f) => f.kind)).toEqual(["heard", "code", "stays"]);
  });
});

test("a reason is a sentence of its own, and a name at its start stays as it is", () => {
  const says = (message: string) => reasonOf({ reason: "other", message }, "/home/me");
  expect(["the branch went on here", "github.com/pier/harbor is not cloned", "kalfa here is too old", "Task feat-x is closed", "/home/me/code/harbor has changes in /home/me/code"].map(says)).toEqual(["The branch went on here", "github.com/pier/harbor is not cloned", "kalfa here is too old", "Task feat-x is closed", "~/code/harbor has changes in ~/code"]);
  expect(shutWords({ reason: "old-kalfa", message: "format 9" }, "")).toBe("kalfa here is too old, so no work can come over");
  expect(shutWords({ reason: "sync-blocked", message: "this machine does not take in what the others sent" }, "")).toBe("This machine does not take in what the others sent");
});

test("an orchestrator says what is known of each part, and how many go on", () => {
  const parts = [
    work("feat-snow", { partOf: "winter", from: { machine: "macbook", said: "2026-12-26T20:00:00Z", inWork: true } }),
    work("feat-price", { partOf: "winter", code: codeThere({ commits: 4, files: 2, untracked: 0 }) }),
    work("feat-sign", { partOf: "winter", code: undefined, refused: { reason: "no-checkout", message: "It is not cloned here." } }),
  ];
  const o = offer(work("winter", { role: "orchestrator", code: undefined }), { parts });
  expect([o.next, o.yes]).toEqual(["Its 3 parts go on here too", "Continue all 4 here"]);
  expect(says(o.facts)).toEqual(["part: Snow, in work there 4 min ago", "part: Price, no session then", "part: Sign, It is not cloned here.", "code: 7 commits and 6 changed files come", "stays: 2 files that git does not track stay on macbook"]);
  expect(o.facts.map((f) => f.works)).toEqual([true, false, undefined, undefined, undefined]);
  const busy = offer(work("winter", { role: "orchestrator", code: undefined, from: { machine: "macbook", inWork: true } }), { parts: parts.slice(0, 1) });
  expect([busy.next, busy.yes, busy.facts[0].kind]).toEqual(["Its part goes on here too", "Continue all 2 here", "busy"]);
});

describe("after the click", () => {
  const tides = work("feat-tides");
  test("while it goes on there is nothing more to click, and no reason of before", () => {
    const o = offer(work("feat-tides", { refused: { reason: "at-work", message: "no" } }), { click: click(tides) });
    expect([o.way, o.next]).toEqual(["goes", "It comes here now, also when you close this"]);
    expect(o.facts.some((f) => f.kind === "no")).toBe(false);
  });

  test("a refusal leaves the reason and the button on, so the same click tries again", () => {
    const refused = { reason: "changes-here", message: "The branch has changes here." };
    const o = offer(tides, { click: click(tides, { refused }) });
    expect([o.way, o.yes, says(o.facts)[0], says(o.facts)[1]]).toEqual(["go", "Continue here", "no: The branch has changes here.", "code: 3 commits and 4 changed files come"]);
    // Some time later it says nothing of now.
    const later = offer(tides, { click: click(tides, { refused, at: "2026-12-26T19:00:00Z" }) });
    expect([later.way, later.facts[0].kind]).toEqual(["go", "heard"]);
  });

  test("the code can be here already: the list has none any more, and the same click finishes it", () => {
    const refused = { reason: "at-work", message: "Your session here is at work." };
    const left = work("feat-tides", { code: codeThere({ state: "none", commits: 0, edits: false, untracked: 0 }), refused });
    const o = offer(left, { click: click(tides, { refused }) });
    expect([o.way, ...says(o.facts).slice(0, 2)]).toEqual(["go", "no: Your session here is at work.", "here: 3 commits and 4 changed files are here already"]);
    const asks = offer({ ...left, refused: { reason: "asks", message: "It asks." } }, { click: click(tides, { refused }) });
    expect(asks.way).toBe("asks");
  });

  test("the word says what came and what stayed", () => {
    const came = { from: "macbook", how: "started" as const, session: { host: "booster", id: "s1" }, code: { commits: 3, edits: true, files: 4, untracked: 2, leftOut: 0 }, notes: [] };
    expect(cameWords(click(tides, { came }))).toEqual({ title: "Tides goes on here", text: "3 commits and 4 changed files came. 2 files that git does not track stay on macbook." });
    expect(cameWords(click(tides, { came: { ...came, how: "went-on", code: undefined } })).text).toBe("Your session of before has it.");
    expect(cameWords(click(tides, { came: { how: "here", session: came.session, notes: [] } }))).toEqual({ title: "Tides is here already", text: "" });
    expect(refusedWords(click(tides, { refused: { reason: "offline", message: "The remote did not answer." } }), "")).toEqual({ title: "Tides did not come here", text: "The remote did not answer." });
  });

  test("each end is told once, also when the same work is clicked again", () => {
    const refused = { reason: "offline", message: "no" };
    const [first, again] = [click(tides, { refused }), click(tides, { refused, at: "2026-12-26T20:03:30Z" })];
    expect(newEnd([click(work("b")), first], new Set())).toBe(first);
    expect(newEnd([first], new Set([clickKey(first)]))).toBeUndefined();
    expect(newEnd([again], new Set([clickKey(first)]))).toBe(again);
  });
});
