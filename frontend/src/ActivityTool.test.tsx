import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ActivityTool } from "./ActivityTool";
import type { AgentsTree, Session } from "./core";
import { agent, session, tree } from "./fixtures";
import type { FrameOf } from "./Slots";

const frame = { slot: "rightTop", onFold() {}, onMenu() {} } as FrameOf;
const worker: Session = { ...session("w@infra:waiting"), title: "DMARC reports", status: { state: "waiting", since: new Date().toISOString(), detail: "AskUserQuestion" }, tool: { name: "AskUserQuestion", detail: "Which mailbox?", since: "" } };
const events = tree([agent("infra", { activity: [{ kind: "section", at: new Date().toISOString(), session: { id: "gone", name: "Old work" }, section: "The end" }] })]);
const html = (t: AgentsTree | null, members: Session[], error = "") =>
  renderToStaticMarkup(<ActivityTool frame={frame} tree={t} error={error} agent="infra" members={members} live={members} home="/home/me" onSession={() => {}} />);
const says = (h: string) => h.replace(/<span class="visually-hidden">[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "|").split("|").map((t) => t.trim()).filter(Boolean);

test("the feed names its Agent, then what waits, and what happened with who did it", () => {
  const text = says(html(events, [worker])).filter((t) => !/^\d\d:\d\d$/.test(t));
  expect(text).toEqual([
    "Activity", "infra", "DMARC reports", "Which mailbox?", "Today", "The end", "Old work",
  ]);
});

test("a line of a session that ended opens nothing, and one of a live session does", () => {
  const h = html(events, [worker]);
  expect(h).toMatch(/class="happening"[^>]*data-sign="section" disabled=""/);
  expect(h).not.toMatch(/class="happening waits"[^>]*disabled=""/);
});

test("the button that narrows the feed says what it shows", () => {
  expect(html(events, [])).toMatch(/<button class="icon-btn"[^>]*aria-haspopup="menu" aria-expanded="false" aria-pressed="false" title="Show: All">/);
});

test("says that nothing happened, or why it cannot be read, and what waits shows also with no tree", () => {
  expect(says(html(tree([agent("infra")]), []))).toContain("Nothing in the last 14 days.");
  expect(says(html(null, [worker], "core gone"))).toEqual(expect.arrayContaining(["Which mailbox?", "The activity cannot be read: core gone"]));
  expect(html(null, [])).toContain('class="skeleton"');
});
