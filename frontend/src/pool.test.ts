import { beforeEach, expect, test, vi } from "vitest";
import type { Core } from "./core";
import type { Platform } from "./platform";
import { TerminalPool } from "./pool";

/** What the terminals went through since the last look. */
let went: string[] = [];
const since = () => went.splice(0);

vi.mock("./terminal", () => ({
  AttachedTerminal: class {
    constructor(_host: HTMLElement, _core: Core, _platform: Platform, readonly id: string) {
      went.push(`open ${id}`);
    }
    show = () => went.push(`show ${this.id}`);
    hide = () => went.push(`hide ${this.id}`);
    focus = () => went.push(`keys ${this.id}`);
    dispose = () => went.push(`end ${this.id}`);
  },
}));

let pool: TerminalPool;
beforeEach(() => {
  vi.stubGlobal("document", { createElement: () => ({ style: {} }) });
  pool = new TerminalPool({ append() {} } as unknown as HTMLElement, {} as Core, {} as Platform, () => {});
  went = [];
});

test("a session gets its terminal when it is shown first, and keeps it", () => {
  pool.sync(["a", "b", "c"], "b");
  expect(since()).toEqual(["open b", "show b", "keys b"]);
  pool.sync(["a", "b", "c"], "a");
  expect(since()).toEqual(["open a", "hide b", "show a", "keys a"]);
  pool.sync(["a", "b", "c"], "b");
  expect(since()).toEqual(["hide a", "show b", "keys b"]);
});

test("the terminal of a session that is gone ends, and with no session on the screen none opens", () => {
  pool.sync(["a", "b"], "a");
  since();
  pool.sync(["b"], null);
  expect(since()).toEqual(["end a"]);
});

test("a terminal that shows without the keys leaves them where they are", () => {
  pool.sync(["a"], "a", false);
  expect(since()).toEqual(["open a", "show a"]);
});
