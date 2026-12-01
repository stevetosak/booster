import { expect, test } from "vitest";
import { sectionsOf, sessionsOf } from "./board";
import type { BoardProject, BoardTask } from "./core";
import { session } from "./fixtures";

const task = (id: string, status: BoardTask["status"], ...sessions: string[]): BoardTask => ({ id, goal: id, status, sessions });
const none = { readAt: "", problems: [], errors: [] };
const project = (name: string, more: Partial<BoardProject>): BoardProject => ({ name, dir: "/p/" + name, tasks: [], plans: [], deferred: [], ...none, ...more });

test("sectionsOf: what has open Tasks first, what has nothing not at all", () => {
  const got = sectionsOf({
    personal: { deferred: [], ...none },
    projects: [
      project("empty", {}),
      project("closed", { tasks: [task("c", "closed")] }),
      project("broken", { errors: ["kalfa: no"], problems: ["a page"] }),
      project("open", { tasks: [task("a", "open"), task("b", "closed")] }),
      project("later", { deferred: [{ id: "d", summary: "", created: "" }] }),
      project("planned", { plans: [{ path: "", title: "", status: "", progress: { done: 0, total: 1 } }] }),
    ],
  });
  expect(got.map((s) => s.project.name)).toEqual(["open", "closed", "broken", "later", "planned"]);
  expect(got[0].open.map((t) => t.id)).toEqual(["a"]);
  expect(got[0].closed.map((t) => t.id)).toEqual(["b"]);
  expect(got[2].faults).toEqual(["kalfa: no", "a page"]);
});

test("sessionsOf: the live ones, the one that needs the Operator first", () => {
  const live = ["a:idle", "b:working", "c:waiting", "d", "e:starting", "x:waiting"].map(session);
  expect(sessionsOf(task("t", "open", "a", "b", "c", "d", "e", "gone"), live).map((s) => s.id)).toEqual(["c", "b", "e", "a", "d"]);
  expect(sessionsOf({ ...task("t", "open"), sessions: undefined }, live)).toEqual([]);
});
