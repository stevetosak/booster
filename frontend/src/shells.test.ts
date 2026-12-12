import { describe, expect, test } from "vitest";
import { project, shell } from "./fixtures";
import { followSession, HomeShell, keep, placeLabel, shellTabs, shownShell, type ShellTab } from "./shells";

const home = "/home/me";
const projects = [project("booster", "one"), project("kalfa")];
/** A tab in short: its name, what tells it from the others of its place, and its shell. */
const short = (t: ShellTab) => [t.label, t.more, t.shell?.id ?? "-"].filter(Boolean).join(" ");
const tabs = (...shells: ReturnType<typeof shell>[]) => shellTabs(shells, projects, home).map(short);

describe("the tabs", () => {
  test("every running shell has one, so a second shell of a checkout has too, at the first one's side", () => {
    expect(tabs(shell("a@booster"), shell("b@kalfa"), shell("c@booster"), shell("d@booster", "/p/booster-one"), shell("e", "/srv/data"), shell("f@booster"))).toEqual([
      "booster a", "booster 2 c", "booster 3 f", "kalfa b", "booster · one d", "/srv/data e", "~ -",
    ]);
  });

  test("the home folder's is last, and there before its shell runs", () => {
    expect(tabs()).toEqual(["~ -"]);
    expect(tabs(shell("h", home), shell("a@kalfa"), shell("i", home))).toEqual(["kalfa a", "~ h", "~ 2 i"]);
  });

  test("a name that the Operator gave stands for the number", () => {
    expect(tabs(shell("a@booster"), { ...shell("b@booster"), name: "logs" })).toEqual(["booster a", "booster logs b", "~ -"]);
  });

  test("a shell in a folder of a checkout counts as the checkout's", () => {
    expect(tabs(shell("a@booster"), { ...shell("b@booster"), dir: "/p/booster/docs" })).toEqual(["booster a", "booster 2 b", "~ -"]);
  });
});

test.each([
  ["/p/booster", "booster"],
  ["/p/booster-one", "booster · one"],
  [home, "~"],
  ["/home/me/notes", "~/notes"],
])("placeLabel %s", (place, want) => {
  expect(placeLabel(place, projects, home)).toBe(want);
});

describe("the shell that shows", () => {
  const [a, b, c, h] = [shell("a@booster"), shell("b@booster"), shell("c@kalfa"), shell("h", home)];
  const all = [a, b, c, h];
  const show = (pick: typeof followSession, followed: string, shells = all) => {
    const s = shownShell(pick, followed, shells, home);
    return `${s.place} ${s.shell?.id ?? "-"}${s.kept ? " kept" : ""}`;
  };

  test("is the one of the followed place, or none there", () => {
    expect(show(followSession, "/p/kalfa")).toBe("/p/kalfa c");
    expect(show(followSession, "/p/booster-one")).toBe("/p/booster-one -");
  });

  test("stays the one that the Operator picked, wherever the session goes", () => {
    const pick = keep(followSession, { place: "/p/kalfa", shell: c });
    expect(show(pick, "/p/booster")).toBe("/p/kalfa c kept");
    expect(show({ ...pick, kept: null }, "/p/booster")).toBe("/p/booster a"); // it follows again
  });

  test("of a place with several is the one shown last, else the first started", () => {
    expect(show(followSession, "/p/booster")).toBe("/p/booster a");
    const pick = { ...keep(followSession, { place: "/p/booster", shell: b }), kept: null };
    expect(show(pick, "/p/booster")).toBe("/p/booster b");
    expect(show(pick, "/p/booster", [a, c])).toBe("/p/booster a"); // it ended
  });

  test("gives way when the picked place has no shell left; the home folder's starts again", () => {
    expect(show(keep(followSession, { place: "/p/kalfa", shell: c }), "/p/booster", [a])).toBe("/p/booster a");
    expect(show(keep(followSession, { place: home, shell: null }), "/p/booster", [a])).toBe("/home/me - kept");
  });
});

describe("the home folder's shell", () => {
  test("starts the first time its place shows, once", () => {
    const h = new HomeShell();
    expect(h.due(false, false, 0)).toBe(false); // no place shows it: a folded view starts nothing
    expect(h.due(false, true, 10)).toBe(true);
    expect(h.due(false, true, 20)).toBe(false); // it is on its way
  });

  test("one that runs already is taken", () => expect(new HomeShell().due(true, true, 0)).toBe(false));

  test("starts again after it ended, the next time its place shows", () => {
    const h = new HomeShell();
    h.due(true, true, 0);
    expect(h.due(false, false, 60_000)).toBe(false);
    expect(h.due(false, true, 90_000)).toBe(true);
  });

  test("one that ended at once is not started again by itself", () => {
    const h = new HomeShell();
    h.due(false, true, 0);
    h.due(true, true, 100);
    expect(h.due(false, true, 600)).toBe(false);
    expect(h.ready).toBe(false);
    h.due(true, true, 10_000); // the Operator opened one
    expect(h.due(false, true, 60_000)).toBe(true);
  });
});
