import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CloseDialog } from "./dialogs";
import type { ShellCommand } from "./core";
import { session, shell } from "./fixtures";

const noop = () => {};

test("ending one session names it and its state", () => {
  const html = renderToStaticMarkup(<CloseDialog session={session("a@p:working")} onClose={noop} onDismiss={noop} />);
  expect(html).toContain("End “Claude Code”?");
  expect(html).toContain("Claude Code is working");
  expect(html).toContain("End it (Enter)");
});


/** The question for a shell, without its tags. */
const askFor = (commands: ShellCommand[] | null) =>
  renderToStaticMarkup(<CloseDialog session={shell("a@p")} shell="booster 2" commands={commands} onClose={noop} onDismiss={noop} />).replace(/<[^>]*>/g, "|");

test("ending a shell names its tab and the command that runs in it", () => {
  const text = askFor([{ line: "npm run dev", state: "foreground" }]);
  expect(text).toContain("End the shell “booster 2”?");
  expect(text).toContain("|npm run dev| still runs in it.");
  expect(text).toContain("End it (Enter)");
});

test("ending a shell says how each of its commands runs, and counts those past the fifth", () => {
  const text = askFor([{ state: "foreground" }, { line: "vim", state: "stopped" }, ...["a", "b", "c", "d", "e"].map((line) => ({ line, state: "background" as const }))]);
  expect(text).toContain("|A command still runs in it.");
  expect(text).toContain("|vim| is stopped in it.");
  expect(text).toContain("|c| still runs in its background.");
  expect(text).not.toContain("|d|");
  expect(text).toContain("And 2 more.");
});

test("ending a shell says when the core cannot tell what runs", () => {
  expect(askFor(null)).toContain("booster cannot tell whether a command runs in it.");
});
