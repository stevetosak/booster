import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { agentsOf, applyAsk, asking, AskWatch, draftOf, noteOf, quoteHead } from "./ask";
import { Core, type AskEvent, type AskThread, type Session } from "./core";

/** A WebSocket that the test opens, feeds and closes. */
class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }

  send(ev: AskEvent): void {
    this.onmessage?.({ data: JSON.stringify(ev) });
  }

  close(): void {
    this.closed = true;
    this.onclose?.();
  }
}

const last = () => FakeSocket.all[FakeSocket.all.length - 1];

const thread = (over: Partial<AskThread> = {}): AskThread => ({
  id: "t1",
  project: "p",
  dir: "/p/p",
  quote: { path: "internal/notes/notes.go", from: 161, to: 162, text: "s.sending.Lock()\ndefer s.sending.Unlock()", language: "go" },
  turns: [{ question: "Why the lock?", answer: "", tools: [], state: "asking", seconds: 0 }],
  running: true,
  ...over,
});

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the answer grows by the core's text, and a whole thread replaces it", () => {
  let t = applyAsk(null, { type: "thread", thread: thread() });
  t = applyAsk(t, { type: "text", turn: 0, text: "So that " });
  t = applyAsk(t, { type: "text", turn: 0, text: "a note goes out once." });
  expect(t?.turns[0].answer).toBe("So that a note goes out once.");
  expect(asking(t)).toBe(true);
  expect(applyAsk(t, { type: "text", turn: 3, text: "x" })).toBe(t); // a turn it does not have
  expect(applyAsk(null, { type: "text", turn: 0, text: "x" })).toBeNull();
  expect(applyAsk(t, { type: "thread" })).toBeNull(); // the checkout has none
  const done = applyAsk(t, { type: "thread", thread: thread({ turns: [{ ...t!.turns[0], state: "done", seconds: 7 }] }) });
  expect(asking(done)).toBe(false);
});

test("an answer as a note and as a draft names its quote", () => {
  const t = thread();
  const turn = { ...t.turns[0], answer: "So that a note goes out once.", state: "done" as const };
  expect(quoteHead(t.quote!)).toBe("notes.go 161 to 162");
  expect(quoteHead({ ...t.quote!, to: 161 })).toBe("notes.go 161");
  expect(noteOf(t, turn, "~/p")).toEqual({
    text: "Why the lock?\n\nSo that a note goes out once.",
    context: "the answer of Ask about code about lines 161 to 162 of internal/notes/notes.go (in ~/p)",
  });
  expect(noteOf({ ...t, quote: null }, turn, "~/p").context).toBe("the answer of Ask about code (in ~/p)");
  expect(draftOf(t, { ...turn, question: "Why\nthe lock?" })).toBe(
    "About lines 161 to 162 of internal/notes/notes.go, I asked:\n\n> Why\n> the lock?\n\nAsk about code answered:\n\nSo that a note goes out once.\n\n",
  );
});

test("an answer goes to the agents of its checkout, not to its shells or to other checkouts", () => {
  const s = (id: string, kind: Session["kind"], worktree: string) => ({ id, kind, worktree }) as Session;
  expect(agentsOf("/p/p", [s("a", "claude", "/p/p"), s("b", "shell", "/p/p"), s("c", "pi", "/p/p-w"), s("d", "pi", "/p/p")]).map((x) => x.id)).toEqual(["a", "d"]);
});

test("the watch follows the checkout, and connects again after a lost socket", async () => {
  const core = new Core({ base: "http://127.0.0.1:1", token: "tok" }, async () => ({ base: "http://127.0.0.1:1", token: "tok" }));
  const w = new AskWatch(core);
  const seen: boolean[] = [];
  w.subscribe(() => seen.push(w.snapshot().live));

  w.watch({ project: "p", dir: "/p/p" });
  const first = last();
  expect(new URL(first.url).pathname).toBe("/api/projects/p/ask");
  expect(new URL(first.url).searchParams.get("dir")).toBe("/p/p");
  first.send({ type: "thread", thread: thread() });
  expect(w.snapshot()).toMatchObject({ live: true, thread: { id: "t1" } });

  w.watch({ project: "p", dir: "/p/p" }); // the same checkout: the same socket
  expect(FakeSocket.all).toHaveLength(1);

  first.close();
  expect(w.snapshot()).toMatchObject({ live: false, thread: { id: "t1" } }); // the thread stays while it connects again
  await vi.advanceTimersByTimeAsync(1000);
  expect(FakeSocket.all).toHaveLength(2);
  last().send({ type: "thread", thread: thread({ id: "t2" }) });
  expect(w.snapshot().thread?.id).toBe("t2");

  const second = last();
  w.watch({ project: "q", dir: "/p/q" });
  expect(second.closed).toBe(true);
  expect(w.snapshot()).toMatchObject({ place: { dir: "/p/q" }, thread: null, live: false });
  second.send({ type: "thread", thread: thread({ id: "late" }) }); // a closed socket's message counts no more
  expect(w.snapshot().thread).toBeNull();

  w.dispose();
  expect(last().closed).toBe(true);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(FakeSocket.all).toHaveLength(3); // no socket after the end
});
