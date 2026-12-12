import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CheckoutPicker } from "./CheckoutPicker";
import { checkoutsOf } from "./crew";
import { agent, project, session } from "./fixtures";

const projects = [project("infra"), project("booster", "one", "two")];
const owner = agent("kalfa", { repositories: ["infra", "booster"].map((p) => ({ key: p, project: p })) });
const html = (shown: string) =>
  renderToStaticMarkup(
    <CheckoutPicker
      at={{ x: 0, y: 0 }} of="kalfa" shown={shown} onPick={() => {}} onDismiss={() => {}}
      rows={checkoutsOf(projects[1], owner, projects, [session("a@booster:idle"), session("b@booster:idle")])}
    />,
  );

test("the checkouts stand under their repository, with the one on the screen selected and said", () => {
  const h = html("/p/booster-one");
  expect([...h.matchAll(/<h3>([^<]*)/g)].map((m) => m[1])).toEqual(["infra", "booster"]);
  expect(h.match(/class="row"/g)).toHaveLength(4);
  expect(/title="([^"]*)" aria-current="true"/.exec(h)?.[1]).toBe("/p/booster-one");
  expect(h.match(/>shown</g)).toHaveLength(1);
});

test("a checkout says how many agents run in it", () => {
  expect(html("/p/infra")).toMatch(/title="2 agents run here"/);
});
