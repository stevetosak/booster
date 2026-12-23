import { describe, expect, test } from "vitest";
import type { Session } from "./core";
import { agentToOpen, checkoutsOf, crewOf, membersOf, seatOf, startPlaces, type Crew } from "./crew";
import { agent, finished, node, orchestrator, project, session, thread, tree } from "./fixtures";
import { groupsOf } from "./model";
import { treeView } from "./tree";

const projects = ["infra", "doma", "booster", "lone"].map((n) => project(n));
const live = ["m@infra:idle", "w@infra:working", "q@infra:idle", "t@doma:idle", "y@infra:idle", "k@booster:idle", "x:idle", "l@lone:idle", "ls@lone:idle"].map(session);
const view = treeView(
  tree(
    [
      agent("infra", {
        main: "m", workers: [node("w")], threads: [thread("r1", { session: "q", workers: [node("t")] }), thread("r2", { session: "m" })], yours: [node("y")],
        repositories: ["infra", "doma"].map((p) => ({ key: p, project: p })),
      }),
      agent("finki", { store: undefined, repositories: [{ key: "booster", project: "booster" }], yours: [node("k")] }),
    ],
    [node("x"), node("l")],
  ),
  live,
);
const crew = (id: string | null, group = live.find((s) => s.id === id)?.project ?? "", v: typeof view | null = view) =>
  crewOf(v, groupsOf({ projects, sessions: live }).find((g) => g.key === group)!, live.find((s) => s.id === id) ?? null);
/** A crew in short: the Agent, its main session, the others. */
const short = (c: Crew) => `${c.agent?.name ?? "-"}/${c.main?.id ?? "-"}: ${c.others.map((s) => s.id).join(" ")}`;

describe("the crew of the agents' room", () => {
  test("is the Agent's, in the tree's order, with the session on a thread at its heading", () => {
    for (const id of ["m", "w", "q", "t", "y"]) expect(short(crew(id))).toBe("infra/m: w q t y");
  });

  test("has an orchestrator and its workers between the main session's workers and the threads, and not the sessions it asked", () => {
    const all = ["m@infra:idle", "w@infra:idle", "o@infra:waiting", "ow@infra:idle", "q@infra:idle", "d@doma:idle"].map(session);
    const asks = agent("infra", { main: "m", workers: [node("w")], orchestrators: [orchestrator("o", { started: [node("ow")], sent: ["r2"] })], threads: [thread("r1", { session: "q" })] });
    const v = treeView(tree([asks, agent("doma", { threads: [thread("r2", { to: "doma", session: "d" })] })]), all);
    const of = (id: string) => short(crewOf(v, null, all.find((s) => s.id === id)!));
    for (const id of ["m", "o", "ow"]) expect(of(id)).toBe("infra/m: w o ow q");
    expect(of("d")).toBe("doma/-: d");
  });

  test("leaves out a worker that finished: the keys have no session to go to", () => {
    const v = treeView(tree([agent("infra", { main: "m", workers: [node("w"), node("e")], yours: [node("y")] })]), live, [finished("e@infra")]);
    expect(short(crew("m", "infra", v))).toBe("infra/m: w y");
  });

  test("of a Project with no session is the owner's of the Project", () => {
    expect(short(crew(null, "doma"))).toBe("infra/m: w q t y");
  });

  test("of a session that the tree does not have yet is the Agent's that it names", () => {
    const fresh = { ...session("n@booster:starting"), kalfaAgent: "infra" };
    expect(short(crewOf(view, groupsOf({ projects, sessions: live }).find((g) => g.key === "booster")!, fresh))).toBe("infra/m: w q t y");
  });

  test("of a Project that no Agent owns is in the tree's order, then what the tree has not placed, without another Agent's", () => {
    const all = [...["ls@lone:idle", "l@lone:idle", "n@lone:starting", "w@lone:idle"].map(session)];
    const v = treeView(tree([agent("infra", { workers: [node("w")] })], [node("l", { started: [node("ls")] })]), all, [], projects);
    const group = groupsOf({ projects, sessions: all }).find((g) => g.key === "lone")!;
    for (const s of [all[0], null]) expect(short(crewOf(v, group, s))).toBe("-/-: l ls n");
  });

  test("with no Agent, or with no tree, is the group's", () => {
    expect(short(crew("l"))).toBe("-/-: l ls");
    expect(short(crew("ls"))).toBe("-/-: l ls");
    expect(short(crew("x"))).toBe("-/-: x");
    expect(short(crew("w", "infra", null))).toBe("-/-: m w q y");
  });
});

test("Alt+1 is the main session, also when there is none, and the others follow", () => {
  const seats = (c: Crew) => [0, 1, 2, 9].map((i) => seatOf(c, i)?.id ?? "-").join(" ");
  expect(seats(crew("y"))).toBe("m w q -");
  expect(seats(crew("k"))).toBe("- k - -"); // an Agent with no store has no main session
  expect(seats(crew("l"))).toBe("l ls - -");
  expect(membersOf(crew("y")).map((s) => s.id)).toEqual(["m", "w", "q", "t", "y"]);
});

test("a row of Switch Project opens the Agent whose store it is, while that one has no main session", () => {
  const main: Session = { ...session("m@infra:idle"), kalfaAgent: "infra", kalfaRole: "main" };
  const worker: Session = { ...session("w@infra:working"), kalfaAgent: "infra", kalfaRole: "worker" };
  const all = tree([
    agent("infra", { repositories: ["infra", "doma"].map((p) => ({ key: `h/o/${p}`, project: p })) }),
    agent("finki", { store: undefined }),
  ]);
  const opens = (project: string, live = [worker]) => agentToOpen(all, project, live)?.name;
  expect(opens("infra")).toBe("infra");
  expect(opens("infra", [worker, main])).toBeUndefined();
  expect(opens("doma")).toBeUndefined(); // its main session would be in another Project
  expect(opens("finki")).toBeUndefined(); // no store
  expect(opens("")).toBeUndefined(); // Folders
});

test("a new session starts under the mark of its Agent's own Project, and names each other one", () => {
  const three = [project("infra"), project("doma"), project("quay")];
  const starts = (repositories: string[], owned = true) => {
    const from = startPlaces(groupsOf({ projects: three, sessions: [] }).find((g) => g.key === "doma")!, owned ? agent("infra", { repositories: repositories.map((p) => ({ key: `h/o/${p}`, project: p })) }) : undefined, three, undefined)!;
    return [`${from.name}, mark of ${from.project}`, ...from.places.map((p) => [p.repository, p.label].filter(Boolean).join(" "))];
  };
  expect(starts(["infra", "doma"])).toEqual(["infra, mark of infra", "doma main", "main"]);
  expect(starts(["doma", "quay"])).toEqual(["infra, mark of doma", "doma main", "quay main"]); // its own repository is not in booster
  expect(starts(["doma"])).toEqual(["infra, mark of doma", "main"]);
  expect(starts([], false)).toEqual(["doma, mark of doma", "main"]); // no Agent owns it
});

describe("the checkouts of the code room's picker", () => {
  const several = [project("p", "wt"), project("q")];
  const rows = (own: string, owner: ReturnType<typeof agent> | undefined) =>
    checkoutsOf(several.find((p) => p.name === own)!, owner, several, [session("a@p:idle"), session("b@p:idle"), { ...session("c@p:idle"), worktree: "/p/p-wt" }]).map((r) => `${r.project} ${r.branch} ${r.agents}`);
  const owner = agent("infra", { repositories: ["q", "gone", "p"].map((p) => ({ key: p, project: p })) });

  test("are those of every repository of the Agent, in one order whichever shows", () => {
    for (const own of ["p", "q"]) expect(rows(own, owner)).toEqual(["q main 0", "p main 2", "p wt 1"]);
  });

  test("are the Project's own when no Agent owns it, and come first when the Agent does not", () => {
    expect(rows("p", undefined)).toEqual(["p main 2", "p wt 1"]);
    expect(rows("p", agent("finki", { repositories: [{ key: "q", project: "q" }] }))).toEqual(["p main 2", "p wt 1", "q main 0"]);
  });

  test("are named as everywhere: the Project, with the branch of a worktree", () => {
    expect(checkoutsOf(several[0], undefined, several, []).map((r) => r.name)).toEqual(["p", "p · wt"]);
  });
});
