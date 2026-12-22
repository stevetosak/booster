import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { NewAgentPlan } from "./core";
import { NewAgent, yesOf } from "./NewAgent";

const nothing = () => {};
const never = () => new Promise<never>(nothing);

test("New Agent opens on its folder, says that the changes come before the yes, and makes nothing by itself", () => {
  const newAgent = vi.fn(never);
  const core = { folders: never, recent: never, addProject: never, kalfa: never, newAgentPlan: never, newAgent };
  const html = renderToStaticMarkup(
    <NewAgent core={core} home="/home/op" first="~/code/" now={new Date(0)} size={() => ({ cols: 80, rows: 24 })} onAgent={nothing} onMade={nothing} onSetup={nothing} onDismiss={nothing} />,
  );
  expect(html).toContain('aria-label="New Agent"');
  expect(html).toContain('value="~/code/"');
  expect(html).toContain("Type the name of a new folder after ~/code/");
  expect(html).toContain("What is it for?");
  expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Make the Agent/);
  expect(newAgent).not.toHaveBeenCalled();
});

test("the yes says what it does: a new Agent, the way to one that is there, or a second try", () => {
  const plan = (more: Partial<NewAgentPlan> = {}): NewAgentPlan => ({ dir: "/code/pier", name: "pier", owned: false, lives: false, steps: [], ...more });
  expect(yesOf(plan(), false)).toBe("Make the Agent");
  expect(yesOf(plan({ owned: true }), false)).toBe("Open pier");
  expect(yesOf(plan({ owned: true, lives: true }), false)).toBe("Show pier");
  expect(yesOf(plan({ owned: true }), true)).toBe("Try again");
});
