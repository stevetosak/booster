import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { FinishedSession, Session, WaitingResult } from "./core";
import type { Crew } from "./crew";
import { agent, finished, result, session } from "./fixtures";
import { RoomBar } from "./RoomBar";
import { beside, finishedMenu, sessionMenu } from "./sessionMenu";

const main = { ...session("m@infra:idle"), title: "Mail reports" };
const worker: Session = { ...session("w@infra:working"), title: "DMARC reports", branch: "feat" };
const crew: Crew = { agent: agent("infra"), main, others: [worker] };
const noop = () => {};
const draw = (c: Crew, s = worker, more: { renaming?: boolean; changes?: { files: number; added: number; removed: number }; results?: WaitingResult[] } = {}) =>
  renderToStaticMarkup(<RoomBar crew={c} session={s} results={more.results ?? []} home="/p" renaming={more.renaming ?? false} changes={more.changes ?? null} onRenamed={noop} onMain={noop} onDeliver={noop} onNoAnswer={noop} onReview={noop} />);
const says = (html: string) => html.replace(/<[^>]+>/g, "|").split("|").filter(Boolean);

test("the main session's bar names its Agent, with no way back", () => {
  expect(says(draw(crew, main))).toEqual(["infra · main", "Mail reports", "Alt+1"]);
  expect(draw(crew, main)).not.toContain('class="back"');
});

test("another session's bar names it and its checkout, and leads back to the main one", () => {
  expect(says(draw(crew))).toEqual(["main", "Alt+1", "DMARC reports", "infra · feat"]);
  expect(draw(crew)).toContain("Back to infra&#x27;s main session (Alt+1)");
});

test("with no main session there is no way back, and a folder is the place in no Project", () => {
  expect(says(draw({ others: [] }, { ...session("x"), title: "htop" }))).toEqual(["htop", "~/x"]);
  expect(says(draw({ ...crew, main: undefined }))).toEqual(["DMARC reports", "infra · feat"]);
});

test("the checkout's changes open their review from its end", () => {
  expect(says(draw(crew, worker, { changes: { files: 4, added: 26, removed: 0 } })).slice(-2)).toEqual(["4 files", "+26"]);
  expect(draw(crew, worker, { changes: { files: 0, added: 0, removed: 0 } })).not.toContain("handoff");
});

test("what the agent's last text asks stands in the bar, with the way to say that it needs no answer", () => {
  expect(says(draw(crew, session("a@infra:asks"))).slice(-2)).toEqual(["Merge it?", "Needs no answer"]);
  for (const state of ["idle", "working", "waiting", "background"]) expect(draw(crew, session(`a@infra:${state}`))).not.toContain("Needs no answer");
});

test("a prompt that waits says why, with the way to deliver it when the core can type it now", () => {
  const waiting = (reason: "draft" | "panel" | "turn" | "quiet", count = 1) => draw(crew, { ...worker, waiting: { count, reason, first: "look at the log" } });
  expect(says(waiting("draft")).slice(-2)).toEqual(["1 prompt waits: your text is not sent", "Deliver now"]);
  expect(waiting("draft")).toContain('class="held-prompt yours"');
  expect(waiting("draft")).toContain("look at the log");
  expect(says(waiting("turn", 2)).slice(-2)).toEqual(["2 prompts wait for the end of the turn", "Deliver now"]);
  expect(waiting("turn")).not.toContain("yours");
  expect(says(waiting("panel")).slice(-1)).toEqual(["1 prompt waits: a menu is open"]);
  expect(waiting("quiet")).not.toContain("held-prompt");
});

test("a result that waits for the session says what brings it, also when the Operator saw it", () => {
  const one = result("a@infra:m", { seen: true, text: "Task <b>dmarc</b> closed" });
  const html = draw(crew, main, { results: [one, result("b@infra:w"), result("c@work")] });
  expect(says(html)).toEqual(["infra · main", "Mail reports", "1 result waits: your next prompt brings it", "Alt+1"]);
  expect(html).toContain('title="Task &lt;b&gt;dmarc&lt;/b&gt; closed"');
  expect(html).not.toContain("yours");
  expect(says(draw(crew, main, { results: [one, result("b@infra:m")] }))).toContain("2 results wait: your next prompt brings them");
  // A prompt of the Operator's that waits stands beside it.
  const both = draw(crew, { ...main, waiting: { count: 1, reason: "draft", first: "x" } }, { results: [one] });
  expect(says(both)).toEqual(["infra · main", "Mail reports", "1 result waits: your next prompt brings it", "1 prompt waits: your text is not sent", "Deliver now", "Alt+1"]);
});

test("a session that has no row in the tree is renamed here", () => {
  const html = draw(crew, { ...worker, name: "build" }, { renaming: true });
  expect(html.match(/<input[^>]*>/g)).toEqual([expect.stringContaining('value="build"')]);
  // An empty name shows the program's own title.
  expect(html).toContain('placeholder="DMARC reports"');
  expect(html).toContain('aria-label="Name of the session"');
});

test("a session's menu: rename, close, and a new session beside it, in its checkout or its folder", () => {
  expect(sessionMenu(worker).map((e) => e.label)).toEqual(["Rename", "Close", "New session in this checkout"]);
  expect(sessionMenu(session("x")).map((e) => e.label)).toEqual(["Rename", "Close", "New session in this folder"]);
  const labels = (more: Partial<FinishedSession>) => finishedMenu(finished("w@infra", more)).map((e) => e.label);
  expect(labels({ for: "m", kalfaAgent: "infra" })).toEqual(["Open the session that got its result", "Take away"]);
  expect(labels({ kalfaAgent: "infra" })).toEqual(["Start infra's main session", "Take away"]);
  expect(labels({})).toEqual(["Take away"]);
  expect(beside({ ...worker, dir: "/p/infra/sub" })).toEqual({ group: "infra", dir: "/p/infra" });
  expect(beside(session("x"))).toEqual({ group: "", dir: "/p/x" });
});
