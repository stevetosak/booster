import { describe, expect, test } from "vitest";
import type { AgentsTree, FinishedSession, Session } from "./core";
import { agent, finished, node, orchestrator, session, thread, tree } from "./fixtures";
import { treeView } from "./tree";
import { movesOf, stationsOf } from "./treeMoves";

const main: Session = { ...session("m@quay:idle"), kalfaRole: "main" };
const worker = (id: string, state = "working", by = "m"): Session => ({ ...session(`${id}@quay:${state}`), kalfaRole: "worker", startedBy: by });
const quay = (more: Parameters<typeof agent>[1]): AgentsTree => tree([agent("quay", { main: "m", ...more })]);
const at = (t: AgentsTree, live: Session[], ended: FinishedSession[] = []) => stationsOf(treeView(t, live, ended));
const workers = (...ids: string[]) => quay({ workers: ids.map((id) => node(id, { role: "worker" })) });

describe("what changed in the tree", () => {
  test("a worker that starts, under the session that started it", () => {
    expect(movesOf(at(workers(), [main]), at(workers("w"), [main, worker("w")]))).toEqual([{ kind: "start", id: "w", state: "working", over: "m" }]);
  });

  test("a worker that ends, under the session that got its result, and no word of it once its row goes", () => {
    const [works, over] = [at(workers("w"), [main, worker("w")]), at(workers("w"), [main], [finished("w@quay", { for: "o" })])];
    expect(movesOf(works, over)).toEqual([{ kind: "end", id: "w", state: "finished", over: "o" }]);
    expect(movesOf(over, at(workers(), [main]))).toEqual([]);
    expect(movesOf(at(workers(), [main]), over)).toEqual([]); // it ended before the tree showed it
  });

  test("a session that changes its state, and none for one that goes on", () => {
    const now = at(workers("w", "v"), [{ ...main, status: { state: "working", since: "" } }, worker("w", "waiting"), worker("v")]);
    expect(movesOf(at(workers("w", "v"), [main, worker("w"), worker("v")]), now)).toEqual([
      { kind: "turn", id: "m", state: "working", over: undefined },
      { kind: "turn", id: "w", state: "waiting", over: "m" },
    ]);
  });

  test("sees the sessions of an orchestrator, on a thread, of a Project and in a folder", () => {
    const all = [main, worker("o"), worker("ow", "working", "o"), { ...session("r@quay:idle") }, session("y@quay:idle"), session("f:idle")];
    const t = { ...quay({ orchestrators: [orchestrator("o", { started: [node("ow")] })], threads: [thread("t", { to: "quay", session: "r" })], yours: [node("y")] }), folders: [node("f")] };
    expect([...at(t, all).keys()].sort()).toEqual(["f", "m", "o", "ow", "r", "y"]);
  });

  test("a tree that comes back after a fault tells no starts", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g"];
    const full = at(workers(...ids), [{ ...main, status: { state: "working", since: "" } }, ...ids.map((id) => worker(id))]);
    expect(movesOf(at(workers(), [main]), full).map((m) => m.id)).toEqual(["m"]);
  });
});
