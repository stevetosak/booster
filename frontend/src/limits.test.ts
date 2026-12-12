import { expect, test } from "vitest";
import { limitTexts, untilReset } from "./limits";

const now = new Date(2026, 11, 12, 11, 0);
const at = (h: number, day = 12) => new Date(2026, 11, day, h, 0).toISOString();

test("each limit with its reset, until that moment", () => {
  const limits = { fiveHour: { percent: 31.4, resetsAt: at(14) }, sevenDay: { percent: 58, resetsAt: at(9, 16) } };
  expect(limitTexts(limits, now)).toEqual([
    { name: "5h", percent: 31, tip: "5 hours: 31% used, resets at 14:00" },
    { name: "7d", percent: 58, tip: "7 days: 58% used, resets on Wednesday at 09:00" },
  ]);
  expect(limitTexts(limits, new Date(2026, 11, 12, 14, 0)).map((l) => l.name)).toEqual(["7d"]);
  expect(untilReset(limits, now)).toBe(3 * 3_600_000);
  expect(untilReset(limits, new Date(2026, 11, 12, 14, 0))).toBe(91 * 3_600_000);
});

test("no limits before an agent reports them", () => {
  expect(limitTexts(undefined, now)).toEqual([]);
  expect(untilReset(undefined, now)).toBeNull();
  expect(untilReset({ fiveHour: { percent: 5, resetsAt: at(10) } }, now)).toBeNull();
});
