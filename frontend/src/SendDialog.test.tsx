import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Paper } from "./CardWays";
import type { Session } from "./core";
import { session } from "./fixtures";
import { ProjectMarks } from "./ProjectMark";
import { SendDialog } from "./SendDialog";

const noop = () => {};
const text = (node: ReactNode) => renderToStaticMarkup(node).replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
const card = (
  <Paper name="Offline maps" projects={["harbour"]}>
    The whole island is one dead zone.
  </Paper>
);
const send = (sessions: Session[], more: { as?: "prompt" | "draft"; onNew?(): void } = {}) => <SendDialog what="the card" paper={card} as={more.as ?? "prompt"} sessions={sessions} home="/home/op" onSend={noop} onNew={more.onNew} onDismiss={noop} />;

test("the card stands beside those that can take it, each with what it does, and a new session is the last", () => {
  const said = text(send([session("a@harbour:working"), session("b@harbour:idle")], { onNew: noop }));
  expect(said).toContain("|Offline maps|The whole island is one dead zone.|harbour|Who takes it?|");
  expect(said).toMatch(/\|works\|.*\|idle\|A new session\|It goes to the session as its next prompt\.\|Enter sends it\|/);
});

test("an answer goes to an agent at work as a draft, and never to a new session", () => {
  const said = text(send([session("a@harbour:idle")], { as: "draft" }));
  expect(said).not.toContain("A new session");
  expect(said).toContain("It goes into the input of the session, and nothing is sent.");
});

test("a row has the mark of its Project only where the sessions are of several", () => {
  const marks = new Map([
    ["harbour", { letters: "ha", colour: 0 }],
    ["ledger", { letters: "le", colour: 1 }],
  ]);
  const marked = (...ids: string[]) => {
    const html = renderToStaticMarkup(<ProjectMarks.Provider value={marks}>{send(ids.map(session))}</ProjectMarks.Provider>);
    return html.slice(html.indexOf("Who takes it?")).match(/class="pmark/g)?.length ?? 0;
  };
  expect([marked("a@harbour", "b@harbour"), marked("a@harbour", "b@ledger")]).toEqual([0, 2]);
});
