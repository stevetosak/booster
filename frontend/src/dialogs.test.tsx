import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CloseDialog } from "./dialogs";
import { session } from "./fixtures";

const noop = () => {};

test("ending one session names it and its state", () => {
  const html = renderToStaticMarkup(<CloseDialog session={session("a@p:working")} onClose={noop} onDismiss={noop} />);
  expect(html).toContain("End “Claude Code”?");
  expect(html).toContain("Claude Code is working");
  expect(html).toContain("End it (Enter)");
});

