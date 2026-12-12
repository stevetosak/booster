import { describe, expect, test } from "vitest";
import type { Session } from "./core";
import {
  afterClose, fullDir, groupSummary, groupsOf, matchGroups, needsConfirm, neighbor, nextWaiting, placeOf, placesOf, reachOf, sessionState, shortDir, stateCounts, statusText, tabBranch, tabTitle,
} from "./model";
import { project, session } from "./fixtures";

const feed = (projects: string[], ...sessions: string[]) => ({ projects: projects.map((p) => project(p)), sessions: sessions.map(session) });
const ids = (ss: Session[]) => ss.map((s) => s.id);

describe("groupsOf", () => {
  test("the Projects in their order, then Folders, each with its sessions", () => {
    const got = groupsOf(feed(["b", "a"], "x", "s1@a", "s2@b", "s3@a"));
    expect(got.map((g) => [g.key, g.name, ids(g.sessions)])).toEqual([
      ["b", "b", ["s2"]],
      ["a", "a", ["s1", "s3"]],
      ["", "Folders", ["x"]],
    ]);
    expect(got[0].project?.dir).toBe("/p/b");
    expect(got[2].project).toBeNull();
  });

  test.each([
    [["a@p:idle", "b@p:working", "c@p:waiting"], "waiting"],
    [["a@p:idle", "b@p:working", "c@p"], "working"],
    [["a@p:idle", "c@p"], "idle"],
    [["a@p:starting"], "idle"],
    [["c@p"], "none"],
    [[], "none"],
    [["a@p:idle", "b@q:waiting"], "idle"],
  ])("the state of %j is %s", (sessions, want) => {
    expect(groupsOf(feed(["p", "q"], ...sessions))[0].state).toBe(want);
  });
});

test("tabTitle", () => {
  const s = session("a:idle");
  expect(tabTitle(s)).toBe("Claude Code");
  expect(tabTitle({ ...s, title: "Fix it" })).toBe("Fix it");
  expect(tabTitle({ ...s, title: "Fix it", name: "mine" })).toBe("mine");
  expect(tabTitle({ ...s, title: "me@host: ~/x" })).toBe("me@host: ~/x"); // an agent's own title
  const shell = session("a");
  expect(tabTitle({ ...shell, title: "me@host: ~/Projects/app" })).toBe("app");
  expect(tabTitle({ ...shell, title: "me@host:/" })).toBe("/");
  expect(tabTitle({ ...shell, title: "me@host: ~" })).toBe("~");
  expect(tabTitle({ ...shell, title: "lazygit" })).toBe("lazygit");
  expect(tabTitle({ ...shell, title: "me@host: ~", name: "mine" })).toBe("mine");
  expect(tabTitle(shell)).toBe("shell");
});

test("tabBranch names only a session outside the main checkout", () => {
  const p = project("app", "feature");
  const s = session("a@app");
  expect(tabBranch(s, p)).toBe("");
  expect(tabBranch({ ...s, worktree: "/p/app-feature", branch: "feature" }, p)).toBe("feature");
  expect(tabBranch({ ...s, worktree: "/p/app-detached", branch: "" }, p)).toBe("app-detached");
  expect(tabBranch(session("x"), null)).toBe("");
});

test("statusText", () => {
  expect(statusText(undefined)).toBe("");
  expect(statusText({ state: "working", since: "" })).toBe("working");
  expect(statusText({ state: "waiting", since: "", detail: "Bash" })).toBe("waiting: Bash");
  expect(statusText({ state: "idle", since: "", background: 2 })).toBe("idle, 2 in the background");
});

test.each([["working", true], ["waiting", true], ["idle", false], ["starting", false]])("needsConfirm of %s", (state, want) => {
  expect(needsConfirm(session("a:" + state))).toBe(want);
});
test("a shell needs no confirm", () => expect(needsConfirm(session("a"))).toBe(false));

test.each([
  ["b", "d"], ["d", "a"], ["a", "b"], ["c", "d"], [null, "a"], ["gone", "a"],
])("nextWaiting from %s is %s", (current, want) => {
  const groups = groupsOf(feed(["p", "q"], "a@p:waiting", "b@p:waiting", "c@q:idle", "d:waiting"));
  expect(nextWaiting(groups, current)).toBe(want);
});
test("nextWaiting with no other one", () => {
  expect(nextWaiting(groupsOf(feed(["p"], "a@p:waiting", "b@p:idle")), "a")).toBeNull();
  expect(nextWaiting(groupsOf(feed(["p"])), null)).toBeNull();
});

test.each([["a", 1, "b"], ["c", 1, "a"], ["a", -1, "c"], [null, 1, "a"], ["gone", -1, "a"]])("neighbor of %s by %i is %s", (from, step, want) => {
  expect(neighbor(["a", "b", "c"], from, step)).toBe(want);
});
test("neighbor of nothing", () => expect(neighbor([], "a", 1)).toBeNull());

test.each([
  ["b", "abc", "ac", "c"], ["b", "abc", "bc", "b"], ["c", "abc", "ab", "b"], ["a", "abc", "bc", "b"], ["b", "abc", "abc", "b"],
  [undefined, "", "ab", "a"], ["a", "a", "", undefined], ["x", "ab", "ab", "a"],
])("after %s of %s closes, %s shows %s", (chosen, before, now, want) => {
  expect(afterClose([...before], [...now], chosen)).toBe(want);
});

test.each([
  ["", ["tosak-docs", "docs", "kalfa", "Folders"]], ["docs", ["docs", "tosak-docs"]], ["KAL", ["kalfa"]], ["td", ["tosak-docs"]],
  [" fo", ["Folders"]], ["zz", []], ["oo", ["tosak-docs"]], ["s", ["docs", "tosak-docs", "Folders"]], ["f", ["kalfa", "Folders"]],
])("matchGroups %j", (query, want) => {
  const groups = groupsOf({ projects: ["tosak-docs", "docs", "kalfa"].map((p) => project(p)), sessions: [] });
  expect(matchGroups(groups, query).map((m) => m.item.name)).toEqual(want);
});

test("placesOf: the checkouts that exist, the preferred one first", () => {
  const p = project("app", "one", "two");
  const dirs = (preferred?: string) => placesOf(p, preferred).map((x) => x.dir);
  expect(dirs()).toEqual(["/p/app", "/p/app-one", "/p/app-two"]);
  expect(dirs("/p/app-two")).toEqual(["/p/app-two", "/p/app", "/p/app-one"]);
  expect(dirs("/elsewhere")).toEqual(["/p/app", "/p/app-one", "/p/app-two"]);
  expect(placesOf(p, undefined).map((x) => x.label)).toEqual(["main", "one", "two"]);
  p.worktrees![1].prunable = true;
  p.worktrees![2].branch = undefined;
  expect(placesOf(p, undefined).map((x) => x.label)).toEqual(["main", "app-two"]);
  expect(placesOf({ ...p, worktrees: null, error: "no git" }, undefined)).toEqual([{ dir: "/p/app", label: "app" }]);
});

test.each([["/home/me", "~"], ["/home/me/x", "~/x"], ["/home/melissa", "/home/melissa"], ["/tmp", "/tmp"]])("shortDir %s", (dir, want) => {
  expect(shortDir(dir, "/home/me")).toBe(want);
});
test.each([["~", "/home/me"], [" ~/x ", "/home/me/x"], ["/tmp", "/tmp"], ["~x", "~x"]])("fullDir %j", (text, want) => {
  expect(fullDir(text, "/home/me")).toBe(want);
});

test("stateCounts", () => {
  expect(stateCounts(["a:working", "b:waiting", "c:working", "d:idle", "e"].map(session))).toEqual({ working: 2, waiting: 1 });
});

describe("placeOf", () => {
  const [p, folders] = groupsOf(feed(["p"]));
  const withTree = { ...p, project: project("p", "feature") };
  test("the shown session's worktree and branch", () => {
    const s = { ...session("a@p:idle"), worktree: "/p/p-feature", branch: "feature" };
    expect(placeOf(withTree, s)).toEqual({ branch: "feature", dir: "/p/p-feature" });
  });
  test("else the main checkout's", () => expect(placeOf(withTree, null)).toEqual({ branch: "main", dir: "/p/p" }));
  test("Folders: the session's folder and no branch", () => {
    expect(placeOf(folders, { ...session("x"), dir: "/home/me/scratch" })).toEqual({ branch: "", dir: "/home/me/scratch" });
    expect(placeOf(folders, null)).toEqual({ branch: "", dir: "" });
  });
});

test("sessionState", () => {
  expect(sessionState(session("a:waiting"))).toBe("waiting");
  expect(sessionState(session("b"))).toBe("shell");
  expect(sessionState({ ...session("c:idle"), status: undefined })).toBe("none");
});

describe("reachOf", () => {
  // Project p has its main checkout /p/p and a worktree /p/p-wt.
  const withWorktree = (...sessions: Session[]) => groupsOf({ projects: [project("p", "wt")], sessions })[0];
  const inWorktree = { ...session("w@p:idle"), worktree: "/p/p-wt", branch: "wt" };

  test("the checkout on the screen keeps the chosen session", () => {
    const g = withWorktree(session("m@p:idle"), inWorktree);
    expect(reachOf(g, g.sessions[0], "/p/p")).toEqual({});
    expect(reachOf(g, g.sessions[1], "/p/p-wt")).toEqual({});
    expect(reachOf(withWorktree(), null, "/p/p")).toEqual({}); // no session: the main checkout
  });

  test("another checkout is reached through a session in it", () => {
    const g = withWorktree(session("m@p:idle"), inWorktree);
    expect(reachOf(g, g.sessions[0], "/p/p-wt")).toEqual({ session: "w" });
    expect(reachOf(g, g.sessions[1], "/p/p")).toEqual({ session: "m" });
  });

  test("the main checkout needs no session", () => {
    const g = withWorktree(inWorktree);
    expect(reachOf(g, g.sessions[0], "/p/p")).toEqual({ main: true });
  });

  test("a worktree with no session, while another checkout shows, is out of reach", () => {
    expect(reachOf(withWorktree(session("m@p:idle")), null, "/p/p-wt")).toBeNull();
    expect(reachOf(groupsOf({ projects: [], sessions: [session("x")] })[0], null, "/p/x")).toBeNull(); // Folders has no code room
  });
});

test("groupSummary", () => {
  const [p, folders] = groupsOf(feed(["p"], "a@p:waiting", "b@p:working", "c@p:waiting", "x"));
  expect(groupSummary(p)).toBe("3 sessions, 2 wait");
  expect(groupSummary(folders)).toBe("1 session outside every Project");
  expect(groupSummary(groupsOf(feed(["q"]))[0])).toBe("no sessions");
  expect(groupSummary(groupsOf(feed(["q"], "a@q:waiting"))[0])).toBe("1 session, 1 waits");
});
