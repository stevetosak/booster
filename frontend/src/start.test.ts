import { beforeEach, expect, test, vi } from "vitest";
import type { FrameState } from "./frame";

/** What the Operator sees, in its order. */
let seen: string[] = [];
let calm = false;
let restOpening = () => {};

vi.mock("./platform", () => ({
  wails: {
    tone: () => {},
    onFrame: async (take: (s: FrameState) => void) => take({ n: 1, own: true, glass: true, round: true, maximized: false }),
    drawn: () => seen.push("the window"),
  },
}));
vi.mock("./motion", () => ({ isCalm: () => calm }));
vi.mock("./theme/lastLook", () => ({ showLastLook: () => ({}) }));
vi.mock("./opening/opening", () => ({
  Opening: class {
    rested = new Promise<void>((done) => (restOpening = done));
    constructor(ground: string) {
      seen.push(`the opening on a ${ground} ground`);
    }
    leave = () => seen.push("the parts");
  },
}));

const root = { dataset: {} as DOMStringMap };
let start: typeof import("./start");
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal("document", { documentElement: root, querySelector: () => null });
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 16));
  [seen, calm, root.dataset] = [[], false, { ground: "light" }];
  start = await import("./start");
});

test("the window shows with its opening while the page is made; the parts come when the page is complete and the first stroke is over", async () => {
  void start.openWindow();
  await vi.advanceTimersByTimeAsync(100);
  expect(seen).toEqual(["the opening on a light ground", "the window"]);
  expect(root.dataset.frame).toBe("round");
  void start.pageStands();
  await vi.advanceTimersByTimeAsync(100);
  expect(root.dataset.shown).toBeUndefined();
  restOpening();
  await vi.advanceTimersByTimeAsync(0);
  expect(root.dataset.shown).toBe("");
  expect(seen.slice(2)).toEqual(["the parts"]);
});

test("for one who wants no movement the window shows with its page", async () => {
  calm = true;
  void start.openWindow();
  await vi.advanceTimersByTimeAsync(500);
  expect(seen).toEqual([]);
  void start.pageStands();
  await vi.advanceTimersByTimeAsync(100);
  expect(seen).toEqual(["the window"]);
  expect(root.dataset.shown).toBe("");
});

test("a page that does not get complete shows as it is after a while, once", async () => {
  void start.openWindow();
  await vi.advanceTimersByTimeAsync(700);
  restOpening();
  await vi.advanceTimersByTimeAsync(1200);
  expect(seen).not.toContain("the parts");
  await vi.advanceTimersByTimeAsync(500);
  expect(seen).toContain("the parts");
  void start.pageStands();
  await vi.advanceTimersByTimeAsync(500);
  expect(seen.filter((s) => s === "the parts")).toHaveLength(1);
});

test("a window that nobody sees draws no picture, and goes on all the same", async () => {
  vi.stubGlobal("requestAnimationFrame", () => {});
  let opened = false;
  void start.openWindow().then(() => (opened = true));
  await vi.advanceTimersByTimeAsync(400);
  expect(opened).toBe(true);
});
