import { expect, test } from "vitest";
import { WindowFrame } from "./frame";
import { WindowGlass } from "./windowGlass";

const drawing = (glass: boolean) => Object.assign(new WindowFrame(), { look: { own: true, glass, round: true, maximized: false } });

test("the last picture stays until the new one can be drawn", async () => {
  const answers: { resolve(address: string): void; reject(): void }[] = [];
  const glass = new WindowGlass(drawing(true), () => new Promise((resolve, reject) => answers.push({ resolve, reject })));
  expect(glass.picture).toBeUndefined();

  const first = glass.renew();
  answers[0].resolve("/glass.png?1");
  expect(await first).toBe("/glass.png?1");

  const second = glass.renew();
  expect(glass.picture).toBe("/glass.png?1");
  answers[1].reject();
  expect(await second).toBe("");
});

test("a window that draws no glass is not asked, so nothing waits for its answer", async () => {
  let asked = 0;
  const glass = new WindowGlass(drawing(false), async () => `/glass.png?${++asked}`);
  expect(glass.picture).toBe("");
  expect(await glass.renew()).toBe("");
  expect(asked).toBe(0);
});
