import { describe, expect, test } from "vitest";
import type { Feed, FinishedSession, Session } from "./core";
import { finished, session } from "./fixtures";
import { askKey, leaveNews, noNews, takeNews, type News } from "./islandNews";

/** A session that waits since a moment. */
const waits = (text: string, since: string): Session => ({ ...session(text), status: { state: "waiting", since } });
const feed = (sessions: Session[], done: FinishedSession[] = []): Feed => ({ projects: [], sessions, finished: done });
const at = (more: Partial<Parameters<typeof takeNews>[2]> = {}) => ({ shown: null, busy: false, ...more });
const opened = (f: Feed): News => takeNews(noNews, f, at({ first: true }));
const asks = (n: News) => n.asks.map(askKey);
const words = (n: News) => n.words.map((w) => w.id);

describe("a question", () => {
  test("comes once, and what stood when the window opened does not come", () => {
    const start = opened(feed([waits("a@p", "1"), session("b@p:working")]));
    expect(asks(start)).toEqual([]);
    const both = feed([waits("a@p", "1"), waits("b@p", "2")]);
    const asked = takeNews(start, both, at());
    expect(asks(asked)).toEqual(["b 2"]);
    expect(asks(takeNews(leaveNews(asked), both, at()))).toEqual([]);
  });

  test("goes when it is answered or its session is on the screen, and another one of the same session comes anew", () => {
    const asked = takeNews(opened(feed([])), feed([waits("a@p", "1")]), at());
    expect(asks(takeNews(asked, feed([session("a@p:working")]), at()))).toEqual([]);
    expect(asks(takeNews(asked, feed([waits("a@p", "1")]), at({ shown: "a" })))).toEqual([]);
    expect(asks(takeNews(asked, feed([waits("a@p", "2")]), at()))).toEqual(["a 2"]);
  });

  test("waits behind the one before it, and through what the Operator has open", () => {
    const first = takeNews(opened(feed([])), feed([waits("a@p", "1")]), at());
    const both = takeNews(first, feed([waits("b@p", "2"), waits("a@p", "1")]), at({ busy: true }));
    expect(asks(both)).toEqual(["a 1", "b 2"]);
    expect(asks(leaveNews(both))).toEqual(["b 2"]);
  });

  test("of the session on the screen is seen already, so it does not come later", () => {
    const seen = takeNews(opened(feed([])), feed([waits("a@p", "1")]), at({ shown: "a" }));
    expect(asks(takeNews(seen, feed([waits("a@p", "1")]), at()))).toEqual([]);
  });
});

describe("a word that work is done", () => {
  test("comes once, also when the row was there at the start", () => {
    const start = opened(feed([], [finished("a@p")]));
    const more = feed([], [finished("a@p"), finished("b@p")]);
    const said = takeNews(start, more, at());
    expect(words(said)).toEqual(["b"]);
    expect(words(takeNews(leaveNews(said), more, at()))).toEqual([]);
  });

  test("gives way to a question and to what the Operator has open", () => {
    const done = feed([], [finished("a@p")]);
    expect(words(takeNews(opened(feed([])), done, at({ busy: true })))).toEqual([]);
    expect(words(takeNews(opened(feed([])), feed([waits("b@p", "1")], [finished("a@p")]), at()))).toEqual([]);
  });

  test("the last three wait for each other", () => {
    const four = ["a", "b", "c", "d"].map((id) => finished(`${id}@p`));
    expect(words(takeNews(opened(feed([])), feed([], four), at()))).toEqual(["b", "c", "d"]);
  });
});

test("nothing new gives the same news, so that nothing is drawn again", () => {
  const f = feed([waits("a@p", "1")], [finished("b@p")]);
  const n = opened(f);
  expect(takeNews(n, f, at())).toBe(n);
});
