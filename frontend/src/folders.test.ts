import { expect, test } from "vitest";
import { addProjectText, firstText, foundRows, parentOf, projectsHome, startDir, usedRows } from "./folders";

const home = "/home/op";

test.each([
  ["~/Pro", "/home/op"],
  ["~/Projects/", "/home/op/Projects"],
  ["~", "/home"],
  ["/", "/"],
  ["/srv", "/"],
])("parentOf %j", (typed, want) => {
  expect(parentOf(typed, home)).toBe(want);
});

test("foundRows marks the typed part of the last name, its case ignored", () => {
  const rows = foundRows("~/Projects/sc", home, [
    { dir: "/home/op/Projects/Scratch", repo: true },
    { dir: "/home/op/Projects/scripts", project: "scripts" },
  ]);
  expect(rows).toEqual([
    { dir: "/home/op/Projects/Scratch", label: "~/Projects/Scratch", marks: [{ start: 11, end: 13 }], repo: true, project: undefined },
    { dir: "/home/op/Projects/scripts", label: "~/Projects/scripts", marks: [{ start: 11, end: 13 }], repo: false, project: "scripts" },
  ]);
});

test("foundRows marks nothing for a folder's whole list", () => {
  expect(foundRows("~/Projects/", home, [{ dir: "/home/op/Projects/a" }])[0].marks).toEqual([]);
});

test("usedRows keeps the folders under the typed path, without those found on disk", () => {
  const used = [
    { dir: "/home/op/Projects/booster", at: "t1" },
    { dir: "/home/op/Projects/kalfa", at: "t2" },
    { dir: "/tmp/x", at: "t3" },
  ];
  const found = foundRows("~/Projects/k", home, [{ dir: "/home/op/Projects/kalfa" }]);
  expect(usedRows("~/Projects/", home, used, found).map((r) => [r.label, r.marks, r.used])).toEqual([
    ["~/Projects/booster", [{ start: 0, end: 11 }], "t1"],
  ]);
  expect(usedRows("", home, used, []).map((r) => r.label)).toEqual(["~/Projects/booster", "~/Projects/kalfa", "/tmp/x"]);
});

test.each([
  ["~/Projects/", "/home/op/Projects"],
  ["~", "/home/op"],
  ["/", "/"],
  [" /srv/x ", "/srv/x"],
])("startDir %j", (text, want) => {
  expect(startDir(text, home)).toBe(want);
});

test.each([
  ["/home/op", "~/"],
  ["/home/op/Projects", "~/Projects/"],
  ["/srv", "/srv/"],
  ["/", "/"],
])("firstText %j", (dir, want) => {
  expect(firstText(dir, home)).toBe(want);
});

test("projectsHome is the folder of the most Projects, the first one's on a tie, else home", () => {
  const home = "/home/op";
  expect(projectsHome(["/home/op/work/a", "/home/op/Projects/Active/b", "/home/op/Projects/Active/c"], home)).toBe("/home/op/Projects/Active");
  expect(projectsHome(["/srv/x", "/home/op/y"], home)).toBe("/srv");
  expect(projectsHome(["/top"], home)).toBe("/");
  expect(projectsHome([], home)).toBe(home);
});

test("addProjectText puts a typed name in the Projects' folder and keeps a typed path", () => {
  const home = "/home/op";
  const dirs = ["/home/op/Projects/Active/booster"];
  expect(addProjectText("", dirs, home)).toBe("~/Projects/Active/");
  expect(addProjectText(" new-tool ", dirs, home)).toBe("~/Projects/Active/new-tool");
  expect(addProjectText("~/elsewhere/x", dirs, home)).toBe("~/elsewhere/x");
  expect(addProjectText("/srv/x", dirs, home)).toBe("/srv/x");
  expect(addProjectText("", [], home)).toBe("~/");
});
