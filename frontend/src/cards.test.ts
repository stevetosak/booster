import { describe, expect, test } from "vitest";
import { agentsFor, doingOf, endText, firstWords, fixedWhy, isRaw, markText, markWhy, mayGo, mayPlace, movedAt, nameOf, noteFoot, oneLine, projectName, quoted, readyText, startSays, startStuck, startText, theCards, verdictText } from "./cards";
import type { Card, CardMark, Session } from "./core";
import { card, closedAt, joined, session, shell } from "./fixtures";
import { ageText } from "./overview";

const now = new Date(2026, 11, 13, 12, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const question = { words: "Claude Code asks to run", what: "make check", code: true, since: at(13, 11, 48) };
const result = { done: "- one\n- two", verdict: "holds", at: at(13, 9) };
const begun = (more: Card["work"]): Partial<Card> => ({ column: "you", title: "Parser", task: { project: "p", id: "fix-parser" }, work: more });

describe("a card's name", () => {
  test("is its title, else the first words of its newest note", () => {
    expect(nameOf(card("1@p", { title: "Faster parser" }))).toBe("Faster parser");
    expect(nameOf(card("1@p", { notes: [{ text: "\n  the   parser\tis slow\nand more", written: "" }, { text: "older", written: "" }] }))).toBe("the parser is slow");
    expect(nameOf(card("1@p", { notes: [], made: true, task: { project: "p", id: "fix-parser" } }))).toBe("fix-parser");
  });
  test("is cut at a word", () => {
    expect(firstWords("one two three", 9)).toBe("one two…");
    expect(firstWords("onetwothree", 6)).toBe("onetwo…");
    expect(firstWords("one two", 7)).toBe("one two");
  });
});

test("a card is raw until an agent gave it more than the Operator's words", () => {
  expect(isRaw(card("t@p", { ...joined("topic"), title: "Parsing", yours: ["title"] }))).toBe(false);
  expect(isRaw(card("1@p"))).toBe(true);
  expect(isRaw(card("1@p", { title: "Mine", yours: ["title"] }))).toBe(true);
  expect(isRaw(card("1@p", { title: "Its own" }))).toBe(false);
  expect(isRaw(card("1@p", { title: "Mine", yours: ["title"], goal: "g" }))).toBe(false);
  expect(isRaw(card("1@p", { title: "A Task", made: true, notes: [] }))).toBe(false);
});

test("a card's age counts from what it waits since, and is short", () => {
  expect(movedAt(card("1@p", begun({ question })))).toBe(question.since);
  expect(movedAt(card("1@p", closedAt(at(12, 9))))).toBe(at(12, 9));
  expect([at(13, 12), at(13, 11, 48), at(13, 9, 10), at(12, 23)].map((iso) => ageText(iso, now))).toEqual(["now", "12 min", "2 h", "yesterday"]);
  expect(noteFoot({ text: "x", written: at(13, 9, 5), context: "the Board" }, now)).toBe("today 09:05, with the Board on the screen");
});

test("a card of Ready says what became of the yes to it", () => {
  const given = { id: "a", title: "Main" };
  const named = { ...session("a@p"), title: "The gates" };
  const says = (start: Card["start"], sessions: Session[] = []) => startText(card("1@p", { column: "ready", start }), sessions);
  expect(says(undefined)).toBe("");
  expect(says({ state: "given", session: given })).toBe("Given to “Main”");
  expect(says({ state: "given", session: given }, [named])).toBe("Given to “The gates”");
  expect(says({ state: "given", session: given, ended: true })).toBe("Its session has ended");
  expect(says({ state: "queued", session: given })).toBe("In line in “Main”");
  expect(says({ state: "line" })).toBe("Goes to its agent now");
  expect(says({ state: "line", before: 1 })).toBe("Goes to its agent after 1 card");
  expect(says({ state: "line", before: 3 })).toBe("Goes to its agent after 3 cards");
  expect(says({ state: "waits", for: "2", forName: "The gate", reason: "r" })).toBe("Waits for “The gate”");
  expect(says({ state: "failed", reason: "no Agent owns the Project p" })).toBe("Not given: no Agent owns the Project p");
  expect(says({ state: "elsewhere", machine: "den" })).toBe("Starts on den");
  expect(says({ state: "elsewhere" })).toBe("No machine starts it");
});

test("a card that no agent has needs the Operator, and the open card says what comes next", () => {
  const of = (start: Card["start"]) => card("1@p", { column: "ready", start });
  const session = { id: "a", title: "Main" };
  expect([of(undefined), of({ state: "line" }), of({ state: "given", session }), of({ state: "waits" }), of({ state: "elsewhere", machine: "den" })].map(startStuck)).toEqual([false, false, false, false, false]);
  expect([of({ state: "given", session, ended: true }), of({ state: "failed", reason: "r" }), of({ state: "elsewhere" })].map(startStuck)).toEqual([true, true, true]);
  expect(startSays(of({ state: "elsewhere", machine: "den" }), [])).toMatchObject({ text: "The machine den starts it.", next: expect.stringContaining("Start it here only when") as string });
  expect(startSays(of({ state: "waits", forName: "The gate", reason: "both change it", since: at(13, 9) }), [])).toMatchObject({ text: "Waits for “The gate”.", reason: "both change it", at: at(13, 9) });
  expect(startSays(card("1@p", { column: "work", work: {} }), [])).toBeNull();
});

describe("where a hand may put it", () => {
  const may = (more: Partial<Card>) => mayGo(card("1@p", more)).join(" ");
  test("the Operator's own card goes to Ready, back, and to Done", () => {
    expect(may({})).toBe("ready done");
    expect(may({ column: "ready" })).toBe("inbox ready done");
    expect(may(closedAt(at(12, 9)))).toBe("");
  });
  test("a marked card only closes, and stays where it stands", () => {
    const marked: Partial<Card> = { mark: { kind: "built", reason: "r" } };
    expect(may(marked)).toBe("done");
    expect(mayPlace(card("1@p", marked))).toBe(false);
    expect(mayPlace(card("1@p"))).toBe(true);
  });
  test("a card whose work has begun refuses with its reason, and only a result is for a hand", () => {
    expect(may({ column: "work" })).toBe("");
    expect(fixedWhy(card("1@p", { column: "work" }))).toContain("Its session says where it stands");
    expect(may(begun({ question }))).toBe("");
    expect(fixedWhy(card("1@p", begun({ question })))).toContain("waits for an answer");
    expect(may(begun({ result }))).toBe("done");
  });
});

describe("what it says", () => {
  const twin = card("2@p", { title: "Faster parser" });
  test("of a mark", () => {
    const marked = (mark: Card["mark"]) => markText(card("1@p", { mark }), [twin]);
    expect(marked({ kind: "duplicate", of: "2", reason: "the same wish" })).toBe("Same as “Faster parser”");
    expect(marked({ kind: "duplicate", of: "gone", reason: "the same wish" })).toBe("A duplicate: the same wish");
    expect(marked({ kind: "built", reason: "it is there", proof: "PR #12" })).toBe("Built: PR #12");
    expect(marked(undefined)).toBe("");
  });
  test("of a mark across two Projects, whose words are not kept: the other card is known by its id", () => {
    const marked = (mark: CardMark) => [markText(card("1@q", { mark }), [twin]), markWhy(mark)];
    expect(marked({ kind: "duplicate", of: "2", reason: "" })).toEqual(["Same as “Faster parser”", "It says the same as a card of another Project."]);
    expect(marked({ kind: "duplicate", of: "gone", reason: "" })[0]).toBe("A duplicate of another card");
    expect(marked({ kind: "built", reason: "" })).toEqual(["Built already", "Its work exists already."]);
  });
  test("of its end", () => {
    const ended = (more: Partial<Card["closed"]>) => endText(card("1@p", closedAt(at(12, 9), more as never)), []);
    expect(ended({})).toBe("Done by hand");
    expect(ended({ how: "accepted" })).toBe("Accepted");
    expect(ended({ how: "accepted", result: "Merged as PR #12" })).toBe("Merged as PR #12");
    expect(ended({ how: "sent", session: { id: "a", title: "Parser" } })).toBe("Sent to “Parser”");
    expect(ended({ how: "built" })).toBe("Built already");
  });
  test("of a Task's close", () => {
    expect(verdictText("holds")).toEqual({ text: "Its Done when holds.", met: true });
    expect(verdictText("not met").met).toBe(false);
    expect(verdictText(undefined).text).toContain("does not say");
    expect(oneLine(result.done)).toBe("one two");
  });
  test("of its session: what it does, or that none runs", () => {
    const c = card("1@p", { column: "work" });
    expect(doingOf(c, undefined, "", now)).toEqual({ state: "off", words: "No session runs", age: "" });
    expect(doingOf(c, session("a@p:working"), "", now).state).toBe("working");
    expect(doingOf(c, session("a@p:background"), "", now)).toMatchObject({ state: "background", words: "works, 1 in background" });
  });
});

test("cards go to the agents of their Projects, never to a shell", () => {
  const sessions = [session("a@p:idle"), shell("b@p"), session("c@q:working"), session("d@p:waiting"), session("e@r"), session("f")];
  expect(agentsFor([card("1@p")], sessions).map((s) => s.id)).toEqual(["a", "d"]);
  expect(agentsFor([card("1@p"), card("2@q")], sessions).map((s) => s.id)).toEqual(["a", "c", "d"]);
  expect([theCards(1), theCards(3)]).toEqual(["the card", "3 cards"]);
});

test("a card that was written with kalfa can have no Project and no note", () => {
  const c = card("1@p", { project: "", notes: [], title: "The tap", body: "It drips", added: at(13, 10) });
  expect([projectName(c.project), projectName("p"), nameOf(c), movedAt(c)]).toEqual(["No project", "p", "The tap", at(13, 10)]);
  expect([projectName("", true), projectName("p", true)]).toEqual(["Personal", "p"]);
  expect([[c], [c, c], [c, card("2@p")], [card("2@p")], [card("2@p"), card("3@q")]].map((list) => readyText(list))).toEqual([
    "“The tap” is Ready, but it has no Project: an agent starts it once you choose one on the card.",
    "2 cards are Ready, but they have no Project: an agent starts each one once you choose one on the card.",
    "2 cards are Ready. One of them has no Project: an agent starts it once you choose one on the card, and the others now.",
    `${quoted(card("2@p"))} is Ready: an agent starts it now.`,
    "2 cards are Ready: an agent starts them now.",
  ]);
  const ended = (how: "dropped" | "kalfa", result?: string) => endText({ ...c, ...closedAt(at(13, 11), { how, result } as never) }, []);
  expect([ended("dropped"), ended("dropped", "it holds"), ended("kalfa"), ended("kalfa", "it shuts")]).toEqual(["Dropped", "Dropped: it holds", "Done, as kalfa says", "it shuts"]);
});
