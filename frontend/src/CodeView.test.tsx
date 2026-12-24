import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CodeView } from "./CodeView";
import { emptyCheckout, type OpenFile } from "./code";
import type { Changes } from "./core";
import type { ReviewPlace } from "./editor/diff";

const file = (path: string, more: Partial<OpenFile> = {}): OpenFile => ({
  path, version: "1", state: "ready", error: "", dirty: false, saving: false, conflict: "", review: false, preview: false, base: "", baseError: "", ...more,
});
const inReview = { review: true, base: "0a1b" };
const changes = { since: "main", files: [{ path: "src/days.ts", status: "modified" }, { path: "old.ts", status: "removed" }] } as unknown as Changes;
const noop = () => {};

/** The room with the first file on the screen. */
function draw(files: OpenFile[], place: ReviewPlace | null = null) {
  return renderToStaticMarkup(
    <CodeView
      checkout={{ ...emptyCheckout, files, active: files[0]?.path ?? null }}
      editor={{ editor: "ready", editorError: "" }}
      picker={null}
      changes={changes}
      room={{ subscribeCursor: () => noop, cursor: () => null, reviewPlace: () => place }}
      host={null as unknown as HTMLElement}
      onSelect={noop}
      onClose={noop}
      onFolder={noop}
      onTakeDisk={noop}
      onKeepMine={noop}
      onDiscard={noop}
      onStep={noop}
      onEdit={noop}
      onKeep={noop}
      onCopy={noop}
    />,
  );
}

const foot = (html: string) => html.slice(html.indexOf('<footer class="code-foot"'));
const way = (html: string) => /<div class="foot-island review-way"[\s\S]*/.exec(html)?.[0].split("<footer")[0] ?? "";
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("a file has its place at the foot, with folders that show themselves in Files", () => {
  const html = draw([file("src/calendar/days.ts"), file("README.md")]);
  expect(words(foot(html))).toBe("src calendar days.ts");
  expect(foot(html).match(/<button/g)).toHaveLength(2);
  expect(way(html)).toBe("");
});

test("a file outside the checkout has its whole path there", () => {
  expect(words(foot(draw([file("/usr/lib/lib.d.ts")])))).toBe("/usr/lib/lib.d.ts read-only");
});

test("with no file there is no foot", () => {
  const html = draw([]);
  expect(html).not.toContain("code-foot");
  expect(html).toContain("No file is open.");
});

test("a review has its way over the code, and the foot says how the file changed", () => {
  const html = draw([file("src/days.ts", inReview)], { at: 2, of: 12 });
  expect(words(way(html))).toMatch(/^src\/ days\.ts change 2 of 12 .*Edit/);
  expect(way(html)).toContain('data-longest="change 12 of 12"'); // a step moves no button
  expect(words(foot(html))).toBe("changed since main");
});

test("the way has the room of its count before the changes are known, and a removed file has no editor to go to", () => {
  const html = draw([file("old.ts", { ...inReview, version: "" })]);
  expect(way(html)).toContain('data-longest="change 1 of 1"');
  expect(words(way(html))).not.toContain("Edit");
  expect(words(foot(html))).toBe("removed since main");
});
