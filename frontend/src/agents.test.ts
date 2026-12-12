import { describe, expect, test } from "vitest";
import { ageOf, agentsBand, lastMove, metaOf } from "./agents";
import type { BoardAgent, BoardAgents, BoardThread } from "./core";
import { session } from "./fixtures";

const reading = { readAt: "2026-12-11T11:00:00Z", problems: [], errors: [] };
const now = new Date("2026-12-11T11:00:00Z");
const agent = (name: string, more: Partial<BoardAgent> = {}): BoardAgent => ({ name, repositories: [], systems: [], sessions: [], ...more });
const thread = (id: string, more: Partial<BoardThread> = {}): BoardThread => ({
  id, summary: `summary ${id}`, from: { agent: "work" }, to: "infra", status: "open", hops: 1, last: { verb: "request", by: "work", at: "2026-12-11T10:50:00Z" }, ...more,
});
const agents = (list: BoardAgent[], threads: BoardThread[] = [], more: Partial<BoardAgents> = {}): BoardAgents => ({ agents: list, threads, ...reading, ...more });

const infra = agent("infra", { store: "github.com/o/hetzner-cloud-infra", repositories: ["github.com/o/hetzner-cloud-infra"], systems: ["cluster", "DNS"], sessions: [{ id: "im", role: "main" }] });
const kalfa = agent("kalfa", { store: "github.com/o/kalfa", repositories: ["github.com/o/kalfa"], sessions: [{ id: "km", role: "main" }, { id: "kw", role: "worker" }, { id: "gone" }] });
const work = agent("work", { repositories: ["github.com/o/a", "github.com/o/b", "github.com/o/c", "github.com/o/d"], sessions: [{ id: "ws" }] });
const live = ["im@infra:waiting", "km@kalfa:idle", "kw@booster:working", "ws@doma:idle"].map(session);

describe("agentsBand", () => {
  test("no band without Agents", () => {
    expect(agentsBand(undefined, live, "/home/me", now)).toBeNull();
    expect(agentsBand(agents([]), live, "/home/me", now)).toBeNull();
  });

  test("a head per Agent in the registry's order, with its live sessions as marks", () => {
    const band = agentsBand(agents([infra, kalfa, work], [thread("t1")]), live, "/home/me", now)!;
    expect(band.heads.map((h) => [h.name, h.yours, h.threads, h.marks.map((m) => `${m.role ?? "-"} ${m.place} ${m.state}`)])).toEqual([
      ["infra", true, 1, ["main infra waiting"]],
      ["kalfa", false, 0, ["main kalfa idle", "worker booster working"]],
      ["work", false, 1, ["- doma idle"]],
    ]);
    expect(band.heads[0].marks[0].tip).toBe("main — waits for you");
  });

  test("an Agent's head is the Operator's when one of its threads waits for the release", () => {
    const band = agentsBand(agents([kalfa, work], [thread("t", { to: "kalfa", waits: "operator", hops: 4 })]), live, "/home/me", now)!;
    expect(band.heads.map((h) => h.yours)).toEqual([true, true]);
  });

  test("each thread once, the ones that wait for the Operator first, then the last moved first", () => {
    const band = agentsBand(
      agents([infra, kalfa, work], [
        thread("old", { last: { verb: "take", by: "infra", at: "2026-12-11T09:00:00Z" }, status: "taken" }),
        thread("new", { last: { verb: "ask", by: "kalfa", at: "2026-12-11T10:58:00Z" }, status: "question", to: "kalfa" }),
        thread("held", { waits: "operator", hops: 4, last: { verb: "request", by: "work", at: "2026-12-11T08:00:00Z" } }),
      ]),
      live, "/home/me", now,
    )!;
    expect(band.lines.map((l) => [l.thread.id, l.status, l.last, l.age])).toEqual([
      ["held", "waits for you", "hop 4: kalfa request release held", "3 h"],
      ["new", "question", "kalfa asked back · work's move", "2 min"],
      ["old", "taken", "infra took it · infra's move", "2 h"],
    ]);
  });

  test("a thread goes to the session whose move it is", () => {
    const from = { agent: "work", session: { host: "booster", id: "ws" } };
    const target = (t: BoardThread) => agentsBand(agents([infra, kalfa, work], [t]), live, "/home/me", now)!.lines[0].target?.id;
    // The receiver's move: the session that took it, else its request session, else its main session.
    expect(target(thread("a", { from, status: "taken", taker: { host: "booster", id: "km" } }))).toBe("km");
    expect(target(thread("b", { from, status: "open" }))).toBe("im");
    expect(target(thread("c", { from, status: "taken", taker: { host: "booster", id: "ended" } }))).toBe("im");
    expect(target(thread("r", { from, status: "open", sessions: { receiver: { host: "booster", id: "kw" } } }))).toBe("kw");
    expect(target(thread("s", { from, status: "taken", taker: { host: "booster", id: "ended" }, sessions: { receiver: { host: "booster", id: "kw" } } }))).toBe("kw");
    // The asker's move: the asking session, else its request session, else the asker's main session; work has none.
    expect(target(thread("d", { from, status: "question" }))).toBe("ws");
    expect(target(thread("e", { from: { agent: "kalfa" }, status: "answered" }))).toBe("km");
    expect(target(thread("q", { from: { agent: "kalfa", session: { host: "booster", id: "ended" } }, sessions: { asker: { host: "booster", id: "kw" } }, status: "answered" }))).toBe("kw");
    expect(target(thread("f", { from: { agent: "work", session: { host: "herdr", id: "ws" } }, status: "answered" }))).toBeUndefined();
    // One that waits for the Operator shows who asked.
    expect(target(thread("g", { from, waits: "operator" }))).toBe("ws");
  });

  test("a query narrows the threads, and the heads to those it names or that a shown thread joins", () => {
    const list = agents([infra, kalfa, work], [thread("t1", { summary: "Open port 587" }), thread("t2", { summary: "A DNS record", from: { agent: "kalfa" } })], { errors: ["kalfa request list: no"] });
    const band = agentsBand(list, live, "/home/me", now, "port")!;
    expect([band.heads.map((h) => h.name), band.lines.map((l) => l.thread.id), band.faults]).toEqual([["infra", "work"], ["t1"], []]);
    expect(agentsBand(list, live, "/home/me", now, "kalfa")!.heads.map((h) => h.name)).toEqual(["infra", "kalfa"]);
    expect(agentsBand(list, live, "/home/me", now, "nothing")).toBeNull();
    expect(agentsBand(list, live, "/home/me", now)!.faults).toEqual(["kalfa request list: no"]);
  });
});

test("metaOf: the store, then the systems, else the repositories", () => {
  expect([infra, kalfa, work].map(metaOf)).toEqual(["store hetzner-cloud-infra · cluster, DNS", "store kalfa · kalfa", "no store, so no main session · a, b, c +1"]);
  expect(metaOf(agent("bare", { systems: null }))).toBe("no store, so no main session");
});

test("lastMove names the Operator as you", () => {
  expect(lastMove(thread("t", { last: { verb: "release", by: "operator", at: "" } }))).toBe("you released it");
  expect(lastMove(thread("t", { last: { verb: "drop", by: "kalfa", at: "" } }))).toBe("kalfa drop");
});

test("ageOf", () => {
  expect(["2026-12-11T10:59:30Z", "2026-12-11T10:54:00Z", "2026-12-11T08:00:00Z", "2026-12-08T11:00:00Z", "2026-12-11T11:00:05Z"].map((t) => ageOf(t, now))).toEqual(["now", "6 min", "3 h", "3 d", "now"]);
  expect(ageOf("", now)).toBe("");
});
