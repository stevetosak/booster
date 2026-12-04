import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CloseDialog } from "./dialogs";
import { session } from "./fixtures";

const noop = () => {};

test("ending one session names it and its state", () => {
  const html = renderToStaticMarkup(<CloseDialog sessions={[session("a@p:working")]} onClose={noop} onDismiss={noop} />);
  expect(html).toContain("End “Claude Code”?");
  expect(html).toContain("Claude Code is working");
  expect(html).toContain("End it (Enter)");
});

test("ending the others counts them and lists the agents that work or wait", () => {
  const html = renderToStaticMarkup(
    <CloseDialog sessions={[session("a@p:working"), session("b@p"), session("c@p:waiting")]} onClose={noop} onDismiss={noop} />,
  );
  expect(html).toContain("End 3 sessions?");
  expect(html.match(/<li>/g)).toHaveLength(2);
  expect(html).toContain("End them (Enter)");
});
