import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { session } from "./fixtures";
import { MovedStrip } from "./MovedStrip";

const at = new Date(2026, 11, 26, 19, 42);
const strip = (more: Partial<Parameters<typeof MovedStrip>[0]> = {}) =>
  renderToStaticMarkup(<MovedStrip session={session("s1@harbor:idle")} moved={{ to: "macbook", since: at.toISOString(), session: { host: "booster", id: "s1" } }} closed={false} now={new Date(2026, 11, 26, 20)} onContinue={() => {}} onClose={() => {}} {...more} />);

test("it says which machine has the work and since when, and that this session is no part of it", () => {
  expect(strip()).toMatch(/<strong>macbook has this work since 19:42<\/strong><span>What you type here is no part of it.<\/span>[^]*Close it[^]*Continue here/);
  expect(strip({ moved: { to: "macbook", session: { host: "booster", id: "s1" } } })).toContain("<strong>macbook has this work</strong>");
});

test("work that is done there, or is not in the list, has nothing to go on with", () => {
  const html = strip({ closed: true, onContinue: undefined });
  expect(html).toContain("This work was finished on macbook");
  expect(html).not.toContain("Continue here");
});
