import { describe, expect, test } from "vitest";
import { activityOf, narrowed, type Activity, type Line } from "./activity";
import type { ActivityEvent, Session } from "./core";
import { agent, session, thread, tree } from "./fixtures";

const now = new Date(2026, 11, 12, 15, 0);
const at = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m).toISOString();
const live: Session[] = [
  { ...session("m@infra:idle"), title: "Mail", kalfaAgent: "infra", kalfaRole: "main" },
  { ...session("w@infra:working"), title: "DMARC reports", kalfaRole: "worker" },
];
const of = (events: ActivityEvent[], members = live) => activityOf(tree([agent("infra", { main: "m", activity: events })]), "infra", members, live, "/home/me", now);
/** A line as the screen has it, with the session it opens. */
const told = (l: Line) => [l.time, l.title, l.by && `(${l.by})`, l.code && `\`${l.code}\``, `> ${l.session ?? "-"}`].filter(Boolean).join(" ");
const lines = (a: Activity) => a.days.flatMap((d) => [`# ${d.name}`, ...d.lines.map(told)]);
const tips = (a: Activity) => a.days.flatMap((d) => d.lines.map((l) => l.tip));
const signs = (a: Activity) => a.days.flatMap((d) => d.lines.map((l) => l.sign)).join(" ");
const moved = (verb: string, by: string): ActivityEvent => ({ kind: "thread", at: at(12, 9, 0), session: { id: "m" }, thread: { id: "r", summary: "open a port", from: "work", to: "infra", verb, by } });

describe("what the sessions did", () => {
  test("a line for each, under its day, that opens its session while it lives", () => {
    const w = { id: "w", role: "worker" as const };
    const gone = { id: "gone", kind: "claude" as const, role: "worker" as const, name: "Old work" };
    const a = of([
      { kind: "task", at: at(12, 14, 5), session: w, task: "Read the reports" },
      { kind: "section", at: at(12, 9, 30), session: w, section: "The mailbox", task: "Read the reports" },
      { kind: "start", at: at(12, 9, 1), session: w, by: { id: "m", role: "main" }, place: "infra" },
      { kind: "section", at: at(11, 23, 59), session: gone, section: "The end" },
      { kind: "section", day: "2026-12-11", session: gone, section: "The start" },
      { kind: "start", at: at(2, 8, 0), session: { id: "m", role: "main" }, place: "infra" },
      { kind: "section", session: undefined, section: "Long ago" },
    ]);
    expect(lines(a)).toEqual([
      "# Today", "14:05 Read the reports (DMARC reports) > w", "09:30 The mailbox (DMARC reports) > w", "09:01 DMARC reports (worker, started by main) > w",
      "# Yesterday", "23:59 The end (Old work) > -", "The start (Old work) > -",
      "# 2 Dec", "08:00 Mail (main session) > m",
      "# Day not known", "Long ago > -",
    ]);
    expect(tips(a)).toEqual([
      "DMARC reports closed its Task: Read the reports", "DMARC reports closed the Section The mailbox\nTask: Read the reports", "main started a worker in infra: DMARC reports",
      "Old work closed the Section The end\nIts session ended", "Old work closed the Section The start\nIts session ended",
      "main started in infra: Mail",
      "a session closed the Section Long ago\nIts session ended",
    ]);
  });

  test("a line keeps its key when another one comes before it", () => {
    const events: ActivityEvent[] = [{ kind: "section", at: at(12, 9, 0), section: "One" }, { kind: "start", at: at(12, 8, 0), session: { id: "s" } }, moved("take", "infra"), moved("take", "infra")];
    const keys = (more: ActivityEvent[]) => of([...more, ...events]).days.flatMap((d) => d.lines.map((l) => l.key));
    const before = keys([]);
    expect(new Set(before).size).toBe(4);
    expect(keys([{ kind: "section", at: at(12, 10, 0), section: "Two" }]).slice(1)).toEqual(before);
  });

  test("a session that the Operator started, also from a shell, and one that kalfa did", () => {
    const start = (more: Partial<ActivityEvent>): ActivityEvent => ({ kind: "start", at: at(12, 9, 0), session: { id: "s", kind: "pi" }, place: "infra", ...more });
    expect(lines(of([start({}), start({ by: { id: "sh", kind: "shell" } }), start({ session: { id: "q", role: "request", name: "Ports" } })])).slice(1)).toEqual([
      "09:00 pi (session, started by you) > -", "09:00 pi (session, started by you) > -", "09:00 Ports (request session, started by kalfa) > -",
    ]);
  });

  test("a session of another Agent by that Agent, for both have a main session", () => {
    const start = (by: ActivityEvent["by"]): ActivityEvent => ({ kind: "start", at: at(12, 9, 0), session: { id: "q", role: "request", name: "Ports" }, by, place: "infra" });
    const said = (by: ActivityEvent["by"]) => [lines(of([start(by)]))[1], tips(of([start(by)]))[0]];
    expect(said({ id: "x", agent: "work", role: "main" })).toEqual(["09:00 Ports (request session, started by work) > -", "work started a request session in infra: Ports\nIts session ended"]);
    expect(said({ id: "x", agent: "infra", role: "main" })[0]).toBe("09:00 Ports (request session, started by main) > -");
  });

  test("an orchestrator by its name, with its role in the tip, since an Agent may have several", () => {
    const o = { id: "o", kind: "claude" as const, agent: "infra", role: "orchestrator" as const, name: "Move the mail" };
    const asks: Session = { ...session("o@infra:waiting"), title: "Move the mail", kalfaAgent: "infra", kalfaRole: "orchestrator" };
    const events: ActivityEvent[] = [
      { kind: "task", at: at(12, 14, 0), session: o, task: "The mail moves" },
      { kind: "section", at: at(12, 13, 0), session: o, section: "The parts" },
      { kind: "start", at: at(12, 12, 0), session: { id: "w2", role: "worker", name: "The mailbox" }, by: o, place: "infra" },
      { kind: "start", at: at(12, 11, 0), session: o, by: { id: "m", role: "main" }, place: "infra" },
    ];
    const a = of(events, [asks]);
    expect(lines(a)).toEqual([
      "# Today", "14:00 The mail moves (Move the mail) > -", "13:00 The parts (Move the mail) > -",
      "12:00 The mailbox (worker, started by Move the mail) > -", "11:00 Move the mail (orchestrator, started by main) > -",
    ]);
    expect(signs(a)).toBe("task section start lead");
    expect(tips(a)[2]).toBe("orchestrator Move the mail started a worker in infra: The mailbox\nIts session ended");
    expect(tips(a)[3]).toBe("main started an orchestrator in infra: Move the mail\nIts session ended");
    expect(a.waiting.map((l) => [l.title, l.by, l.tip])).toEqual([["Move the mail", "waits for you", "orchestrator Move the mail waits for you"]]);
  });

  test("a thread's move names who made it", () => {
    const said = (verb: string, by: string) => lines(of([moved(verb, by)]))[1].slice(6);
    expect(said("request", "work")).toBe("work asked infra (open a port) > m");
    expect(said("take", "infra")).toBe("infra took the request (open a port) > m");
    expect(said("ask", "infra")).toBe("infra asked back (open a port) > m");
    expect(said("answer", "infra")).toBe("infra answered (open a port) > m");
    expect(said("release", "operator")).toBe("you released the request (open a port) > m");
    expect(said("done", "work")).toBe("work closed the request (open a port) > m");
    expect(said("later", "work")).toBe("work later (open a port) > m"); // a verb that booster does not know
    expect(tips(of([moved("take", "infra")]))).toEqual(["infra took the request: open a port\nwork → infra"]);
    expect(signs(of([moved("request", "work"), moved("take", "infra"), moved("release", "operator")]))).toBe("got sent sent");
  });

  test("a Project that no Agent owns has its own lines, and Folders the ones of no Project", () => {
    const t = tree([], [], { activity: [{ kind: "start", at: at(12, 9, 0), session: { id: "a" }, place: "pier", project: "pier" }, { kind: "start", at: at(12, 9, 0), session: { id: "b" }, place: "tmp" }] });
    const lines = (project?: string) => activityOf(t, undefined, [], [], "/home/me", now, project).days.flatMap((d) => d.lines.map((l) => l.key)).length;
    expect([lines("pier"), lines("crane"), lines()]).toEqual([1, 0, 1]);
  });

  test("the sessions that no Agent owns have their own, and an Agent that is gone has none", () => {
    const t = tree([agent("infra")], [], { activity: [{ kind: "start", at: at(12, 9, 0), session: { id: "f", name: "Draft" }, place: "tmp" }] });
    const days = (name?: string) => lines(activityOf(t, name, [], live, "/home/me", now));
    expect(days()).toEqual(["# Today", "09:00 Draft (session, started by you) > -"]);
    const main: Session = { ...live[0], status: { state: "waiting", since: at(12, 14, 0) } };
    expect(activityOf(t, undefined, [main], live, "/home/me", now).waiting.map(told)).toEqual(["14:00 Mail (waits for you) > m"]); // its role says nothing with no Agent
    expect(days("infra")).toEqual([]);
    expect(days("gone")).toEqual([]);
    expect(activityOf(null, undefined, [], live, "/home/me", now)).toEqual({ waiting: [], days: [] });
  });
});

describe("what waits for the Operator", () => {
  const waits = (detail: string | undefined, tool?: Session["tool"]): Session => ({ ...live[1], status: { state: "waiting", since: at(12, 14, 58), detail }, tool });
  const asks = (s: Session) => of([], [s]).waiting.map(told)[0];

  test("an agent's question, with its words, or the tool that it wants a yes for", () => {
    expect(asks(waits("AskUserQuestion", { name: "AskUserQuestion", detail: "Which mailbox?", since: "" }))).toBe("14:58 DMARC reports (Which mailbox?) > w");
    expect(asks(waits("Bash", { name: "Bash", detail: "make check", since: "" }))).toBe("14:58 DMARC reports (asks to run) `make check` > w");
    expect(asks(waits("Edit", { name: "Edit", detail: "/p/infra/a.go", since: "" }))).toBe("14:58 DMARC reports (asks to use Edit) `a.go` > w");
    expect(asks(waits("Which one?", { name: "Read", detail: "/x", since: "" }))).toBe("14:58 DMARC reports (waits for you: Which one?) > w");
    expect(asks(waits("AskUserQuestion"))).toBe("14:58 DMARC reports (asks you a question) > w"); // the tool's report comes later
    expect(asks(waits("start"))).toBe("14:58 DMARC reports (waits for you at its start) > w");
    expect(asks(waits(undefined))).toBe("14:58 DMARC reports (waits for you) > w");
    expect(of([], [waits("Bash", { name: "Bash", detail: "make check", since: "" })]).waiting[0].tip).toBe("DMARC reports asks to run make check");
  });

  test("what its last text asks, since then, and not what runs in the background", () => {
    const status = { state: "idle" as const, since: at(12, 14, 30), background: 1 };
    expect(asks({ ...live[1], status, shown: { state: "waiting", since: at(12, 14, 10), question: "Merge it?" } })).toBe("14:10 DMARC reports (Merge it?) > w");
    expect(asks({ ...live[1], status, shown: { ...status, state: "working" } })).toBeUndefined();
  });

  test("it goes when it is answered", () => expect(of([]).waiting).toEqual([]));

  test("a thread that waits for a release, for both its Agents", () => {
    const t = tree([agent("infra", { main: "m", threads: [thread("r1", { waits: "operator", last: { verb: "request", by: "work", at: at(11, 9, 0) } }), thread("r2")] }), agent("work", { main: "gone" }), agent("doma")]);
    const held = (name: string) => activityOf(t, name, [], live, "/home/me", now).waiting;
    expect(held("infra").map(told)).toEqual(["11 Dec work (waits for your release to ask infra: summary r1) > m"]);
    expect(held("work")).toHaveLength(1);
    expect(held("doma")).toEqual([]);
  });
});

test("the feed narrows to one kind, with no empty day", () => {
  const waiting = { ...live[1], status: { state: "waiting" as const, since: at(12, 14, 0) } };
  const all = of([{ kind: "section", at: at(12, 9, 0), section: "One" }, { kind: "start", at: at(11, 9, 0) }, moved("take", "infra")], [waiting]);
  const kinds = (a: Activity) => [...a.waiting.map((l) => l.kind), ...a.days.flatMap((d) => [d.name, ...d.lines.map((l) => l.kind)])];
  expect(narrowed(all, "all")).toBe(all);
  expect(kinds(narrowed(all, "waiting"))).toEqual(["waiting"]);
  expect(kinds(narrowed(all, "section"))).toEqual(["Today", "section"]);
  expect(kinds(narrowed(all, "task"))).toEqual([]);
  expect(kinds(narrowed(all, "thread"))).toEqual(["Today", "thread"]);
});
