import { expect, test, vi } from "vitest";
import { Settings, type SettingsWriter } from "./settings";

/** A writer whose writes end when the test says so. */
function writer() {
  const writes: { key: string; value?: unknown; end(ok: boolean): Promise<void> }[] = [];
  const write = (key: string, value?: unknown) =>
    new Promise<unknown>((resolve, reject) => {
      writes.push({ key, value, end: async (ok) => (ok ? resolve({ ok: true }) : reject(new Error("refused")), await Promise.resolve()) });
    });
  const w: SettingsWriter = { put: (key, value) => write(key, value), remove: (key) => write(key) };
  return { w, writes };
}

const file = "/home/u/.config/booster/settings.json";
const layout = (left: number) => ({ size: { left } });

test("the settings are empty and not ready until the core sends them", () => {
  const s = new Settings(writer().w);
  expect(s.snapshot()).toEqual({ settings: {}, file: "", fault: "", ready: false });
  s.take({ file, settings: { layout: layout(300) }, fault: "settings.json: a fault" });
  expect(s.snapshot()).toEqual({ settings: { layout: layout(300) }, file, fault: "settings.json: a fault", ready: true });
});

test("a change shows at once and stays until the core's message has it", async () => {
  const { w, writes } = writer();
  const s = new Settings(w);
  s.take({ file, settings: { other: 1, layout: layout(300) } });
  const done = s.set("layout", layout(400));
  expect(s.snapshot().settings).toEqual({ other: 1, layout: layout(400) });
  s.take({ file, settings: { other: 2, layout: layout(300) } }); // an older message, while the write goes on
  expect(s.snapshot().settings).toEqual({ other: 2, layout: layout(400) });
  await writes[0].end(true);
  await done;
  expect(s.snapshot().settings.layout).toEqual(layout(400)); // the core's message has not come yet
  s.take({ file, settings: { other: 2, layout: layout(400) } });
  s.take({ file, settings: { other: 2, layout: layout(250) } }); // a hand edit after it
  expect(s.snapshot().settings.layout).toEqual(layout(250));
});

test("the last of several changes wins, and the core gets no older one after it", async () => {
  vi.useFakeTimers();
  try {
    const { w, writes } = writer();
    const s = new Settings(w);
    s.take({ file, settings: {} });
    const all = [400, 450, 500].map((left) => s.set("layout", layout(left)));
    const other = s.set("theme", "plum"); // another key does not wait
    expect(writes.map((w) => w.value)).toEqual([layout(400), "plum"]);
    await writes[0].end(true);
    s.take({ file, settings: { layout: layout(400) } });
    expect(s.snapshot().settings.layout).toEqual(layout(500));
    await vi.advanceTimersByTimeAsync(100);
    expect(writes.slice(2).map((w) => w.value)).toEqual([layout(500)]);
    for (const write of writes.slice(1)) await write.end(true);
    await Promise.all([...all, other]);
    s.take({ file, settings: { layout: layout(500), theme: "plum" } });
    expect(s.snapshot().settings.layout).toEqual(layout(500));
  } finally {
    vi.useRealTimers();
  }
});

test("a refused change brings back the core's value and fails", async () => {
  const { w, writes } = writer();
  const s = new Settings(w);
  s.take({ file, settings: { layout: layout(300) }, fault: "settings.json: line 1, column 2: x" });
  const done = s.set("layout", layout(400));
  void writes[0].end(false);
  await expect(done).rejects.toThrow("refused");
  expect(s.snapshot().settings.layout).toEqual(layout(300));
});

test("a removed key is gone at once, and stays gone once the core took it", async () => {
  const { w, writes } = writer();
  const s = new Settings(w);
  s.take({ file, settings: { layout: layout(300) } });
  const done = s.remove("layout");
  expect(s.snapshot().settings).toEqual({});
  expect(writes[0]).toMatchObject({ key: "layout", value: undefined });
  await writes[0].end(true);
  await done;
  expect(s.snapshot().settings).toEqual({});
  s.take({ file, settings: {} });
  expect(s.snapshot().settings).toEqual({});
});
