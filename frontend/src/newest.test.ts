import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { newest } from "./newest";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A send whose ends the test says. */
function sends() {
  const sent: { value: number; end(): void; fail(): void }[] = [];
  const send = (value: number) => new Promise<void>((resolve, reject) => sent.push({ value, end: resolve, fail: () => reject(new Error(`no ${value}`)) }));
  return { sent, send, values: () => sent.map((s) => s.value) };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

test("one value is on its way at a time, and the newest goes next", async () => {
  const { sent, send, values } = sends();
  const put = newest(send);
  let ended = 0;
  for (const v of [1, 2, 3]) void put(v).then(() => ended++);
  expect(values()).toEqual([1]);
  sent[0].end();
  await settle();
  expect(values()).toEqual([1, 3]);
  expect(ended).toBe(0);
  sent[1].end();
  await settle();
  expect(ended).toBe(3);
  void put(4);
  expect(values()).toEqual([1, 3, 4]);
});

test("a rest lies between two values, whenever the second one comes, and the first goes at once", async () => {
  const { sent, send, values } = sends();
  const put = newest(send, 100);
  void put(1);
  void put(2);
  sent[0].end();
  await vi.advanceTimersByTimeAsync(60);
  void put(3);
  expect(values()).toEqual([1]);
  await vi.advanceTimersByTimeAsync(40);
  expect(values()).toEqual([1, 3]);
  sent[1].end();
  await vi.advanceTimersByTimeAsync(30);
  void put(4); // nothing was on its way
  expect(values()).toEqual([1, 3]);
  await vi.advanceTimersByTimeAsync(70);
  expect(values()).toEqual([1, 3, 4]);
  sent[2].end();
  await vi.advanceTimersByTimeAsync(500);
  void put(5);
  expect(values()).toEqual([1, 3, 4, 5]);
});

test("only a fault of the newest value counts, and the next one goes again", async () => {
  const { sent, send, values } = sends();
  const put = newest(send);
  const old = put(1);
  void put(2);
  sent[0].fail();
  await settle();
  expect(values()).toEqual([1, 2]);
  sent[1].end();
  await expect(old).resolves.toBeUndefined();
  const last = expect(put(3)).rejects.toThrow("no 3");
  sent[2].fail();
  await last;
  void put(4);
  expect(values()).toEqual([1, 2, 3, 4]);
});
