import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { project, shell } from "./fixtures";
import { followSession, keep, placeLabel, shellTabs, shownShell } from "./shells";
import { ShellsTool } from "./ShellsTool";
import type { FrameOf } from "./Slots";
import type { Shells } from "./useShells";

vi.mock("./SearchBar", () => ({ SearchBar: () => null })); // its terminal needs a page
vi.mock("./Kept", () => ({ Kept: ({ children }: { children: unknown }) => children }));

const home = "/home/me";
const projects = [project("p", "one")];
const running = [shell("a@p"), shell("b@p"), shell("c@p", "/p/p-one")];
const nothing = () => {};

const html = (followed: string, more: { slot?: string; pick?: typeof followSession; renaming?: string; starting?: boolean } = {}) => {
  const shown = shownShell(more.pick ?? followSession, followed, running, home);
  const shells = {
    tabs: shellTabs(running, projects, home), shown, label: placeLabel(shown.place, projects, home), starting: more.starting ?? false, attach: undefined, wantsKeys: false,
    terminals: { shown: () => undefined }, onKeysTaken: nothing, takeKeys: nothing, pick: nothing, follow: nothing, start: nothing, openHere: nothing,
  } as unknown as Shells;
  const frame = { slot: more.slot ?? "bottom", onMenu: nothing, onFold: nothing } as unknown as FrameOf;
  return renderToStaticMarkup(
    <ShellsTool frame={frame} shells={shells} renaming={more.renaming ?? null} onRenamed={nothing} onMenu={nothing} onClose={nothing} onLeave={nothing} searching={false} onSearchClose={nothing} />,
  );
};
const header = (h: string) => /<header>.*?<\/header>/s.exec(h)![0];
const selected = (h: string) => [...h.matchAll(/aria-selected="true"[^>]*>.*?<span class="name">([^<]*)<\/span>(?:<span class="which">([^<]*)<\/span>)?/g)].map((m) => [m[1], m[2]].filter(Boolean).join(" "));

describe("the Shells view", () => {
  test("has a tab per shell and the home folder's, the shown one selected", () => {
    const h = html("/p/p-one");
    expect(h.match(/role="tab"/g)).toHaveLength(4);
    expect(selected(h)).toEqual(["p · one"]);
    expect(h).toContain("Follows the session");
    expect(h).not.toContain("Open a shell here");
  });

  test("offers a shell where none runs, and selects no tab then", () => {
    const h = html("/p/q");
    expect(h).toContain("No shell in <strong>/p/q</strong> yet.");
    expect(h).toContain("Open a shell here");
    expect(selected(h)).toEqual([]);
    expect(h).toMatch(/class="follow"[^>]*disabled=""/); // there is nothing to pin
  });

  test("says that a shell starts, with no offer", () => {
    const h = html(home, { starting: true });
    expect(h).toContain("A shell starts in ~…");
    expect(h).not.toContain("Open a shell here");
    expect(selected(h)).toEqual(["~"]);
  });

  test("says that it keeps a shell", () => {
    const h = html("/p/p-one", { pick: keep(followSession, { place: "/p/p", shell: running[1] }) });
    expect(selected(h)).toEqual(["p 2"]);
    expect(h).toContain("Pinned");
    expect(h).not.toContain("Follows the session");
  });

  test("has its tabs in the header of the bottom panel, and under it in a side slot", () => {
    expect(header(html("/p/p"))).toContain('role="tablist"');
    expect(header(html("/p/p", { slot: "rightBottom" }))).not.toContain('role="tablist"');
    expect(html("/p/p", { slot: "rightBottom" })).toContain('role="tablist"');
  });

  test("the renamed shell has its name as a field in its tab", () => {
    expect(html("/p/p", { renaming: "c" }).match(/<input/g)).toHaveLength(1);
  });
});
