import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Core, type Address, type Changes, type Feed, type FileChanges, type SettingsState, type ThemesState } from "./core";
import { Events, type EventHandlers } from "./events";

/** A WebSocket that the test opens and closes. */
class FakeSocket {
  static all: FakeSocket[] = [];
  static readonly OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  readonly sent: string[] = [];

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  send(data: string): void {
    this.sent.push(data);
  }
}

const last = () => FakeSocket.all[FakeSocket.all.length - 1];
const tokenOf = (s: FakeSocket) => new URL(s.url).searchParams.get("token");

function handlers() {
  const seen = { connected: [] as boolean[], unreachable: [] as string[], retry: [] as (number | null)[] };
  const h: EventHandlers = {
    feed: () => {},
    show: () => {},
    files: () => {},
    changes: () => {},
    settings: () => {},
    themes: () => {},
    elsewhere: () => {},
    connected: (yes) => seen.connected.push(yes),
    retry: (at) => seen.retry.push(at),
    unreachable: (why) => seen.unreachable.push(why),
  };
  return { h, seen };
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a lost core: the window is asked where the core is now, and the events follow it", async () => {
  const next: Address = { base: "http://127.0.0.1:2", token: "new" };
  const locate = vi.fn(async () => next);
  const core = new Core({ base: "http://127.0.0.1:1", token: "old" }, locate);
  const { h, seen } = handlers();
  const events = new Events(core, h);
  events.focus("s1");
  last().open();
  expect(tokenOf(last())).toBe("old");

  last().close();
  expect(seen.connected).toEqual([true, false]);
  expect(locate).not.toHaveBeenCalled(); // not before the retry
  await vi.advanceTimersByTimeAsync(1000);
  expect(locate).toHaveBeenCalledTimes(1);
  expect(FakeSocket.all).toHaveLength(2);
  expect(new URL(last().url).host).toBe("127.0.0.1:2");
  expect(tokenOf(last())).toBe("new");
  expect(core.attachURL("s1")).toBe("ws://127.0.0.1:2/api/sessions/s1/attach?token=new");

  last().open();
  expect(seen.connected).toEqual([true, false, true]);
  expect(last().sent).toEqual([JSON.stringify({ type: "focus", session: "s1", again: true })]); // the new core does not notify about it, and it is no new look
  events.close();
});

test("a session that the Operator came to with no connection is a new look for the core", async () => {
  const address = { base: "http://127.0.0.1:1", token: "t" };
  const events = new Events(new Core(address, async () => address), handlers().h);
  events.focus("s1");
  last().open();
  last().close();
  events.focus("s2");
  events.focus("s1"); // and back
  await vi.advanceTimersByTimeAsync(1000);
  last().open();
  expect(last().sent).toEqual([JSON.stringify({ type: "focus", session: "s1" })]);
  events.close();
});

test("a window that cannot start the core: the reason is shown, and the tries slow down", async () => {
  const locate = vi.fn(async (): Promise<Address> => {
    throw new Error("the core did not answer in time");
  });
  const core = new Core({ base: "http://127.0.0.1:1", token: "old" }, locate);
  const { h, seen } = handlers();
  const events = new Events(core, h);

  last().close();
  await vi.advanceTimersByTimeAsync(1000);
  expect(seen.unreachable).toEqual(["the core did not answer in time"]);
  expect(FakeSocket.all).toHaveLength(2); // the old address may still answer

  for (const wait of [2000, 4000, 8000, 16000, 30000, 30000]) {
    const tries = locate.mock.calls.length;
    last().close();
    await vi.advanceTimersByTimeAsync(wait - 1);
    expect(locate.mock.calls.length, `before ${wait} ms`).toBe(tries);
    await vi.advanceTimersByTimeAsync(1);
    expect(locate.mock.calls.length, `after ${wait} ms`).toBe(tries + 1);
  }

  locate.mockResolvedValueOnce({ base: "http://127.0.0.1:2", token: "new" });
  last().close();
  await vi.advanceTimersByTimeAsync(30000);
  expect(seen.unreachable[seen.unreachable.length - 1]).toBe("");
  last().close();
  await vi.advanceTimersByTimeAsync(1000); // the slow tries are over
  expect(FakeSocket.all).toHaveLength(10);
  events.close();
});

test("a closed Events neither asks nor connects again", async () => {
  const locate = vi.fn(async (): Promise<Address> => ({ base: "http://127.0.0.1:2", token: "new" }));
  const events = new Events(new Core({ base: "http://127.0.0.1:1", token: "old" }, locate), handlers().h);
  events.close();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(locate).not.toHaveBeenCalled();
  expect(FakeSocket.all).toHaveLength(1);
});

test("the feed reaches the window whole, cards included", () => {
  const got: Feed[] = [];
  const { h } = handlers();
  new Events(new Core({ base: "http://127.0.0.1:1", token: "t" }, async () => ({ base: "", token: "" })), { ...h, feed: (f) => got.push(f) });
  last().open();
  const view: Feed = {
    projects: [],
    sessions: [],
    cards: [{ id: "n1", project: "booster", column: "inbox", notes: [{ text: "an idea", written: "2026-12-01T16:17:00Z" }] }],
    topics: [{ id: "t1", name: "Parsing" }],
    sort: { running: false },
  };
  last().onmessage?.({ data: JSON.stringify({ type: "feed", ...view }) });
  expect(got).toEqual([view]);
});

test("the settings reach the window with the file's fault", () => {
  const got: SettingsState[] = [];
  const { h } = handlers();
  new Events(new Core({ base: "http://127.0.0.1:1", token: "t" }, async () => ({ base: "", token: "" })), { ...h, settings: (s) => got.push(s) });
  last().open();
  const state: SettingsState = { file: "/c/settings.json", settings: { layout: { size: { left: 300 } } }, fault: "settings.json: line 2, column 3: invalid character" };
  last().onmessage?.({ data: JSON.stringify({ type: "settings", ...state }) });
  expect(got).toEqual([state]);
});

test("the themes reach the window with the faults of the files", () => {
  const got: ThemesState[] = [];
  const { h } = handlers();
  new Events(new Core({ base: "http://127.0.0.1:1", token: "t" }, async () => ({ base: "", token: "" })), { ...h, themes: (s) => got.push(s) });
  last().open();
  const state: ThemesState = {
    themes: [{ id: "deep-water", name: "Deep water", own: false, ground: "dark", colors: { accent: "#f0f" }, glass: { ink: "#fff" }, terminal: { red: "#f00" }, syntax: { string: "#0f0" } }],
    faults: [{ file: "mine.json", fault: "line 1, column 2" }],
  };
  last().onmessage?.({ data: JSON.stringify({ type: "themes", ...state }) });
  expect(got).toEqual([state]);
});

test("the window says when the next try starts, and Try now starts it at once", async () => {
  vi.setSystemTime(10_000);
  const locate = vi.fn(async (): Promise<Address> => {
    throw new Error("no core");
  });
  const { h, seen } = handlers();
  const events = new Events(new Core({ base: "http://127.0.0.1:1", token: "t" }, locate), h);
  events.retryNow(); // connected: nothing to try
  expect(locate).not.toHaveBeenCalled();

  last().close();
  expect(seen.retry).toEqual([11_000]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(seen.retry).toEqual([11_000, null]);
  last().close();
  expect(seen.retry[2]).toBe(11_000 + 2000); // the failure doubled the wait

  events.retryNow();
  await vi.advanceTimersByTimeAsync(0);
  expect(locate).toHaveBeenCalledTimes(2);
  expect(seen.retry[3]).toBeNull();
  await vi.advanceTimersByTimeAsync(2000);
  expect(locate).toHaveBeenCalledTimes(2); // the old try does not run as well

  last().open();
  expect(seen.retry[seen.retry.length - 1]).toBeNull();
  events.close();
});

test("the watch: sent once per change, again to a new core, and the changes reach the window", async () => {
  const changes: FileChanges[] = [];
  const { h } = handlers();
  const core = new Core({ base: "http://127.0.0.1:1", token: "t" }, async () => ({ base: "http://127.0.0.1:2", token: "u" }));
  const events = new Events(core, { ...h, files: (c) => changes.push(c) });
  last().open();
  const w = { project: "app", dir: "/p/app", folders: ["", "src"] };
  events.watch(w);
  events.watch({ ...w, folders: ["", "src"] });
  expect(last().sent).toEqual([JSON.stringify({ type: "watch", ...w })]);

  last().onmessage?.({ data: JSON.stringify({ type: "files", dir: "/p/app", paths: ["src/a.go"] }) });
  expect(changes).toEqual([{ dir: "/p/app", paths: ["src/a.go"] }]);

  last().close();
  await vi.advanceTimersByTimeAsync(1000);
  last().open();
  expect(last().sent).toEqual([JSON.stringify({ type: "watch", ...w })]);
  expect(changes[1]).toEqual({ dir: "/p/app", all: true }); // changes may have been missed meanwhile
  events.close();
});

test("the changes: asked for each time, again from a new core, and none once the window shows no checkout", async () => {
  const got: Changes[] = [];
  const { h } = handlers();
  const core = new Core({ base: "http://127.0.0.1:1", token: "t" }, async () => ({ base: "http://127.0.0.1:2", token: "u" }));
  const events = new Events(core, { ...h, changes: (c) => got.push(c) });
  const at = { project: "app", dir: "/p/app" };
  events.changes(at); // before the socket opens: sent once it does
  last().open();
  events.changes(at); // the refresh button reads them again
  const ask = JSON.stringify({ type: "changes", ...at });
  expect(last().sent).toEqual([ask, ask]);

  const list = { dir: "/p/app", base: "b", since: "main", files: [{ path: "a.go", status: "modified", added: 1, removed: 0 }] };
  last().onmessage?.({ data: JSON.stringify({ type: "changes", ...list }) });
  expect(got).toEqual([list]);

  last().close();
  await vi.advanceTimersByTimeAsync(1000);
  last().open();
  expect(last().sent).toEqual([ask]);

  events.changes(null);
  last().close();
  await vi.advanceTimersByTimeAsync(1000);
  last().open();
  expect(FakeSocket.all[FakeSocket.all.length - 2].sent).toEqual([ask, JSON.stringify({ type: "changes", project: "", dir: "" })]);
  expect(last().sent).toEqual([]);
  events.close();
});

test("the Operator who comes to the window is told to the core, and not while there is none", async () => {
  const address = { base: "http://127.0.0.1:1", token: "t" };
  const events = new Events(new Core(address, async () => address), handlers().h);
  events.active();
  last().open();
  expect(last().sent).toEqual([]);
  events.active();
  expect(last().sent).toEqual([JSON.stringify({ type: "active" })]);
  events.close();
});
