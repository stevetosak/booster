import { describe, expect, test } from "vitest";
import { defaults, isOpen, layoutSetting, move, openIn, readLayout, resize, slotOf, toggle, type Layout } from "./layout";

/** The views of each slot that has any, as "slot: a b". */
const slotsOf = (l: Layout) =>
  Object.entries(l.slots)
    .filter(([, ids]) => ids.length > 0)
    .map(([slot, ids]) => `${slot}: ${ids.join(" ")}`);

describe("the layout at the start", () => {
  test("puts each view in its own slot and opens the first views of each place", () => {
    expect(slotsOf(defaults)).toEqual(["leftTop: agents projects files changes", "rightTop: activity cards ask", "bottom: shells"]);
    expect((["overview", "agents", "code"] as const).map((p) => openIn(defaults, p, "bottom", false))).toEqual([null, "shells", null]);
    expect(openIn(defaults, "overview", "leftTop", false)).toBe("agents");
    expect(openIn(defaults, "agents", "leftTop", true)).toBe("agents");
    expect(openIn(defaults, "agents", "rightTop", false)).toBe("activity");
    expect(openIn(defaults, "code", "leftTop", true)).toBe("files");
    expect(Object.values(defaults.open.settings)).toEqual([null, null, null, null, null]);
    expect(isOpen(defaults, "code", "ask", true)).toBe(false);
    expect(defaults.size).toEqual({ left: 276, right: 340, leftSplit: 0.55, rightSplit: 0.5, bottom: 200 });
  });

  test("is what a missing or broken layout reads as", () => {
    for (const raw of [undefined, null, 7, "x", [], {}, { slots: [], open: 3, size: "big" }]) expect(readLayout(raw)).toEqual(defaults);
  });
});

describe("reading the settings' layout", () => {
  test("keeps the order of each slot, leaves out ids booster does not know, and puts a view in no slot in its own", () => {
    const l = readLayout({ slots: { bottom: ["changes", "terminal"], rightBottom: ["files", "projects", "files"], middle: ["ask"] } });
    expect(slotsOf(l)).toEqual(["rightTop: activity cards ask", "rightBottom: files agents projects", "bottom: changes shells"]);
  });

  test("a view named in two slots stays in the first", () => {
    expect(slotOf(readLayout({ slots: { leftBottom: ["files"], leftTop: ["files"] } }), "files")).toBe("leftTop");
  });

  test("a place's open views: the ones in their slot, null for a folded slot, and a place it does not name as at the start", () => {
    const l = readLayout({ open: { agents: { leftTop: null, rightTop: "ask" } } });
    expect(l.open.agents).toEqual({ leftTop: null, leftBottom: null, rightTop: "ask", rightBottom: null, bottom: null });
    expect(l.open.code.leftTop).toBe("files");
    expect(l.open.overview.leftTop).toBe("agents");
  });

  test("a view that a hand edit moved opens in its new slot, unless that slot names another", () => {
    const moved = readLayout({ slots: { bottom: ["files"] }, open: { code: { leftTop: "files" } } });
    expect(moved.open.code).toMatchObject({ leftTop: null, bottom: "files" });
    const named = readLayout({ slots: { bottom: ["files", "changes"] }, open: { code: { leftTop: "files", bottom: "changes" } } });
    expect(named.open.code).toMatchObject({ leftTop: null, bottom: "changes" });
    const unknown = readLayout({ open: { code: { leftTop: "terminal" } } });
    expect(unknown.open.code.leftTop).toBeNull();
  });

  test("keeps the sizes within their limits and takes the first one for a size it does not give", () => {
    const l = readLayout({ size: { left: 900, right: 250.6, leftSplit: 0.1, bottom: "tall" } });
    expect(l.size).toEqual({ left: 520, right: 251, leftSplit: 0.2, rightSplit: 0.5, bottom: 200 });
  });

  test("reads what the window writes as the same layout", () => {
    const l = move(toggle(move(defaults, "code", "ask", "bottom"), "overview", "agents", false), "agents", "projects", "rightBottom");
    const written = JSON.parse(JSON.stringify(layoutSetting(l)));
    expect(readLayout(written)).toEqual(l);
    expect(written.open.board).toEqual({});
  });

  test("the file has the names that an older booster knows, which refuses any other one: the Board and the Cards view are notes, the Overview is board", () => {
    const old = { slots: { leftTop: ["agents", "projects", "files", "changes"], rightTop: ["activity", "notes", "ask"], bottom: ["shells"] }, open: { board: { leftTop: "projects", rightTop: "notes" }, agents: {}, code: { leftTop: "changes" }, notes: { bottom: "shells" }, settings: {} }, size: defaults.size };
    const l = readLayout(old);
    expect(l.open.overview).toMatchObject({ leftTop: "projects", rightTop: "cards" });
    expect(l.open.board).toMatchObject({ leftTop: null, bottom: "shells" });
    expect(layoutSetting(l)).toEqual(old);
    expect(Object.keys((layoutSetting(defaults) as typeof old).open).sort()).toEqual(["agents", "board", "code", "notes", "settings"]);
  });
});

describe("a layout from before the Agents view", () => {
  const old = {
    slots: { leftTop: ["files", "projects"], leftBottom: ["changes"], bottom: ["ask"] },
    open: { board: { leftTop: "projects" }, agents: { leftTop: "projects", bottom: "ask" }, code: { leftTop: "files", leftBottom: "changes" }, settings: {} },
    size: { left: 310, right: 280, leftSplit: 0.6, rightSplit: 0.5, bottom: 240 },
  };

  test("gives Agents the place of Projects, and keeps all the rest", () => {
    const l = readLayout(old);
    expect(slotsOf(l)).toEqual(["leftTop: files agents projects", "leftBottom: changes", "rightTop: activity cards", "bottom: shells ask"]);
    expect(layoutSetting(l)).toEqual({
      ...old,
      slots: { ...old.slots, leftTop: ["files", "agents", "projects"], rightTop: ["activity", "notes"], bottom: ["shells", "ask"] },
      open: { ...old.open, board: { leftTop: "agents" }, agents: { leftTop: "agents", rightTop: "activity", bottom: "ask" }, notes: { leftTop: "agents" } },
    });
  });

  test("keeps a fold, and a view that the Operator opened in the place of Projects", () => {
    const l = readLayout({ ...old, open: { board: {}, agents: { leftTop: "files" } } });
    expect([l.open.overview.leftTop, l.open.agents.leftTop]).toEqual([null, "files"]);
  });

  test("is moved once: Projects opened since then stays open", () => {
    const l = toggle(readLayout(old), "agents", "projects", true);
    expect(readLayout(JSON.parse(JSON.stringify(layoutSetting(l))))).toEqual(l);
    expect(l.open.agents.leftTop).toBe("projects");
  });

  test("a hand edit that names no slot of Projects is taken as it is", () => {
    expect(readLayout({ open: { board: { leftTop: "projects" } } }).open.overview.leftTop).toBe("projects");
  });
});

describe("a layout from before the Activity view", () => {
  const old = {
    slots: { leftTop: ["agents", "files"], leftBottom: ["projects", "changes"], rightTop: ["ask"] },
    open: { board: { leftTop: "agents" }, agents: { leftBottom: "changes" }, code: { leftTop: "files", rightTop: "ask" }, settings: {} },
    size: { left: 310, right: 250, leftSplit: 0.6, rightSplit: 0.5, bottom: 240 },
  };

  test("gets it first in the right top slot, open in the agents' room, and keeps all the rest", () => {
    expect(layoutSetting(readLayout(old))).toEqual({
      ...old,
      slots: { ...old.slots, rightTop: ["activity", "ask", "notes"], bottom: ["shells"] },
      open: { ...old.open, agents: { leftBottom: "changes", rightTop: "activity", bottom: "shells" }, notes: { leftTop: "agents" } },
    });
  });

  test("keeps the view that the Operator has open there", () => {
    const l = readLayout({ ...old, open: { ...old.open, agents: { rightTop: "ask" } } });
    expect(slotsOf(l)).toContain("rightTop: activity ask cards");
    expect(l.open.agents.rightTop).toBe("ask");
  });

  test("is moved once: folded since then, it stays folded", () => {
    const l = toggle(readLayout(old), "agents", "activity", false);
    expect(readLayout(JSON.parse(JSON.stringify(layoutSetting(l))))).toEqual(l);
    expect(l.open.agents.rightTop).toBeNull();
  });
});

describe("a layout from before the Shells view", () => {
  const old = {
    slots: { leftTop: ["agents", "projects", "files", "changes"], rightTop: ["activity"], bottom: ["ask"] },
    open: { board: {}, agents: { leftTop: "agents", rightTop: "activity" }, code: { bottom: "ask" }, settings: {} },
    size: { left: 310, right: 250, leftSplit: 0.6, rightSplit: 0.5, bottom: 240 },
  };

  test("gets it first in the bottom panel, open in the agents' room, and keeps all the rest", () => {
    expect(layoutSetting(readLayout(old))).toEqual({
      ...old,
      slots: { ...old.slots, rightTop: ["activity", "notes"], bottom: ["shells", "ask"] },
      open: { ...old.open, agents: { ...old.open.agents, bottom: "shells" }, notes: { leftTop: "agents" } },
    });
  });

  test("keeps the view that the Operator has open there", () => {
    expect(readLayout({ ...old, open: { agents: { bottom: "ask" } } }).open.agents.bottom).toBe("ask");
  });

  test("is moved once: folded or moved since then, it stays so", () => {
    for (const l of [toggle(readLayout(old), "agents", "shells", false), move(readLayout(old), "agents", "shells", "rightBottom")]) {
      expect(readLayout(JSON.parse(JSON.stringify(layoutSetting(l))))).toEqual(l);
    }
  });
});

describe("opening and folding", () => {
  test("a view opens in its slot in one place, and the slot's other view folds", () => {
    const l = toggle(defaults, "agents", "files");
    expect(openIn(l, "agents", "leftTop", true)).toBe("files");
    expect(isOpen(l, "agents", "projects", true)).toBe(false);
    expect(l.open.code).toEqual(defaults.open.code);
    expect(isOpen(toggle(l, "agents", "files"), "agents", "files", true)).toBe(false);
  });

  test("shown opens or folds, and changes nothing when it already is so", () => {
    expect(toggle(defaults, "code", "files", true)).toBe(defaults);
    expect(toggle(defaults, "code", "ask", false)).toBe(defaults);
    expect(isOpen(toggle(defaults, "code", "ask", true), "code", "ask", true)).toBe(true);
  });

  test("a Project's view does not show where no Project is", () => {
    const l = toggle(defaults, "overview", "files");
    expect(openIn(l, "overview", "leftTop", false)).toBeNull();
    expect(openIn(l, "overview", "leftTop", true)).toBe("files");
  });
});

describe("moving a view", () => {
  test("goes to the end of another slot, opens there in the place where it moved, and folds where it was", () => {
    const l = move(defaults, "agents", "changes", "rightBottom");
    expect(slotsOf(l)).toEqual(["leftTop: agents projects files", "rightTop: activity cards ask", "rightBottom: changes", "bottom: shells"]);
    expect(openIn(l, "agents", "rightBottom", true)).toBe("changes");
    expect(openIn(l, "code", "rightBottom", true)).toBeNull();
  });

  test("stays open in the other places where it was open, unless its new slot shows another view there", () => {
    const asking = toggle(toggle(defaults, "code", "ask"), "agents", "ask");
    const l = move(toggle(asking, "agents", "files"), "overview", "files", "rightTop");
    expect(l.open.agents).toMatchObject({ leftTop: null, rightTop: "ask" });
    expect(l.open.code).toMatchObject({ leftTop: null, rightTop: "ask" });
    const free = move(defaults, "agents", "files", "bottom");
    expect(free.open.code).toMatchObject({ leftTop: null, bottom: "files" });
  });

  test("goes before another view of the slot, also within its own slot", () => {
    const nowhere = move(defaults, null, "ask", "leftBottom");
    expect(slotOf(nowhere, "ask")).toBe("leftBottom");
    expect(nowhere.open).toEqual(defaults.open); // moved in Settings, it opens in no place
    expect(slotsOf(move(defaults, "code", "ask", "leftTop", "files"))).toEqual(["leftTop: agents projects ask files changes", "rightTop: activity cards", "bottom: shells"]);
    const within = move(defaults, "code", "changes", "leftTop", "projects");
    expect(slotsOf(within)).toEqual(["leftTop: agents changes projects files", "rightTop: activity cards ask", "bottom: shells"]);
    expect(within.open).toBe(defaults.open);
    expect(slotsOf(move(defaults, "code", "projects", "leftTop"))).toEqual(["leftTop: agents files changes projects", "rightTop: activity cards ask", "bottom: shells"]);
  });
});

test("a resize keeps each size within its limits", () => {
  expect(resize(defaults, { left: 100, bottom: 1000, rightSplit: 0.333 }).size).toEqual({ ...defaults.size, left: 200, bottom: 520, rightSplit: 0.333 });
});

describe("a layout from before the Notes view", () => {
  const old = {
    slots: { leftTop: ["agents", "files"], leftBottom: ["projects", "changes"], rightTop: ["ask", "activity"], bottom: ["shells"] },
    open: { board: {}, agents: { leftTop: "agents", rightTop: "ask" }, code: { leftTop: "files" }, settings: {} },
    size: { left: 310, right: 250, leftSplit: 0.6, rightSplit: 0.5, bottom: 240 },
  };

  test("gets its button last in the right top slot, open nowhere, and keeps all the rest", () => {
    expect(layoutSetting(readLayout(old))).toEqual({
      ...old,
      slots: { ...old.slots, rightTop: ["ask", "activity", "notes"] },
      open: { ...old.open, notes: { leftTop: "agents" } }, // the Board's place is new too, and opens as at the start
    });
  });
});
