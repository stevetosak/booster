import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { ChangesTool } from "./ChangesTool";
import { emptyCheckout, type CheckoutState } from "./code";
import type { Changes, Session, WrittenHere } from "./core";
import { FilesTool } from "./FilesTool";
import { session } from "./fixtures";
import type { FrameOf } from "./Slots";
import { orderOf, writerLabel, writersIn, writesOf } from "./written";
import { OrderBar, OrderButton, orderSessionClass, type Writes } from "./WrittenOrder";

const first: Session = { ...session("a@p"), title: "Settings file" };
const second: Session = { ...session("b@p"), title: "Three themes" };
const sessions = [first, second];
const here: WrittenHere = {
  last: "docs/plan.md",
  sessions: [
    { session: "a", files: ["docs/plan.md", "src/lib/a.go", "main.go"] },
    { session: "b", files: ["main.go"] },
  ],
};

describe("orderOf", () => {
  const of = (picked: string | null, shown: string | null, live = sessions) => orderOf(here, live, picked, shown);
  test("numbers the files of the session on the screen, the first written first", () => {
    expect(of(null, "a").session?.id).toBe("a");
    expect([...of(null, "a").numbers]).toEqual([["docs/plan.md", 1], ["src/lib/a.go", 2], ["main.go", 3]]);
    expect([...of(null, "a").folders]).toEqual(["docs", "src", "src/lib"]);
  });
  test("a picked session goes before it, while it lives", () => {
    expect(of("b", "a").session?.id).toBe("b");
    expect(of("b", "a", [first]).session?.id).toBe("a");
  });
  test("a session that wrote nothing here leaves it to the one started last", () => expect(of(null, "other").session?.id).toBe("b"));
  test("with no writer there is no order", () => {
    expect(orderOf({ sessions: [] }, sessions, "a", "a")).toEqual({ session: undefined, numbers: new Map(), folders: new Set() });
    expect(writersIn(null, sessions)).toEqual([]);
  });
});

test("the writers have their name and how much they wrote, since two can have one name", () => {
  expect(writersIn(here, sessions).map((s) => writerLabel(s, here))).toEqual(["Settings file · 3 files", "Three themes · 1 file"]);
});

test("a second write of the same file is news too", () => {
  const wrote = (lastWrite: string) => writesOf([{ ...first, filesWritten: 3, lastWrite }, second]);
  expect(wrote("2026-12-12T09:00:00Z")).not.toBe(wrote("2026-12-12T09:00:01Z"));
  expect(writesOf(sessions)).toBe("");
});

const noop = () => {};
const frame = { slot: "leftTop", onFold() {}, onMenu() {} } as FrameOf;
const writes = (ordered: boolean, picked: string | null = null, from: WrittenHere = here): Writes => ({ last: from.last, ordered, order: ordered ? orderOf(from, sessions, picked, "a") : null, onOrdered: noop, onSessions: noop });
const checkout: CheckoutState = {
  ...emptyCheckout,
  tree: { entries: { "": [{ name: "docs", dir: true }, { name: "img", dir: true }, { name: "src", dir: true }, { name: "go.mod" }, { name: "main.go" }], docs: [{ name: "plan.md" }, { name: "stack.md" }] }, errors: {}, open: ["docs"] },
};
const changes: Changes = {
  dir: "/p/p", base: "c0", since: "main",
  files: [
    { path: "docs/plan.md", status: "modified", added: 4, removed: 1 },
    { path: "go.mod", status: "modified", added: 2, removed: 0 },
    { path: "main.go", status: "untracked", added: 9, removed: 0 },
  ],
};
const files = (w: Writes) => renderToStaticMarkup(<FilesTool frame={frame} checkout={checkout} writes={w} onOpen={noop} onFolder={noop} onReveal={noop} />);
const changed = (w: Writes) => renderToStaticMarkup(<ChangesTool frame={frame} changes={changes} agents={[]} writes={w} reviewing={null} onReview={noop} onRefresh={noop} />);
/** Each row in short: its name, "*" for the mark, its number, "-" when it is dimmed. */
const rows = (html: string) =>
  [...html.matchAll(/<button class="(row[^"]*)"[\s\S]*?<\/button>/g)].map(([row, cls]) =>
    [/class="name[^"]*">([^<]*)/.exec(row)![1], row.includes('class="wmark"') && "*", /class="wnum">(\d+)/.exec(row)?.[1], cls.includes("unwritten") && "-"].filter(Boolean).join(" "),
  );

test("the file that an agent wrote last has the mark in both views, with the order off too", () => {
  expect(rows(files(writes(false)))).toEqual(["docs", "plan.md *", "stack.md", "img", "src", "go.mod", "main.go"]);
  expect(rows(changed(writes(false)))).toEqual(["plan.md *", "go.mod", "main.go"]);
  expect(files(writes(false))).toContain('aria-label="An agent wrote this file last"');
  expect(files(writes(false, null, { sessions: [] }))).not.toContain("wmark");
});

test("Written order numbers the session's files in both views and dims the rest, but not a folder that holds one", () => {
  expect(rows(files(writes(true)))).toEqual(["docs", "plan.md * 1", "stack.md -", "img -", "src", "go.mod -", "main.go 3"]);
  expect(rows(changed(writes(true)))).toEqual(["plan.md * 1", "go.mod -", "main.go 3"]);
  expect(changed(writes(true))).toContain("+2"); // a file with no number keeps its lines
  expect(changed(writes(true))).not.toContain("+9");
});

test("another session in the bar gives its own numbers, and the mark stays", () => {
  expect(rows(files(writes(true, "b")))).toEqual(["docs -", "plan.md * -", "stack.md -", "img -", "src -", "go.mod -", "main.go 1"]);
  expect(rows(changed(writes(true, "b")))).toEqual(["plan.md * -", "go.mod -", "main.go 1"]);
});

const text = (html: string) => html.replace(/<[^>]+>/g, "").trim();

test("the bar names the session and how many files it wrote; with no writer nothing is dimmed", () => {
  const bar = (w: Writes) => text(renderToStaticMarkup(<OrderBar writes={w} />));
  expect(bar(writes(true))).toBe("Order of Settings file 3 files, 1 the first");
  expect(bar(writes(true, "b"))).toBe("Order of Three themes 1 file, 1 the first");
  expect(bar(writes(false))).toBe("");
  const none = writes(true, null, { sessions: [] });
  expect(bar(none)).toBe("No agent wrote a file here yet.");
  expect(files(none)).not.toContain("unwritten");
});

/** The props of the first element of a tree that has a class. */
function propsOf(node: ReactNode, className: string): Record<string, unknown> | undefined {
  if (Array.isArray(node)) return node.map((n) => propsOf(n, className)).find(Boolean);
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  return node.props.className === className ? node.props : propsOf(node.props.children as ReactNode, className);
}

test("the name in the bar opens the list of the sessions under it, and the header has the switch", () => {
  const asked: unknown[] = [];
  const w: Writes = { ...writes(true), onSessions: (at) => asked.push(at), onOrdered: () => asked.push("switch") };
  const click = (node: ReactNode, cls: string) => (propsOf(node, cls)!.onClick as (ev: unknown) => void)({ currentTarget: { getBoundingClientRect: () => ({ left: 40, bottom: 60 }) } });
  click(OrderBar({ writes: w }), orderSessionClass);
  click(OrderButton({ writes: w }), "icon-btn");
  expect(asked).toEqual([{ x: 40, y: 64 }, "switch"]);
  for (const draw of [files, changed]) {
    expect(draw(writes(true))).toMatch(/title="Written order: number the files a session wrote" aria-pressed="true"/);
    expect(draw(writes(false))).toMatch(/title="Written order: number the files a session wrote" aria-pressed="false"/);
  }
});
