import { Minus } from "lucide-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Session, ShellCommand } from "./core";
import { DeleteCard } from "./DeleteCard";
import { CloseDialog, CloseFileDialog, NoteDialog } from "./dialogs";
import { card, session, shell } from "./fixtures";
import { RedQuestion } from "./RedQuestion";

const noop = () => {};

/** A question without its tags. */
const textOf = (node: ReactNode) => renderToStaticMarkup(node).replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
const end = (s: Session) => textOf(<CloseDialog session={s} of="harbour" home="/home/op" onClose={noop} onDismiss={noop} />);

test("the end of an agent's session names it, whose it is and what it does now", () => {
  const text = end({ ...session("a@p:working"), name: "Tide tables" });
  expect(text).toContain("|Tide tables|harbour|End it while Claude Code works?|");
  expect(text).toContain("|Keep it|Esc|End it|Enter|");
});

test("one that waits says what it asks", () => {
  const waits: Session = { ...session("a@p"), status: { state: "waiting", since: "", detail: "Bash" }, tool: { name: "Bash", detail: "npm install", since: "" } };
  expect(end(waits)).toContain("|End it while it waits for you?|");
  expect(end(waits)).toContain("|May it run this? |npm install|");
});

test("the end of an agent says that the prompts that wait in it are lost", () => {
  const asks = (count: number) => end({ ...session("a@p:idle"), waiting: { count, reason: "draft", first: "look" } });
  expect(asks(1)).toContain("The prompt that waits in it is not delivered then.");
  expect(asks(3)).toContain("The 3 prompts that wait in it are not delivered then.");
});

const askFor = (commands: ShellCommand[] | null) => textOf(<CloseDialog session={shell("a@p")} of="p" shell="booster 2" commands={commands} home="" onClose={noop} onDismiss={noop} />);

test("the end of a shell names its tab and the command that runs in it", () => {
  const text = askFor([{ line: "npm run dev", state: "foreground" }]);
  expect(text).toContain("|booster 2|shell in p|End it and what runs in it?|");
  expect(text).toContain("|npm run dev| still runs in it.");
});

test("the end of a shell says how each of its commands runs, and counts those past the fifth", () => {
  const text = askFor([{ state: "foreground" }, { line: "vim", state: "stopped" }, ...["a", "b", "c", "d", "e"].map((line) => ({ line, state: "background" as const }))]);
  expect(text).toContain("|A command still runs in it.");
  expect(text).toContain("|vim| is stopped in it.");
  expect(text).toContain("|c| still runs in its background.");
  expect(text).not.toContain("|d|");
  expect(text).toContain("And 2 more.");
});

test("the end of a shell says when the core cannot tell what runs", () => {
  expect(askFor(null)).toContain("|End this shell?|");
  expect(askFor(null)).toContain("booster cannot tell whether a command runs in it.");
});

test("a file whose edits are lost says which one, where, and why they cannot be saved", () => {
  const text = textOf(<CloseFileDialog path="src/calendar/days.ts" why="the file was removed on disk." onClose={noop} onDismiss={noop} />);
  expect(text).toContain("|days.ts|src/calendar|Close it and lose its edits?|");
  expect(text).toContain("booster cannot save them: the file was removed on disk.");
});

test("a card that goes for good says how much goes with it", () => {
  const drop = (...notes: string[]) => textOf(<DeleteCard card={card("c@harbour", { title: "Offline maps", notes: notes.map((text) => ({ text, written: "" })) })} onDelete={noop} onDismiss={noop} />);
  expect(drop("a")).toContain("|Offline maps|harbour|Delete this card for good?|");
  expect(drop("a")).toContain("Your words go with it, and nothing brings it back.");
  expect(drop("a", "b")).toContain("Its 2 notes go with it, and nothing brings them back.");
});

test("a yes that cannot be given yet is off", () => {
  const ask = (ready?: boolean) => renderToStaticMarkup(<RedQuestion label="Remove" sign={Minus} name="pier" asks="Remove it?" yes="Remove it" ready={ready} onYes={noop} onDismiss={noop} />);
  expect(ask()).not.toContain("disabled");
  expect(ask(false)).toMatch(/<button class="act first"[^>]* disabled=""/);
});

test("in a new note the words have the keys, and not the title above them", () => {
  const html = renderToStaticMarkup(<NoteDialog initial={{ project: "p", title: "", text: "" }} projects={["p"]} onChange={noop} onSave={noop} onDismiss={noop} />);
  expect(html.match(/<(\w+)[^>]*data-first/)?.[1]).toBe("textarea");
  expect(html.indexOf('aria-label="Title"')).toBeLessThan(html.indexOf('aria-label="The note"'));
});
