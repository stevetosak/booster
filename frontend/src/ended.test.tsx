import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { closeQuestion } from "./closing";
import type { Session, WayBack } from "./core";
import { endedText, wayText } from "./ended";
import { EndedStrip } from "./EndedStrip";
import { past, session } from "./fixtures";
import { Facts } from "./PastSessionPage";
import { sessionMenu } from "./sessionMenu";

const at = new Date(2026, 11, 14, 12, 5).toISOString();
const ended = (more: Partial<Session> = {}): Session => ({ ...session("w@infra:waiting"), kind: "claude", stopped: { at }, ...more });
const words = (html: string) => html.replace(/<[^>]+>/g, "|").split("|").filter(Boolean);
const noop = () => {};

describe("the strip under the terminal of a session that ended", () => {
  const strip = (s: Session, taskOpen = false) => renderToStaticMarkup(<EndedStrip session={s} taskOpen={taskOpen} onBack={noop} onClose={noop} />);

  test("says when it ended and offers both ways on", () => {
    expect(words(strip(ended(), true))).toEqual(["Claude Code ended here at 12:05", "Its Task is still open. The conversation is kept.", "Close it", "Bring it back (Enter)"]);
  });
  test("names a Task only when it is open", () => expect(endedText(ended(), false).about).toBe("The conversation is kept."));
  test("says why it did not start again", () => {
    expect(endedText(ended({ stopped: { at, why: "exit status 1" } }), true)).toEqual({ title: "Claude Code did not start again", about: "exit status 1. What it said last is above.", returns: false });
  });
  test("offers no second way back while it comes back", () => {
    expect(strip(ended({ restart: "program" }))).toContain("disabled");
    expect(strip(ended())).not.toContain("disabled");
  });
});

test("only a session that ended has the way back in its menu", () => {
  expect(sessionMenu(ended()).map((e) => e.command)).toContain("bringBack");
  expect(sessionMenu(ended({ stopped: undefined })).map((e) => e.command)).not.toContain("bringBack");
});

test("the close of an ended session asks only for the prompts that wait in it", async () => {
  const core = { commands: vi.fn(async () => []) };
  expect(await closeQuestion({ ...session("w@infra:working"), stopped: { at } }, core)).toBeNull();
  const waiting = { count: 1, reason: "turn" as const, first: "look at the log" };
  expect(await closeQuestion(ended({ waiting }), core)).toEqual({ kind: "close", session: "w" });
});

describe("the way back of a past session", () => {
  const facts = (way: WayBack | null) =>
    words(renderToStaticMarkup(<Facts of={{ ...past("w@harbour"), dirGone: false, conversation: true }} home="/p" now={new Date(at)} way={way} onSession={noop} />));

  test("is told only where something is to know", () => {
    expect(facts(null)).not.toContain("Way back");
    expect(facts({ open: true })).not.toContain("Way back");
    expect(facts({ open: true, branch: "feat/cart" })).toContain("Its checkout is gone. booster makes it again from the branch feat/cart.");
  });
  test("says why there is none, and leads to the session that is in its way", () => {
    expect(wayText({ open: false, why: "its conversation is gone" })).toEqual({ text: "It cannot come back: its conversation is gone.", closed: true });
    expect(facts({ open: false, why: "its conversation runs in another session", session: "x" })).toContain("Go to that session");
  });
});
