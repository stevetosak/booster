import { describe, expect, test } from "vitest";
import type { AgentsTree, BoardTask, Session, TreeAgent, TreeNode, TreeThread } from "./core";
import { session } from "./fixtures";
import { agentMoves, changesText, footOf, nowOf, readDue, repositoryName, starterOf, subagentLines, taskText, threadText, tokensText, toolText, treeView, type TreeRow } from "./tree";

const now = new Date("2026-12-12T11:00:00Z");
const node = (id: string, more: Partial<TreeNode> = {}): TreeNode => ({ id, started: [], ...more });
const task = (goal: string, more: Partial<BoardTask> = {}): BoardTask => ({ id: goal, goal, status: "open", updated: "", ...more });
const thread = (id: string, more: Partial<TreeThread> = {}): TreeThread => ({
  id, summary: `summary ${id}`, from: { agent: "work" }, to: "infra", status: "taken", hops: 1, last: { verb: "take", by: "infra", at: "2026-12-12T10:20:00Z" }, workers: [], ...more,
});
const agent = (name: string, more: Partial<TreeAgent> = {}): TreeAgent => ({
  name, store: `h/o/${name}`, systems: [], workers: [], threads: [], yours: [], repositories: [{ key: `h/o/${name}`, project: name, dir: `/p/${name}` }], ...more,
});
const tree = (agents: TreeAgent[], folders: TreeNode[] = []): AgentsTree => ({ agents, folders, readAt: "", problems: [], errors: [] });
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

test("the tree is read again while an agent works, after one did, and rarely at rest", () => {
  const rest = ["a@p:idle", "b@p:waiting"].map(session);
  const at = (readAt: number, movedAt: number) => ({ readAt, movedAt });
  expect(readDue(rest, at(100_000, 80_000), 160_000)).toBe(false);
  expect(readDue(rest, at(100_000, 95_000), 160_000)).toBe(true); // while kalfa was read
  expect(readDue(rest, at(100_000, 130_000), 160_000)).toBe(true);
  expect(readDue(rest, at(100_000, 80_000), 700_000)).toBe(true);
  expect(readDue(["a@p:working"].map(session), at(100_000, 80_000), 160_000)).toBe(true);
  expect(agentMoves(rest)).not.toBe(agentMoves(["a@p:idle", "b@p:idle"].map(session)));
});

describe("who started a session", () => {
  const live: Session[] = [
    { ...session("m@infra:idle"), kalfaAgent: "infra", kalfaRole: "main", title: "Mail reports" },
    { ...session("q@infra:idle"), kalfaAgent: "infra", kalfaRole: "request", startedBy: "wm" },
    { ...session("sh@infra"), title: "zsh" },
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
    expect(who("o")).toBe("the session: Other work");
    expect(who("sh")).toBe("you: from a shell");
    expect(who("gone")).toBe("a session that ended");
    expect(who(undefined)).toBe("you");
    expect(who(undefined, node("x", { role: "worker" }))).toBe("kalfa");
    expect(who(undefined, node("x", { role: "main" }))).toBe("booster: it keeps the Agent's main session live");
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

  test("idle, with what runs on in the background", () => {
    expect(at("idle")).toEqual({ words: "idle", age: "25 min" });
    expect(at("idle", {}, { background: 2 }).words).toBe("idle, 2 in the background");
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
  expect(threadText(thread("r", { waits: "operator", hops: 4 }), now)).toEqual({ status: "waits for you, hop 4", last: "kalfa request release r" });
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
