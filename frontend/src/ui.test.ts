import { describe, expect, test } from "vitest";
import type { Card } from "./core";
import { listKey, scopesOf, sectionsOf } from "./everywhere";
import { card, closedAt, finished, project, session, shell } from "./fixtures";
import { agentsGroup, agentsSession, codePlace, currentSession, escapeOf, followedPlace, initial, kept, projectPlace, reduce, roomOf, shownSession, viewPlace, type Action, type Dialog, type UI } from "./ui";

const feed = (...sessions: string[]): Action => ({ type: "feed", feed: { projects: ["p", "q"].map((n) => project(n)), sessions: sessions.map(session) } });
const run = (ui: UI, ...actions: Action[]) => actions.reduce(reduce, ui);
/** The first feed, with the sessions on the screen instead of the Board. */
const start = (...sessions: string[]) => run(initial("", ""), feed(...sessions), { type: "view", view: "board", open: false });
/** The window in short: the group and the session on the screen. */
const at = (ui: UI) => `${ui.group || "folders"}/${shownSession(ui)?.id ?? "-"}`;

test("the window opens on the Board, or on the wanted session", () => {
  const board = run(initial("q", ""), feed("a@p", "b@q"));
  expect(board.view).toBe("board");
  expect(board.group).toBe("q");
  expect(currentSession(board)?.id).toBe("b");
  expect(at(run(initial("p", "b"), feed("a@p", "b@q")))).toBe("q/b");
  expect(initial("", "b").view).toBe("sessions");
});

describe("the first feed", () => {
  test("shows the first group with sessions", () => expect(at(start("b@q", "a@q"))).toBe("q/b"));
  test("shows the first Project when there are none", () => expect(at(start())).toBe("p/-"));
  test("shows Folders when only it has sessions", () => expect(at(start("x"))).toBe("folders/x"));
  test("shows the group of the last time", () => expect(at(run(initial("q", ""), feed("a@p"), { type: "view", view: "board" }))).toBe("q/-"));
  test("forgets a group that is gone", () => expect(at(run(initial("old", ""), feed("a@q"), { type: "view", view: "board" }))).toBe("q/a"));
  test("shows the wanted session", () => expect(at(run(initial("p", "b"), feed("a@p", "b@q")))).toBe("q/b"));
});

test("a new session is shown once the feed has it", () => {
  const ui = run(start("a@p"), { type: "session", id: "n" });
  expect(at(ui)).toBe("p/a");
  expect(at(run(ui, feed("a@p", "b@p")))).toBe("p/a");
  const shown = run(ui, feed("a@p", "n@q"));
  expect(at(shown)).toBe("q/n");
  expect(at(run(shown, { type: "group", key: "p" }, feed("a@p", "n@q")))).toBe("p/a"); // only once
});

test("each group keeps its session", () => {
  const ui = run(start("a@p", "b@p", "c@q"), { type: "session", id: "b" }, { type: "group", key: "q" });
  expect(at(ui)).toBe("q/c");
  expect(at(run(ui, { type: "group", key: "p" }))).toBe("p/b");
});

test("a session that ends gives way to its neighbor, also in a group behind", () => {
  const ui = run(start("a@p", "b@p", "c@p", "d@q"), { type: "session", id: "b" }, { type: "group", key: "q" }, feed("a@p", "c@p", "d@q"));
  expect(at(ui)).toBe("q/d");
  expect(at(run(ui, { type: "group", key: "p" }))).toBe("p/c");
  expect(at(run(ui, feed("a@p", "c@p")))).toBe("q/-"); // the group stays
});

test("the Agent's main session comes back when the session on the screen ends", () => {
  const ui = run(start("w@p", "x@p", "m@q"), { type: "main", id: "m" });
  expect(at(run(ui, feed("x@p", "m@q")))).toBe("q/m");
  expect(at(run(ui, feed("w@p", "m@q")))).toBe("p/w"); // another session ended
  expect(at(run(ui, feed("x@p")))).toBe("p/x"); // the main one ended too
  expect(at(run(ui, { type: "main", id: "" }, feed("x@p", "m@q")))).toBe("p/x"); // no Agent owns it
  const open = run(ui, { type: "dialog", dialog: { kind: "everywhere" } }, feed("x@p", "m@q"));
  expect([at(open), open.dialog]).toEqual(["q/m", { kind: "everywhere" }]);
  // Behind the Overview or the code room nothing jumps to another Project.
  expect(run(ui, { type: "room" }, feed("x@p", "m@q")).group).toBe("p");
  expect(run(ui, { type: "view", view: "overview" }, feed("x@p", "m@q")).group).toBe("p");
});

test("the session on the screen stays there when its Project becomes known", () => {
  const shown = run(start("a@p"), { type: "session", id: "x" }, feed("a@p", "x"));
  expect(at(shown)).toBe("folders/x");
  expect(at(run(shown, feed("a@p", "x@q")))).toBe("q/x");
  expect(at(run(start("a@p", "x"), feed("a@p", "x@q")))).toBe("p/a");
});

test("a group that leaves the registry gives way", () => {
  const ui = run(start("a@p", "b@q"), { type: "group", key: "q" });
  expect(at(run(ui, { type: "feed", feed: { projects: [project("p")], sessions: [session("a@p"), session("b")] } }))).toBe("p/a");
});

test("Folders stays selected while it is empty", () => {
  expect(at(run(start("a@p"), { type: "group", key: "" }, feed("a@p")))).toBe("folders/-");
});

describe("moving", () => {
  const ui = start("a@p", "b@p:waiting", "c@q:waiting");
  test("to the next that waits", () => {
    const b = run(ui, { type: "nextWaiting" });
    expect(at(b)).toBe("p/b");
    const c = run(b, { type: "nextWaiting" });
    expect(at(c)).toBe("q/c");
    expect(at(run(c, { type: "nextWaiting" }))).toBe("p/b");
    expect(run(start("a@p"), { type: "nextWaiting" })).toEqual(start("a@p"));
  });
  test("from the Overview to the session that is behind it", () => {
    const overview = run(ui, { type: "session", id: "b" }, { type: "group", key: "q" }, { type: "session", id: "c" }, { type: "view", view: "overview" });
    expect(at(overview)).toBe("q/-");
    expect(currentSession(overview)?.id).toBe("c");
    expect(at(run(overview, { type: "nextWaiting" }))).toBe("p/b");
    expect(at(run(start("a@p:waiting"), { type: "view", view: "overview" }, { type: "nextWaiting" }))).toBe("p/a");
  });
});

test("the Overview opens, closes and gives way", () => {
  const view = "overview";
  const ui = run(start("a@p"), { type: "view", view });
  expect(ui.view).toBe(view);
  expect(shownSession(ui)).toBeNull();
  expect(run(ui, { type: "view", view }).view).toBe("sessions");
  expect(run(ui, { type: "view", view, open: true }).view).toBe(view);
  expect(run(ui, { type: "session", id: "a" }).view).toBe("sessions");
  expect(run(ui, { type: "group", key: "p" }).view).toBe("sessions");
  expect(run(ui, feed("a@p", "b@p")).view).toBe(view);
});

describe("Settings", () => {
  const ui = start("a@p", "b@q:waiting");
  const settings: Action = { type: "settings" };
  test("opens over the view there is, and goes back to it", () => {
    const overview = run(ui, { type: "view", view: "overview" });
    for (const from of [ui, overview, run(ui, { type: "room" })]) {
      const open = run(from, settings);
      expect(open.view).toBe("settings");
      expect(shownSession(open)).toBeNull();
      expect(roomOf(open)).toBeNull();
      expect(viewPlace(open)).toBe("settings");
      expect(projectPlace(open)).toBeNull();
      expect(viewPlace(run(open, settings))).toBe(viewPlace(from));
    }
  });
  test("opened again it stays, and still goes back to where it opened from", () => {
    const again = run(ui, settings, { type: "settings", open: true, setting: "theme" });
    expect(again.view).toBe("settings");
    expect(run(again, { type: "settings", open: false }).view).toBe("sessions");
  });
  test("shows a setting each time one is asked for", () => {
    const first = run(ui, { type: "settings", open: true, setting: "theme" });
    expect(first.setting).toEqual({ key: "theme" });
    const second = run(first, { type: "settings", open: true, setting: "theme" });
    expect(second.setting).toEqual({ key: "theme" });
    expect(second.setting).not.toBe(first.setting);
    expect(run(second, settings, settings).setting).toBeNull();
  });
  test("gives way to the Overview, a session and a Project", () => {
    const open = run(ui, settings);
    expect(run(open, { type: "view", view: "overview" }).view).toBe("overview");
    expect(at(run(open, { type: "nextWaiting" }))).toBe("q/b");
    expect(at(run(open, { type: "group", key: "p" }))).toBe("p/a");
    expect(run(ui, { type: "settings", open: false })).toBe(ui);
  });
});

const withCards = (...cards: Card[]): Action => ({ type: "feed", feed: { projects: [project("p"), project("q")], sessions: [session("a@p"), session("b@q")], cards, topics: [{ id: "t", name: "Parsing" }], sort: { running: false, last: "2026-12-02T10:00:00Z" } } });

describe("the Board", () => {
  const ui = run(start("a@p", "b@q"), withCards(card("1@p"), card("2@q", { topic: "t" }), card("3@q", closedAt("2026-12-02T10:00:00Z"))));
  const key: Action = { type: "view", view: "board" };

  test("its key opens it, and leads back to the room", () => {
    const open = run(ui, key);
    expect([viewPlace(open), shownSession(open)]).toEqual(["board", null]);
    expect(at(run(open, key))).toBe("p/a");
    expect(run(open, { type: "settings" }, { type: "settings" }).view).toBe("board");
  });

  test("keeps what is filtered and open on it while another place shows", () => {
    const open = run(ui, key, { type: "board", change: { do: "narrow", project: "q" } }, { type: "board", change: { do: "flip", group: "topic:t" } });
    expect(run(open, key, key).board).toEqual(open.board);
  });

  test("Enter on a card in Search Everywhere opens it there, in its group", () => {
    const found = sectionsOf({ groups: [], sessions: [], settings: [], actions: [], files: null, cards: ui.feed!.cards! }, "idea 2", "cards")[0].rows[0];
    const enter = listKey({ key: "Enter", shiftKey: false, ctrlKey: false, altKey: false }, found, scopesOf(true), "cards");
    if (!enter || !("open" in enter) || enter.open.kind !== "card") throw new Error("Enter did not open a card");
    const open = run(ui, { type: "dialog", dialog: { kind: "everywhere" } }, { type: "card", card: enter.open.card });
    expect([open.view, open.dialog, open.board.open, open.board.inbox]).toEqual(["board", null, "2", "topic:t"]);
  });

  test("an open card closes with the place, the room or the session beside it", () => {
    const open = run(ui, { type: "board", change: { do: "card", card: "1" } });
    expect(run(open, feed("a@p", "b@q")).board.open).toBe("1");
    for (const away of [key, { type: "room" }, { type: "session", id: "b" }, { type: "view", view: "overview" }] as Action[]) expect(run(open, away).board.open).toBeNull();
  });

  test("a feed keeps the cards that say the same, so that only a changed one is drawn again", () => {
    const next = run(ui, withCards(card("1@p"), card("2@q", { topic: "t", later: true }), card("3@q", closedAt("2026-12-02T10:00:00Z"))));
    expect(next.feed!.cards!.map((c, i) => c === ui.feed!.cards![i])).toEqual([true, false, true]);
    expect(next.feed!.topics).toBe(ui.feed!.topics);
    expect(kept(undefined, [{ id: "a" }])).toEqual([{ id: "a" }]);
  });
});

test("a moved Project takes its place at once, until the next feed", () => {
  const order = (ui: UI) => ui.feed?.projects.map((p) => p.name).join("");
  const three: Action = { type: "feed", feed: { projects: ["p", "q", "r"].map((n) => project(n)), sessions: [] } };
  const ui = run(start(), three, { type: "move", name: "r", to: 0 });
  expect(order(ui)).toBe("rpq");
  expect(order(run(ui, { type: "move", name: "p", to: 2 }))).toBe("rqp");
  expect(run(ui, { type: "move", name: "gone", to: 0 })).toBe(ui);
  expect(order(run(ui, three))).toBe("pqr");
  expect(run(initial("", ""), { type: "move", name: "p", to: 1 }).feed).toBeNull();
});

test("the search belongs to the session on the screen", () => {
  const ui = run(start("a@p", "b@p"), { type: "search" });
  expect(ui.search).toBe(true);
  expect(run(ui, { type: "search" }).search).toBe(false);
  expect(run(ui, { type: "session", id: "a" }).search).toBe(true);
  expect(run(ui, { type: "session", id: "b" }).search).toBe(false);
  expect(run(ui, { type: "view", view: "overview" }).search).toBe(false);
  expect(run(ui, feed("a@p")).search).toBe(true);
  expect(run(ui, feed("b@p")).search).toBe(false);
  expect(run(start(), { type: "search" }).search).toBe(false);
});

test("a dialog about a card that is gone, or that is not the Operator's to send any more, closes", () => {
  const other = card("m@p");
  for (const dialog of [{ kind: "send", cards: ["m", "n"] }, { kind: "topics", cards: ["n"], x: 1, y: 2 }, { kind: "new", group: "p", cards: ["n", "m"] }] as const) {
    const ui = run(start("a@p"), withCards(other, card("n@p")), { type: "dialog", dialog });
    expect(run(ui, withCards(other, card("n@p"))).dialog).toEqual(dialog);
    expect(run(ui, withCards(other, card("n@p", { column: "work" }))).dialog).toBeNull();
    expect(run(ui, withCards(other, card("n@p", closedAt("2026-12-02T10:00:00Z")))).dialog).toBeNull();
    expect(run(ui, withCards(other)).dialog).toBeNull();
  }
  for (const dialog of [{ kind: "note" }, { kind: "new", group: "p" }] as const) {
    expect(run(start("a@p"), { type: "dialog", dialog }, withCards()).dialog).toEqual(dialog);
  }
});

test("the menu of a card closes when the card goes, and stays on one of the archive", () => {
  const dialog: Dialog = { kind: "cardMenu", card: "n", x: 1, y: 2 };
  expect(run(start("a@p"), withCards(card("n@p")), { type: "dialog", dialog }, withCards()).dialog).toBeNull();
  expect(run(start("a@p"), withCards(), { type: "dialog", dialog }, withCards(card("m@p"))).dialog).toEqual(dialog);
});

test("a dialog about a session that ended closes", () => {
  const dialogs: Dialog[] = [{ kind: "close", session: "b" }, { kind: "rename", session: "b" }, { kind: "sessionMenu", session: "b", x: 1, y: 2 }];
  for (const dialog of dialogs) {
    const ui = run(start("a@p", "b@p"), { type: "dialog", dialog });
    expect(run(ui, feed("a@p", "b@p")).dialog).toEqual(dialog);
    expect(run(ui, feed("a@p")).dialog).toBeNull();
    expect(run(start("a@p"), { type: "dialog", dialog }).dialog).toBeNull(); // it ended before the dialog came
  }
  const ui = run(start("a@p"), { type: "dialog", dialog: { kind: "switch" } });
  expect(run(ui, feed()).dialog).toEqual({ kind: "switch" });
  expect(run(ui, { type: "group", key: "q" }).dialog).toBeNull();
  expect(run(ui, { type: "session", id: "a" }).dialog).toBeNull();
  expect(run(ui, { type: "dialog", dialog: null }).dialog).toBeNull();
});

test("the rename and the menu of a session, of any group, close with the place they are in", () => {
  for (const dialog of [{ kind: "rename", session: "c" }, { kind: "sessionMenu", session: "c", x: 1, y: 2 }] as const) {
    const ui = run(start("a@p", "b@p", "c@q"), { type: "dialog", dialog });
    expect(ui.dialog).toEqual(dialog);
    expect(run(ui, { type: "board", change: { do: "unpick" } }).dialog).toEqual(dialog);
    for (const away of [{ type: "room" }, { type: "view", view: "overview" }, { type: "group", key: "q" }, { type: "session", id: "b" }] as const) {
      expect(run(ui, away).dialog).toBeNull();
    }
  }
  // Search Everywhere goes on in the other room.
  expect(run(start("a@p"), { type: "dialog", dialog: { kind: "everywhere" } }, { type: "room" }).dialog).toEqual({ kind: "everywhere" });
});

test("the menu of a finished session closes with its row and with the place it is in", () => {
  const dialog: Dialog = { kind: "finishedMenu", finished: "w", x: 1, y: 2 };
  const withRow = (...ids: string[]) => ({ type: "feed" as const, feed: { projects: [project("p")], sessions: [session("a@p")], finished: ids.map((id) => finished(`${id}@p`)) } });
  const ui = run(start("a@p"), withRow("w"), { type: "dialog", dialog });
  expect(ui.dialog).toEqual(dialog);
  expect(run(ui, withRow("w", "v")).dialog).toEqual(dialog);
  expect(run(ui, withRow("v")).dialog).toBeNull();
  expect(run(ui, feed("a@p")).dialog).toBeNull(); // from a core that knows none
  expect(run(ui, { type: "room" }).dialog).toBeNull();
});

test("a dialog closes only as the one of its kind", () => {
  const renaming = run(start("a@p"), { type: "dialog", dialog: { kind: "rename", session: "a" } });
  expect(run(renaming, { type: "dialog", dialog: null, only: "rename" }).dialog).toBeNull();
  const switching = run(renaming, { type: "dialog", dialog: { kind: "switch" } });
  expect(run(switching, { type: "dialog", dialog: null, only: "rename" }).dialog).toEqual({ kind: "switch" });
});

describe("the rooms", () => {
  test("the code room covers the sessions and shows the chosen session's checkout", () => {
    const ui = run(start("a@p", "b@p"), { type: "session", id: "b" }, { type: "room" });
    expect(roomOf(ui)).toBe("code");
    expect(shownSession(ui)).toBeNull();
    expect(codePlace(ui)).toEqual({ project: "p", dir: "/p/p", branch: "main" });
    expect(at(run(ui, { type: "room" }))).toBe("p/b");
  });

  test("a Project without sessions shows its main checkout", () => {
    expect(codePlace(run(start(), { type: "room", room: "code" }))).toEqual({ project: "p", dir: "/p/p", branch: "main" });
  });

  test("Folders and the Overview have no code room", () => {
    const code = run(start("a@p", "x"), { type: "room", room: "code" });
    expect(roomOf(run(code, { type: "group", key: "" }))).toBe("agents");
    expect(at(run(code, { type: "group", key: "" }))).toBe("folders/x");
    expect(codePlace(run(code, { type: "view", view: "overview" }))).toBeNull();
    expect(roomOf(run(code, { type: "view", view: "overview" }, { type: "view", view: "overview" }))).toBe("code"); // back from the Overview
    expect(run(code, { type: "group", key: "" }, { type: "room" }).room).toBe("code"); // no switch in Folders
  });

  test("showing a session goes to the agents' room", () => {
    const code = run(start("a@p", "b@q:waiting"), { type: "room", room: "code" });
    expect(at(run(code, { type: "nextWaiting" }))).toBe("q/b");
    expect(at(run(code, { type: "session", id: "a" }))).toBe("p/a");
  });

  test("the open views are the Overview's, or the room's on the screen; Folders has the agents' room's", () => {
    const agents = start("a@p", "x");
    expect(viewPlace(agents)).toBe("agents");
    expect(viewPlace(run(agents, { type: "room" }))).toBe("code");
    expect(viewPlace(run(agents, { type: "view", view: "overview" }))).toBe("overview");
    expect(viewPlace(run(agents, { type: "room" }, { type: "group", key: "" }))).toBe("agents");
  });

  test("a file of another Project or checkout shows that Project's code room at the checkout", () => {
    const wt = { ...session("c@q"), worktree: "/p/q-w", branch: "w" };
    const ui = run(initial("", ""), { type: "feed", feed: { projects: [project("p"), project("q", "w")], sessions: [session("a@p"), session("b@q"), wt] } });
    const there = run(ui, { type: "dialog", dialog: { kind: "recent" } }, { type: "code", group: "q", session: "c" });
    expect(codePlace(there)).toEqual({ project: "q", dir: "/p/q-w", branch: "w" });
    expect(there.dialog).toBeNull();
    expect(codePlace(run(ui, { type: "code", group: "q" }))).toEqual({ project: "q", dir: "/p/q", branch: "main" });
    expect(codePlace(run(ui, { type: "code", group: "q", session: "a" }))?.dir).toBe("/p/q"); // a session of another Project is not chosen
    expect(run(ui, { type: "code", group: "" })).toBe(ui); // Folders has no code room
  });

  test("the main checkout shows with no session in it, until the room or the group changes", () => {
    const wt = { ...session("c@q"), worktree: "/p/q-w", branch: "w" };
    const ui = run(initial("", ""), { type: "feed", feed: { projects: [project("p"), project("q", "w")], sessions: [session("a@p"), wt] } });
    const main = run(ui, { type: "code", group: "q", dir: "/p/q" });
    expect(codePlace(main)).toEqual({ project: "q", dir: "/p/q", branch: "main" });
    expect(projectPlace(main)).toEqual(codePlace(main));
    expect(agentsSession(main)).toBeNull(); // the Operator came for the repository alone
    expect(currentSession(main)?.id).toBe("c"); // the chosen session stays chosen
    const dir = (...actions: Action[]) => codePlace(run(main, ...actions))?.dir;
    expect(dir({ type: "view", view: "overview" }, { type: "view", view: "overview" })).toBe("/p/q"); // back from the Overview
    expect(dir({ type: "code", group: "q" })).toBe("/p/q"); // another file there
    expect(dir({ type: "code", group: "q", session: "c" })).toBe("/p/q-w");
    expect(dir({ type: "room" }, { type: "room" })).toBe("/p/q-w");
    expect(dir({ type: "group", key: "p" }, { type: "group", key: "q" })).toBe("/p/q-w");
  });

  describe("a checkout from the code room's picker", () => {
    const wt = { ...session("b@p"), worktree: "/p/p-one", branch: "one" };
    const feedOf = (...dirs: string[]): Action => ({ type: "feed", feed: { projects: [project("p", ...dirs), project("q", "w")], sessions: [session("a@p"), wt] } });
    const ui = run(initial("p", ""), feedOf("one", "two"), { type: "session", id: "b" }, { type: "room" });
    const pick = (group: string, dir: string): Action => ({ type: "code", group, dir, pick: true });

    test("shows with no session in it, also of another repository", () => {
      expect(codePlace(ui)).toEqual({ project: "p", dir: "/p/p-one", branch: "one" });
      expect(codePlace(run(ui, pick("p", "/p/p-two")))).toEqual({ project: "p", dir: "/p/p-two", branch: "two" });
      expect(codePlace(run(ui, pick("q", "/p/q-w")))).toEqual({ project: "q", dir: "/p/q-w", branch: "w" });
    });

    test("leaves the room's session as it is, and the room switch goes back to it", () => {
      const picked = run(ui, pick("p", "/p/p-two"), pick("q", "/p/q-w"));
      expect(agentsGroup(picked)?.key).toBe("p");
      expect(agentsSession(picked)?.id).toBe("b");
      expect(at(run(picked, { type: "room" }))).toBe("p/b");
      expect(codePlace(run(picked, { type: "room" }, { type: "room" }))?.dir).toBe("/p/p-one"); // and the room shows the session's checkout again
      expect(at(run(picked, { type: "group", key: "q" }, { type: "room" }))).toBe("q/-"); // a Project that the Operator chose stays
    });

    test("stays over the Overview and Settings, and through a feed, until it is gone", () => {
      const picked = run(ui, pick("p", "/p/p-two"));
      for (const way of [[{ type: "view", view: "overview" }, { type: "view", view: "overview" }], [{ type: "settings" }, { type: "settings" }], [feedOf("one", "two")]] as Action[][]) {
        expect(codePlace(run(picked, ...way))?.dir).toBe("/p/p-two");
      }
      expect(codePlace(run(picked, feedOf("one")))?.dir).toBe("/p/p-one");
    });

    test("a list of checkouts that git did not give changes nothing", () => {
      const broken: Action = { type: "feed", feed: { projects: [{ ...project("p"), worktrees: null, error: "no git" }], sessions: [wt] } };
      expect(codePlace(run(ui, pick("p", "/p/p-two"), broken))?.dir).toBe("/p/p-two");
    });
  });

  test("the Project's checkout is the same in both rooms; Folders and the Overview have none", () => {
    const agents = run(start("a@p", "b@p"), { type: "session", id: "b" });
    expect(projectPlace(agents)).toEqual({ project: "p", dir: "/p/p", branch: "main" });
    expect(codePlace(agents)).toBeNull();
    expect(projectPlace(run(agents, { type: "room" }))).toEqual(projectPlace(agents));
    expect(projectPlace(run(agents, { type: "view", view: "overview" }))).toBeNull();
    expect(projectPlace(run(start("x"), { type: "group", key: "" }))).toBeNull();
  });
});

describe("the shells", () => {
  const feedWith = (...shells: ReturnType<typeof shell>[]): Action => ({ type: "feed", feed: { projects: [project("p", "one"), project("q")], sessions: [shells[0], session("a@p"), ...shells.slice(1), session("x")] } });
  const ui = run(initial("", ""), feedWith(shell("s@p"), shell("t")), { type: "view", view: "overview", open: false });

  test("are apart from the sessions, which they never take the place of", () => {
    expect(ui.feed?.sessions.map((s) => s.id)).toEqual(["a", "x"]);
    expect(ui.shells.map((s) => s.id)).toEqual(["s", "t"]);
    expect(at(ui)).toBe("p/a");
    const only = run(initial("", ""), { type: "feed", feed: { projects: [project("p")], sessions: [shell("s@p")] } }, { type: "view", view: "overview", open: false });
    expect(at(only)).toBe("p/-");
  });

  test("one that is asked for shows in its view, each time, and the place stays", () => {
    const shown = run(ui, { type: "dialog", dialog: { kind: "everywhere" } }, { type: "session", id: "t" });
    expect([shown.shell, shown.dialog, at(shown)]).toEqual([{ id: "t" }, null, "p/a"]);
    expect(run(shown, { type: "session", id: "t" }).shell).not.toBe(shown.shell);
    const wanted = run(initial("p", "t"), feedWith(shell("s@p"), shell("t"))); // `booster -session t` opens a window
    expect([wanted.shell, wanted.wanted]).toEqual([{ id: "t" }, ""]);
  });

  test("a dialog about a shell closes when the shell ends", () => {
    const renaming = run(ui, { type: "dialog", dialog: { kind: "rename", session: "t" } });
    expect(run(renaming, feedWith(shell("s@p"), shell("t"))).dialog).toEqual({ kind: "rename", session: "t" });
    expect(run(renaming, feedWith(shell("s@p"))).dialog).toBeNull();
  });

  test("follow the checkout on the screen, a folder, or else the home folder", () => {
    const place = (...actions: Action[]) => followedPlace(run(ui, ...actions), "/home/me");
    expect(place()).toBe("/p/p");
    expect(place({ type: "session", id: "x" })).toBe("/p/x");
    expect(place({ type: "code", group: "p", dir: "/p/p-one", pick: true })).toBe("/p/p-one");
    expect(place({ type: "view", view: "overview" })).toBe("/home/me");
    expect(place({ type: "settings" })).toBe("/home/me");
    expect(place({ type: "session", id: "x" }, { type: "feed", feed: { projects: [project("p")], sessions: [] } })).toBe("/home/me"); // Folders with no session
  });
});

describe("the past sessions", () => {
  const all: Action = { type: "past" };
  const one = (id: string): Action => ({ type: "pastSession", id });
  const back: Action = { type: "leavePast" };
  const open = (ui: UI) => ui.past && (ui.past.session ?? `list ${ui.past.agent}:${ui.past.text}`);

  test("cover the place, which is there again after them", () => {
    const ui = run(start("a@p", "b@p"), { type: "session", id: "b" });
    const covered = run(ui, all);
    expect(open(covered)).toBe("list :");
    expect(shownSession(covered)).toBeNull();
    expect(viewPlace(covered)).toBe(viewPlace(ui));
    expect(at(run(covered, back))).toBe("p/b");
  });
  test("one leads back to the list as it was, and one from the tree to the place", () => {
    const list = run(start("a@p"), { type: "past", agent: "p" }, { type: "narrowPast", to: { text: "crate" } });
    expect(open(run(list, one("x"), back))).toBe("list p:crate");
    expect(open(run(start("a@p"), one("x"), one("y")))).toBe("y");
    expect(open(run(start("a@p"), one("x"), back))).toBeNull();
    expect(escapeOf(run(start("a@p"), one("x")))).toEqual(back);
  });
  test("go when the Operator goes to a place, also to the one that they cover", () => {
    const ui = run(start("a@p", "b@q"), all);
    const goes: Action[] = [{ type: "session", id: "a" }, { type: "session", id: "b" }, { type: "group", key: "q" }, { type: "view", view: "board" }, { type: "settings" }];
    for (const go of goes) expect(open(run(ui, go)), go.type).toBeNull();
    const board = run(start("a@p"), { type: "view", view: "board", open: true }, all, { type: "view", view: "board" });
    expect([open(board), board.view]).toEqual([null, "board"]);
  });
  test("stay over a change of the feed and over a dialog", () => {
    const ui = run(start("a@p"), one("x"), feed("a@p", "b@p"), { type: "dialog", dialog: { kind: "note" } });
    expect(open(ui)).toBe("x");
  });
  test("a session that starts shows over them only once the feed has it", () => {
    const ui = run(start("a@p"), all, { type: "session", id: "n" });
    expect(open(ui)).toBe("list :");
    expect(at(run(ui, feed("a@p", "n@p")))).toBe("p/n");
  });
});

describe("the map", () => {
  const map: Action = { type: "map" };
  const open = run(start("a@p", "b@q"), { type: "session", id: "a" }, map);

  test("covers the place, which is there again when it folds", () => {
    expect([open.map, at(open)]).toEqual([true, "p/a"]);
    expect([run(open, map).map, at(run(open, map))]).toEqual([false, "p/a"]);
    expect(run(open, { type: "map", open: true }).map).toBe(true);
    expect(escapeOf(open)).toEqual({ type: "map", open: false });
  });
  test("lies over the past sessions, which are there again after it", () => {
    const ui = run(start("a@p"), { type: "past", agent: "p" }, map);
    expect([ui.map, ui.past?.agent]).toEqual([true, "p"]);
    expect(run(ui, escapeOf(ui)!).past?.agent).toBe("p");
  });
  test("folds when the Operator goes to a place, also to the one that it covers", () => {
    const board = run(start("a@p"), { type: "view", view: "board", open: true }, map);
    const goes: [UI, Action][] = [[open, { type: "session", id: "a" }], [open, { type: "session", id: "b" }], [open, { type: "group", key: "q" }], [open, { type: "past" }], [open, { type: "pastSession", id: "x" }], [open, { type: "settings" }], [board, { type: "view", view: "board" }]];
    for (const [ui, go] of goes) expect(run(ui, go).map, JSON.stringify(go)).toBe(false);
    expect(run(board, { type: "view", view: "board" }).view).toBe("board");
    expect(run(open, { type: "settings" }).view).toBe("settings");
  });
  test("stays over a change of the feed and over a dialog, and a session that starts shows once the feed has it", () => {
    expect(run(open, feed("a@p", "b@q", "c@q"), { type: "dialog", dialog: { kind: "note" } }).map).toBe(true);
    const wanted = run(open, { type: "session", id: "n" });
    expect(wanted.map).toBe(true);
    const there = run(wanted, feed("a@p", "b@q", "n@q"));
    expect([there.map, at(there)]).toEqual([false, "q/n"]);
  });
});

describe("a transcript", () => {
  const hit = (session: string): Action => ({ type: "transcript", at: { session, turn: 2, query: "settings file" } });
  const open = run(start("a@p", "b@p", "c@q"), { type: "main", id: "a" }, { type: "dialog", dialog: { kind: "everywhere" } }, hit("b"));
  const shows = (ui: UI) => ui.transcript?.session ?? null;

  test("opens in its session's room, from any place", () => {
    expect(at(open)).toBe("p/b");
    expect(open.transcript).toEqual({ session: "b", turn: 2, query: "settings file" });
    expect(open.dialog).toBeNull();
    const overview = run(start("a@p", "c@q"), { type: "view", view: "overview", open: true }, hit("c"));
    expect([at(overview), shows(overview)]).toEqual(["q/c", "c"]);
    expect(shows(run(start("a@p"), { type: "room", room: "code" }, hit("a")))).toBe("a");
  });

  test("Esc leaves it for the terminal, and the next one goes to the main session", () => {
    const terminal = run(open, escapeOf(open)!);
    expect([at(terminal), shows(terminal)]).toEqual(["p/b", null]);
    const main = run(terminal, escapeOf(terminal)!);
    expect(at(main)).toBe("p/a");
    expect(escapeOf(run(open, { type: "room", room: "code" }))).toBeNull();
    expect(escapeOf(start("a@p"))).toBeNull(); // no Agent, so no main session
  });

  test("closes with another session, also the same one from the tree, another room or another place", () => {
    const leaves: Action[] = [{ type: "session", id: "a" }, { type: "session", id: "b" }, { type: "group", key: "q" }, { type: "room" }, { type: "view", view: "overview" }, { type: "settings" }, feed("a@p", "c@q")];
    for (const a of leaves) expect(shows(run(open, a)), JSON.stringify(a)).toBeNull();
    expect(shows(run(open, { type: "settings" }, { type: "settings" }))).toBeNull();
  });

  test("stays while the feed changes and a popup opens", () => {
    expect(shows(run(open, feed("a@p", "b@p:working", "c@q"), { type: "dialog", dialog: { kind: "everywhere" } }))).toBe("b");
  });

  test("has no scrollback to search, and a session that is gone has no transcript", () => {
    expect(run(open, { type: "search" }).search).toBe(false);
    expect(run(start("a@p"), { type: "search" }, hit("a")).search).toBe(false);
    expect(shows(run(start("a@p"), hit("gone")))).toBeNull();
  });
});

describe("the first setup", () => {
  const opens: Action = { type: "setup", open: true, first: true };
  const feedOf: Action = { type: "feed", feed: { projects: [], sessions: [session("a")] } };

  test("opens by itself over the Board only, and not once the Operator went somewhere", () => {
    const board = run(initial("", ""), feedOf);
    expect(run(board, opens).view).toBe("setup");
    expect(run(board, { type: "view", view: "overview" }, opens).view).toBe("overview");
    expect(run(board, { type: "session", id: "a" }, opens).view).toBe("sessions");
    expect(run(board, { type: "dialog", dialog: { kind: "note" } }, opens).view).toBe("board");
    expect(run(initial("", "later"), feedOf, opens).view).toBe("sessions");
  });

  test("opens over any place when it is asked for, and Esc leads to the Board", () => {
    const ui = run(start("a@p"), { type: "setup", open: true });
    expect(ui.view).toBe("setup");
    expect(viewPlace(ui)).toBe("settings");
    expect(shownSession(ui)).toBeNull();
    expect(run(ui, escapeOf(ui)!).view).toBe("board");
    expect(run(ui, { type: "session", id: "a" }).view).toBe("sessions");
  });

  test("Settings goes back to it", () => {
    const ui = run(start("a@p"), { type: "setup", open: true }, { type: "settings" });
    expect(run(ui, { type: "settings" }).view).toBe("setup");
  });
});
