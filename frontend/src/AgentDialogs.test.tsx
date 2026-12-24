import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { KalfaState } from "./core";
import { LacksKalfa, MakeAgent, RemoveAgent } from "./AgentDialogs";

const nothing = () => {};
const never = () => new Promise<never>(nothing);

test("making an Agent waits for kalfa's plan before its yes, and writes nothing by itself", () => {
  const makeAgent = vi.fn(never);
  const html = renderToStaticMarkup(<MakeAgent core={{ kalfa: never, agentPlan: never, makeAgent }} project="pier" home="/home/op" onMade={nothing} onSetup={nothing} onDismiss={nothing} />);
  expect(html).toContain('aria-label="Make pier an Agent"');
  expect(html).toContain("Its name");
  expect(html).toMatch(/role="status" aria-busy="true"/);
  expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Make it an Agent<kbd>Enter/);
  expect(makeAgent).not.toHaveBeenCalled();
});

test("removing an Agent says what stays, and waits for kalfa's plan before its yes", () => {
  const removeAgent = vi.fn(never);
  const html = renderToStaticMarkup(<RemoveAgent core={{ removalPlan: never, removeAgent }} agent="harbour" onRemoved={nothing} onDismiss={nothing} />);
  expect(html).toContain('aria-label="Remove the Agent harbour"');
  expect(html).toContain("Its repository stays");
  expect(html).toMatch(/role="status" aria-busy="true"/);
  expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Remove it<kbd>Enter/);
  expect(removeAgent).not.toHaveBeenCalled();
});

test("where kalfa is missing or too old, the way to the setup stands in the place of what makes an Agent", () => {
  const lacks = (stand: "missing" | "old") => renderToStaticMarkup(<LacksKalfa label="New Agent" kalfa={{ stand } as KalfaState} onSetup={nothing} onDismiss={nothing} />);
  expect(lacks("missing")).toContain("kalfa is not installed");
  expect(lacks("old")).toContain("kalfa needs an update");
  expect(lacks("old")).toMatch(/Not now<kbd>Esc.*Set up booster<kbd>Enter/);
});
