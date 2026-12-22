import { describe, expect, test } from "vitest";
import type { OverviewTask, Session, TreeAgent, TreeNode } from "./core";
import { agent, finished, node, orchestrator, overviewTask, past, project, session, shell, thread, tree } from "./fixtures";
import { ageOf, agentMoves, changesText, footOf, lastMove, nowOf, readDue, receiverOf, repositoryName, rowsOf, starterOf, subagentLines, taskText, threadText, tokensText, toolText, treeView, type TreeRow } from "./tree";

const now = new Date("2026-12-12T11:00:00Z");
const task = (goal: string, more: Partial<OverviewTask> = {}): OverviewTask => overviewTask(goal, { goal, updated: "", ...more });
const ids = (rows: TreeRow[]) => rows.map((r) => `${r.session.id}${r.end ? ` ${r.end}` : ""}${r.done ? " done" : ""}`);

describe("treeView", () => {
  test("a group is its main session, what it started, the threads it received, then the Operator's sessions", () => {
    const live = ["m@infra:idle", "w@infra:working", "c@doma:idle", "q@infra:idle", "t@infra:working", "y@infra:idle"].map(session);
    const infra = agent("infra", {
      main: "m",
      workers: [node("w", { role: "worker", started: [node("c")] })],
      threads: [thread("r1", { session: "q", workers: [node("t", { role: "worker" })] }), thread("r2")],
      yours: [node("y")],
    });
    const [g] = treeView(tree([infra]), live).groups;
    expect(g.main?.session.id).toBe("m");
    expect(ids(g.line)).toEqual(["w", "c doma"]); // what a worker started follows it
    expect(g.branches.map((b) => [b.key, b.target?.id, ids(b.rows)])).toEqual([
      ["r1", "q", ["t"]],
      ["r2", "m", []], // no session took it: the main one
      ["yours", undefined, ["y"]],
    ]);
  });

  test("a row names the repository only outside the Agent's store, and a folder in no Project", () => {
    const live = ["a@infra:idle", "b@doma:idle", "c:idle"].map(session);
    const rows = [node("a"), node("b"), node("c")];
    expect(ids(treeView(tree([agent("infra", { yours: rows })]), live).groups[0].branches[0].rows)).toEqual(["a", "b doma", "c x"]);
    expect(ids(treeView(tree([], rows), live).folders.rows)).toEqual(["a infra", "b doma", "c x"]);
  });

  test("a session that ended since the answer is left out, and what it started stays", () => {
    const g = treeView(tree([agent("infra", { main: "gone", workers: [node("w", { started: [node("c")] })] })]), [session("c@infra:idle")]).groups[0];
    expect(g.main).toBeUndefined();
    expect(ids(g.line)).toEqual(["c"]);
  });

  describe("an orchestrator", () => {
    const live = ["m@work:idle", "o@work:idle", "w@work:idle", "c@work:idle", "o2@work:idle", "r@work:idle", "i@infra:idle", "q@infra:idle"].map(session);
    const work = agent("work", {
      main: "m",
      orchestrators: [orchestrator("o", { started: [node("w", { role: "worker", started: [node("c")] })], sent: ["r2", "gone", "r1"] }), orchestrator("o2")],
      threads: [thread("in", { from: { agent: "infra" }, to: "work", session: "r" })],
      yours: [node("w2")],
    });
    const infra = agent("infra", { main: "i", threads: [thread("r1", { session: "q" }), thread("r2")] });
    const of = (sessions = live, a = work) => treeView(tree([a, infra]), sessions).groups;

    test("is a heading between the main session's workers and the threads, over its workers", () => {
      expect(of([...live, session("w2@work:idle")])[0].branches.map((b) => [b.key, b.lead?.session.id, ids(b.rows)])).toEqual([
        ["o", "o", ["w", "c"]],
        ["o2", "o2", []],
        ["in", undefined, []],
        ["yours", undefined, ["w2"]],
      ]);
    });

    test("has a line per thread it sent, which goes where the thread's own heading goes, and the thread stays there", () => {
      const [asks, asked] = of();
      const line = (l: { key: string; thread?: { id: string }; target?: Session }) => [l.key, l.thread?.id, l.target?.id];
      expect(asks.branches[0].sent.map(line)).toEqual([["sent r2", "r2", "i"], ["sent r1", "r1", "q"]]); // with no session on it, infra's main one
      expect(asked.branches.map(line)).toEqual([["r1", "r1", "q"], ["r2", "r2", "i"]]);
      expect([...asks.branches.slice(1), ...asked.branches].flatMap((b) => b.sent)).toEqual([]);
    });

    test("that ended leaves its workers in the main session's line", () => {
      const [g] = of(live.filter((s) => s.id !== "o"));
      expect(ids(g.line)).toEqual(["w", "c"]);
      expect(g.branches.map((b) => b.key)).toEqual(["o2", "in"]);
    });

    test("counts in the header as each other session, and the session on a thread it sent only under its own Agent", () => {
      const counts = (states: Record<string, string>) => of(live.map((s) => (states[s.id] ? session(`${s.id}@${s.project}:${states[s.id]}`) : s))).map((g) => g.count?.text);
      expect(counts({})).toEqual(["5 idle", "1 idle"]);
      expect(counts({ o: "waiting" })).toEqual(["1 waits", "1 idle"]);
      expect(counts({ o: "working", w: "working" })).toEqual(["2 working", "1 idle"]);
      expect(counts({ q: "waiting" })).toEqual(["5 idle", "1 waits"]);
    });

    test("that closed its Task dims and is in no count, as a worker", () => {
      const closed = (state: string) => of([session("m@work:idle"), session(`o@work:${state}`)], agent("work", { main: "m", orchestrators: [orchestrator("o", { task: task("t", { status: "closed" }) })] }))[0];
      expect([closed("idle").branches[0].lead?.done, closed("idle").count]).toEqual([true, null]);
      expect([closed("waiting").branches[0].lead?.done, closed("waiting").count?.text]).toEqual([false, "1 waits"]);
      expect([closed("asks").branches[0].lead?.done, closed("background").branches[0].lead?.done]).toEqual([false, false]);
    });
  });

  test("a worker that closed its Task dims, unless it works again", () => {
    const closed = (id: string, role: "worker" | undefined) => node(id, { role, task: task("t", { status: "closed" }) });
    const live = ["a@infra:idle", "b@infra:working", "c@infra:idle"].map(session);
    const view = treeView(tree([agent("infra", { workers: [closed("a", "worker"), closed("b", "worker"), closed("c", undefined)] })]), live);
    expect(view.groups[0].line.map((r) => r.done)).toEqual([true, false, false]);
  });

  test("the header counts the sessions that wait, else those that work, else the idle ones beside main", () => {
    const count = (states: string[], more: Partial<TreeAgent> = {}) => {
      const live = states.map((s, i) => session(`s${i}@infra:${s}`));
      const a = agent("infra", { main: "s0", workers: states.slice(1).map((_, i) => node(`s${i + 1}`)), ...more });
      return treeView(tree([a]), live).groups[0].count?.text;
    };
    expect(count(["working", "waiting", "working"])).toBe("1 waits");
    expect(count(["waiting", "waiting"])).toBe("2 wait");
    expect(count(["working", "working", "idle"])).toBe("2 working");
    expect(count(["working", "asks", "idle"])).toBe("1 waits");
    expect(count(["working", "background", "idle"])).toBe("2 working"); // the line of each says whether it is the agent
    expect(count(["idle", "background", "idle"])).toBe("1 working");
    expect(count(["idle", "idle", "idle"])).toBe("2 idle");
    expect(count(["idle"])).toBeUndefined();
    // The session on a thread counts too, once, also when it is the main one.
    expect(count(["idle", "waiting"], { workers: [], threads: [thread("r", { session: "s1" })] })).toBe("1 waits");
    expect(count(["waiting"], { threads: [thread("r", { session: "s0" })] })).toBe("1 waits");
  });

  test("a finished worker is in no count", () => {
    const done = node("w", { role: "worker", task: task("t", { status: "closed" }) });
    expect(treeView(tree([agent("infra", { main: "m", workers: [done] })]), ["m@infra:idle", "w@infra:idle"].map(session)).groups[0].count).toBeNull();
  });
});

describe("the recent past sessions", () => {
  const live = ["m@infra:idle", "o@infra:working", "w@infra:working", "y@infra:idle"].map(session);
  const infra = (...under: [string, string?][]) =>
    agent("infra", {
      main: "m",
      orchestrators: [orchestrator("o", { started: [node("w", { role: "worker" })] })],
      threads: [thread("r1")],
      yours: [node("y")],
      past: { sessions: under.map(([id, under]) => ({ ...past(`${id}@infra`), ...(under && { under }) })), all: 40 },
    });
  const places = (a: TreeAgent, ended: string[] = []) => {
    const [g] = treeView(tree([a]), live, ended.map((id) => finished(`${id}@infra`))).groups;
    return [...g.branches.map((b) => `${b.key}: ${b.past.map((s) => s.id)}`), `alone: ${g.past?.rows.map((s) => s.id)}`];
  };
  test("stand under what started them while that has a row, else at the foot of their group", () => {
    expect(places(infra(["a", "o"], ["b", "w"], ["c", "r1"], ["d", "y"], ["e", "m"], ["f", "gone"], ["g"]))).toEqual(["o: a,b", "r1: c", "yours: d", "alone: e,f,g"]);
  });
  test("never stand there twice: not one that lives, nor one whose row stays until its result is seen", () => {
    expect(places(infra(["w", "o"], ["z"], ["a"]), ["z"])).toEqual(["o: ", "r1: ", "yours: ", "alone: a"]);
  });
  test("are in no count, and none are there until they are asked for", () => {
    const [on] = treeView(tree([infra(["a"])]), live).groups;
    const [off] = treeView(tree([{ ...infra(), past: undefined }]), live).groups;
    expect(on.count).toEqual(off.count);
    expect(on.past?.all).toBe(40);
    expect(off.past).toBeNull();
  });
});

describe("a session that finished its work", () => {
  const live = ["m@infra:idle", "o@infra:idle", "a@infra:idle", "c@infra:idle"].map(session);
  const marks = (rows: TreeRow[]) => rows.map((r) => (r.finished ? `${r.session.id}: ${r.finished.finished.text}` : r.session.id));

  test("keeps its place in the line, with what it started after it, and is in no count", () => {
    const t = tree([agent("infra", { main: "m", workers: [node("a"), node("w", { started: [node("c")] })] })]);
    const before = treeView(t, [...live, session("w@infra:working")]).groups[0];
    const after = treeView(t, live, [finished("w@infra")]).groups[0];
    expect(marks(before.line)).toEqual(["a", "w", "c"]);
    expect(marks(after.line)).toEqual(["a", "w: result of w", "c"]);
    expect([before.count?.text, after.count?.text]).toEqual(["1 working", "2 idle"]);
    expect(marks(treeView(t, live).groups[0].line)).toEqual(["a", "c"]); // with its row taken away
  });

  test("stays under the orchestrator and the thread it worked for, and as an orchestrator over its workers", () => {
    const t = tree([agent("infra", { orchestrators: [orchestrator("o", { started: [node("w")] })], threads: [thread("r1", { session: "m", workers: [node("q")] })] })]);
    const of = (...f: string[]) => treeView(t, live.filter((s) => !f.includes(s.id)), f.map((id) => finished(`${id}@infra`))).groups[0].branches.map((b) => `${b.key}: ${marks(rowsOf(b)).join(", ")}`);
    expect(of("w", "q")).toEqual(["o: o, w: result of w", "r1: q: result of q"]);
    expect(of("o", "w")).toEqual(["o: o: result of o, w: result of w", "r1: "]);
  });

  test("in Folders counts for nothing", () => {
    const { folders } = treeView(tree([], [node("w")]), live, [finished("w")]);
    expect([marks(folders.rows), folders.count]).toEqual([["w: result of w"], null]);
  });

  test("names who got its result", () => {
    const t = tree([agent("infra", { main: "m", threads: [thread("r1", { session: "a" })] })]);
    const all: Session[] = live.map((s) => ({ ...s, kalfaAgent: "infra", title: `title ${s.id}`, kalfaRole: ({ m: "main", o: "orchestrator", a: "request" } as const)[s.id] }));
    const got = (id?: string) => receiverOf(finished("w@infra", { for: id }), t, all);
    expect(got("m")).toEqual({ who: "infra's main session", what: "title m" });
    expect(got("o")).toEqual({ who: "infra's orchestrator", what: "title o" });
    expect(got("a")).toEqual({ who: "infra's request session", what: "summary r1" });
    expect(got("c")).toEqual({ who: "the session", what: "title c" });
    expect([got(), got("gone")]).toEqual([null, null]);
  });
});

describe("a Project that no Agent owns", () => {
  const live = ["a@pier:idle", "b@quay:working", "f:idle", "g@gone:idle"].map(session);
  const split = (agents = [agent("quay")], projects = [project("quay"), project("pier")]) => treeView(tree(agents, [node("a", { started: [node("b"), node("f")] }), node("g")]), live, [], projects);
  const ids = (v: ReturnType<typeof split>) => [v.projects.map((g) => `${g.project.name}: ${g.rows.map((r) => r.session.id + r.end)}`), v.folders.rows.map((r) => r.session.id)];

  test("takes each session in it, whoever started it", () => {
    expect(ids(split([]))).toEqual([["quay: b", "pier: a"], ["f", "g"]]);
    expect(split([]).projects.map((g) => g.count?.text)).toEqual(["1 working", "1 idle"]);
  });

  test("is known by its repository's key before the core reads kalfa again", () => {
    const fresh = { ...project("harbour"), worktrees: [{ dir: "/p/harbour", key: "h/o/harbour" }] };
    const away = agent("harbour", { repositories: [{ key: "h/o/harbour" }] });
    expect(split([away], [fresh, project("pier")]).projects.map((g) => g.project.name)).toEqual(["pier"]);
  });
});

test("the tree is read again while an agent works, after one did, and rarely at rest", () => {
  const rest = ["a@p:idle", "b@p:waiting"].map(session);
  const at = (readAt: number, movedAt: number) => ({ readAt, movedAt });
  expect(readDue(rest, at(100_000, 80_000), 160_000)).toBe(false);
  expect(readDue(rest, at(100_000, 95_000), 160_000)).toBe(true); // while kalfa was read
  expect(readDue(rest, at(100_000, 130_000), 160_000)).toBe(true);
  expect(readDue(rest, at(100_000, 80_000), 700_000)).toBe(true);
  expect(readDue(["a@p:working"].map(session), at(100_000, 80_000), 160_000)).toBe(true);
  expect(readDue(["a@p:background", "b@p:asks"].map(session), at(100_000, 80_000), 160_000)).toBe(false); // a read costs, and a server can run for days
  expect(agentMoves(rest)).not.toBe(agentMoves(["a@p:idle", "b@p:idle"].map(session)));
});

describe("who started a session", () => {
  const live: Session[] = [
    { ...session("m@infra:idle"), kalfaAgent: "infra", kalfaRole: "main", title: "Mail reports" },
    { ...session("q@infra:idle"), kalfaAgent: "infra", kalfaRole: "request", startedBy: "wm" },
    { ...session("orc@infra:idle"), kalfaAgent: "infra", kalfaRole: "orchestrator", title: "Move the mail" },
    { ...shell("sh@infra"), title: "zsh" },
    { ...session("o@doma:idle"), title: "Other work" },
  ];
  const answer = tree([agent("infra", { main: "m", threads: [thread("r1", { session: "q" })] }), agent("work")]);
  const who = (startedBy: string | undefined, n: TreeNode = node("x")) => {
    const s = starterOf({ session: { ...session("x@infra:idle"), startedBy }, node: n, end: "", done: false }, answer, live);
    return [s.who, s.what].filter(Boolean).join(": ");
  };

  test("is another session, the Operator, kalfa, or booster for a main session", () => {
    expect(who("m")).toBe("infra's main session: Mail reports");
    expect(who("q")).toBe("infra's request session: summary r1");
    expect(who("orc")).toBe("infra's orchestrator: Move the mail");
    expect(who("o")).toBe("the session: Other work");
    expect(who("sh")).toBe("you: from a shell");
    expect(who("gone")).toBe("a session that ended");
    expect(who(undefined)).toBe("you");
    expect(who(undefined, node("x", { role: "worker" }))).toBe("kalfa");
    expect(who(undefined, orchestrator("x"))).toBe("kalfa");
    expect(who("m", orchestrator("x"))).toBe("infra's main session: Mail reports");
    expect(who(undefined, node("x", { role: "main" }))).toBe("booster: it keeps the main session of an Agent you opened");
  });

  test("is the thread for a request session, on either side of it", () => {
    expect(who("wm", node("x", { role: "request", thread: "r1" }))).toBe("the thread from work to infra: summary r1");
  });
});

describe("what a session does now", () => {
  const at = (state: string, more: Partial<Session> = {}, status = {}) => nowOf({ ...session(`a@infra:${state}`), ...more, status: { state: state as "idle", since: "2026-12-12T10:35:00Z", ...status } }, "/home/me", now);

  test("the tool it runs, since the tool began; with none it works", () => {
    expect(at("working", { tool: { name: "Bash", detail: "make check", since: "2026-12-12T10:57:00Z" } })).toEqual({ words: "Bash", code: "make check", age: "3 min" });
    expect(at("working", { tool: { name: "Edit", detail: "/p/infra/src/a.go", since: "2026-12-12T10:59:30Z" } })).toEqual({ words: "Edit", code: "src/a.go", age: "" });
    expect(at("working")).toEqual({ words: "works", age: "25 min" }); // pi says no more
  });

  test("what it waits for: the tool it asks about, or what the agent named", () => {
    const tool = { name: "Bash", detail: "npm test", since: "" };
    expect(at("waiting", { tool }, { detail: "Bash" })).toEqual({ words: "waits for you: Bash", code: "npm test", age: "25 min" });
    expect(at("waiting", { tool: { name: "AskUserQuestion", detail: "Which one?", since: "" } }, { detail: "AskUserQuestion" })).toEqual({ words: "waits for you: a question", text: "Which one?", age: "25 min" });
    expect(at("waiting", { tool }, { detail: "drive" }).words).toBe("waits for you: drive");
    expect(at("waiting").words).toBe("waits for you");
  });

  test("what its last text asks, since then, also while it works on something else", () => {
    const shown = { state: "waiting" as const, since: "2026-12-12T10:55:00Z", question: "Merge it?" };
    const asks = { words: "asks:", text: "Merge it?", age: "5 min" };
    expect(at("idle", { shown })).toEqual(asks);
    expect(at("working", { shown, tool: { name: "Bash", detail: "make check", since: "2026-12-12T10:57:00Z" } })).toEqual(asks);
    expect(at("waiting", { shown: { ...shown, detail: "drive" } }, { detail: "drive" }).words).toBe("waits for you: drive"); // what its program asks holds its turn
  });

  test("what runs on in the background, since its turn ended", () => {
    const shown = { state: "working" as const, since: "2026-12-12T10:35:00Z", background: 2 };
    expect(at("idle", { shown }, { background: 3 })).toEqual({ words: "works, 2 in background", age: "25 min" });
  });

  test("idle, or not there yet", () => {
    expect(at("idle")).toEqual({ words: "idle", age: "25 min" });
    expect(at("starting").words).toBe("starts");
    expect(nowOf({ ...session("a@infra"), kind: "claude" }, "/home/me", now).words).toBe("nothing reported yet");
  });

  test("a tool's words", () => {
    const say = (name: string, detail?: string) => toolText({ name, detail, since: "" }, "/p/infra", "/home/me");
    expect(say("mcp__drive__search", "x")).toEqual({ words: "drive", code: "search" });
    expect(say("Agent", "reads the styles")).toEqual({ words: "a subagent", text: "reads the styles" });
    expect(say("Write", "/home/me/.zshrc")).toEqual({ words: "Write", code: "~/.zshrc" });
    expect(say("Bash", "/p/infra/run.sh")).toEqual({ words: "Bash", code: "/p/infra/run.sh" }); // a command stays as it is
    expect(say("WebFetch", "https://go.dev")).toEqual({ words: "WebFetch", code: "https://go.dev" });
    expect(say("Edit")).toEqual({ words: "Edit" });
  });
});

test("a context in tokens", () => {
  expect([0, 999, 104_300, 999_499, 999_500, 1_240_000].map(tokensText)).toEqual(["0 tokens", "999 tokens", "104k tokens", "999k tokens", "1.0M tokens", "1.2M tokens"]);
});

test("a checkout's changes", () => {
  const file = (added: number, removed: number) => ({ path: "a", status: "modified" as const, added, removed });
  expect(changesText({ dir: "", since: "main", files: [file(3, 1), file(4, 0)] })).toEqual({ text: "2 files +7 -1", since: "since main" });
  expect(changesText({ dir: "", files: [file(1, 0)] })).toEqual({ text: "1 file +1 -0", since: "not committed" });
  expect(changesText({ dir: "", since: "main", files: [] })).toEqual({ text: "none", since: "" });
  expect(changesText({ dir: "", files: [], error: "no git" }).text).toBe("cannot be read");
});

test("the running subagents first, then the last ended ones, and how many more", () => {
  const ended = (id: string, minute: number) => ({ id, type: "Explore", started: "2026-12-12T10:00:00Z", ended: `2026-12-12T10:${minute}:00Z` });
  const { lines, more } = subagentLines([ended("a", 10), ended("b", 50), ended("c", 30), ended("d", 40), { id: "r", type: "Plan", task: "plans it", started: "2026-12-12T10:58:00Z" }], now);
  expect(lines.map((l) => `${l.id} ${l.running ? "runs" : "-"} ${l.type} ${l.age}`)).toEqual(["r runs Plan 2 min", "b - Explore ended 10 min ago", "d - Explore ended 20 min ago", "c - Explore ended 30 min ago"]);
  expect(more).toBe(1);
  expect(subagentLines(undefined, now)).toEqual({ lines: [], more: 0 });
});

test("a Task with its last Section", () => {
  expect(taskText(task("g", { sectionTitles: ["one", "two"] }))).toEqual({ goal: "g", note: "last Section: two" });
  expect(taskText(task("g", { status: "closed", sectionTitles: ["one"] })).note).toBe("closed; last Section: one");
  expect(taskText(task("g")).note).toBe("");
});

test("a thread's status and whose move it is", () => {
  expect(threadText(thread("r"), now)).toEqual({ status: "taken", last: "infra took it 40 min ago; infra's move" });
  expect(threadText(thread("r", { status: "question", hops: 2, last: { verb: "ask", by: "infra", at: "2026-12-12T10:59:50Z" } }), now)).toEqual({ status: "question, hop 2", last: "infra asked back; work's move" });
  expect(threadText(thread("r", { waits: "operator", release: "kalfa request release r", hops: 4 }), now)).toEqual({ status: "waits for you, hop 4", last: "kalfa request release r" });
});

test("the foot names three repositories and counts the rest, but never only one", () => {
  const list = ["a", "b", "c", "d", "e"].map((n) => ({ key: `h/o/${n}` }));
  const foot = (n: number, all = false) => {
    const { named, more } = footOf(list.slice(0, n), all);
    return `${named.map(repositoryName).join(" ")} +${more}`;
  };
  expect([foot(2), foot(4), foot(5), foot(5, true)]).toEqual(["a b +0", "a b c d +0", "a b c +2", "a b c d e +0"]);
  expect(repositoryName({ key: "h/o/hetzner-cloud-infra", project: "cloud-infra" })).toBe("cloud-infra");
});

test("lastMove names the Operator as you", () => {
  expect(lastMove(thread("t", { last: { verb: "release", by: "operator", at: "" } }))).toBe("you released it");
  expect(lastMove(thread("t", { last: { verb: "drop", by: "kalfa", at: "" } }))).toBe("kalfa drop");
});

test("ageOf", () => {
  expect(["2026-12-12T10:59:30Z", "2026-12-12T10:54:00Z", "2026-12-12T08:00:00Z", "2026-12-09T11:00:00Z", "2026-12-12T11:00:05Z"].map((t) => ageOf(t, now))).toEqual(["now", "6 min", "3 h", "3 d", "now"]);
  expect(ageOf("", now)).toBe("");
});
