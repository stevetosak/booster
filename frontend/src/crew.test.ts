import { describe, expect, test } from "vitest";
import { crewOf, membersOf, seatOf, type Crew } from "./crew";
import { agent, node, project, session, thread, tree } from "./fixtures";
import { groupsOf } from "./model";
import { treeView } from "./tree";

const projects = ["infra", "doma", "booster", "lone"].map((n) => project(n));
const live = ["m@infra:idle", "w@infra:working", "q@infra:idle", "t@doma:idle", "y@infra:idle", "k@booster:idle", "sh@doma", "x:idle", "l@lone:idle", "ls@lone"].map(session);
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

  test("of a shell and of a Project with no session is the owner's of the Project", () => {
    expect(short(crew("sh"))).toBe("infra/m: w q t y");
    expect(short(crew(null, "doma"))).toBe("infra/m: w q t y");
  });

  test("of a session that the tree does not have yet is the Agent's that it names", () => {
    const fresh = { ...session("n@booster:starting"), kalfaAgent: "infra" };
    expect(short(crewOf(view, groupsOf({ projects, sessions: live }).find((g) => g.key === "booster")!, fresh))).toBe("infra/m: w q t y");
  });

  test("with no Agent, or with no tree, is the group's, the shells too", () => {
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
