import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Bringing } from "./bringing";
import type { Core, ImportPlan } from "./core";
import { EmptyRoom } from "./EmptyRoom";
import { ImportProjects } from "./ImportProjects";
import { importRows, noResult, pickedIn, resultText, toggled, withReport } from "./importRepositories";

const nothing = () => {};
const at = (name: string) => `/home/op/code/${name}`;
const plan: ImportPlan = {
  dir: "/home/op/code",
  repositories: [
    { name: "buoy", dir: at("buoy") },
    { name: "crane", dir: at("crane"), project: "crane" },
    { name: "dock", dir: at("dock"), refused: "the name dock is in use by /srv/dock" },
    { name: "pier", dir: at("pier") },
    { name: "quay", dir: at("quay") },
  ],
};

describe("the picked repositories", () => {
  test("only ticked ones that can be Projects and lie in the folder on the screen are added", () => {
    const ticked = [at("buoy"), at("crane"), at("dock"), "/home/op/other/reef", at("quay")];
    expect(pickedIn(plan, ticked)).toEqual([at("buoy"), at("quay")]);
    expect(pickedIn(plan, [])).toEqual([]);
    expect(pickedIn(undefined, ticked)).toEqual([]);
  });

  test("a tick goes on and off", () => {
    expect(toggled(["a"], "b")).toEqual(["a", "b"]);
    expect(toggled(["a", "b"], "a")).toEqual(["b"]);
  });

  test("the repositories come before the folders to go into, which are no repositories", () => {
    const folder = (dir: string, repo: boolean) => ({ dir, label: dir, marks: [], repo });
    const rows = importRows(plan, [folder(at("buoy"), true), folder(at("old"), false)]);
    expect(rows.map((r) => (r.kind === "folder" ? r.folder.dir : r.repository.name))).toEqual(["buoy", "crane", "dock", "pier", "quay", at("old")]);
  });

  test("the result names what was added and counts what was not", () => {
    const first = withReport(noResult, { added: [{ name: "buoy", dir: at("buoy") }, { name: "quay", dir: at("quay") }], skipped: [{ dir: at("pier"), reason: "gone" }] });
    expect(resultText(first)).toBe("2 Projects added: buoy, quay. 1 repository was not added.");
    expect(first.failed).toEqual({ [at("pier")]: "gone" });
    expect(resultText(withReport(first, { added: [{ name: "pier", dir: at("pier") }], skipped: [] }))).toBe("3 Projects added: buoy, quay, pier.");
    expect(resultText(noResult)).toBe("");
  });
});

test("the popup opens on its folder with nothing to add yet", () => {
  const core = { folders: () => new Promise(nothing), recent: () => new Promise(nothing), importPlan: () => new Promise(nothing) } as unknown as Core;
  const html = renderToStaticMarkup(<ImportProjects core={core} home="/home/op" first="~/code/" onAdded={nothing} onDismiss={nothing} />);
  expect(html).toContain('value="~/code/"');
  expect(html).toContain("Nothing is added before you say so.");
  expect(html).toMatch(/<button type="button" class="btn primary" disabled="">Add Projects<\/button>/);
});

describe("the empty room", () => {
  const room = (hasProjects: boolean, missing: string[]) =>
    renderToStaticMarkup(
      <EmptyRoom group={{ name: "Folders", project: null }} hasProjects={hasProjects} offers={missing.map((name) => ({ key: `git.example/harbour/${name}`, agents: ["harbour"] }))} onNew={nothing} onImport={nothing} onAdd={nothing} onOffer={nothing} />,
    );

  test("with no Projects it has the ways to bring some, and no command to type", () => {
    const html = room(false, ["pier", "quay"]);
    expect(html).toMatch(/Import Projects<\/button>/);
    expect(html).toMatch(/Clone or add 2 missing repositories<\/button>/);
    expect(html).not.toMatch(/<code>|booster project/);
  });

  test("with Projects it only starts a session", () => {
    expect(room(true, ["pier"])).not.toMatch(/Import Projects|missing/);
  });
});

describe("the opener of a popup that brings repositories in", () => {
  test("hears once, with what the core named and what the feed brought", () => {
    const told: string[][] = [];
    const b = new Bringing();
    b.begin(["app"], (names) => told.push(names));
    b.added(["buoy"]);
    b.end(["app", "buoy", "quay"]);
    b.end(["app", "buoy", "quay", "reef"]);
    expect(told).toEqual([["buoy", "quay"]]);
  });

  test("hears of a close with nothing, and of another popup that takes the place", () => {
    const told: [string, string[]][] = [];
    const b = new Bringing();
    b.begin(["app"], (names) => told.push(["first", names]));
    b.begin(["app"], (names) => told.push(["second", names]));
    b.end(["app"]);
    expect(told).toEqual([["first", []], ["second", []]]);
  });
});
