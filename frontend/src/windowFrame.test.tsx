import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { Limits } from "./core";
import { Dock } from "./Dock";
import { WindowFrame, type FrameState } from "./frame";
import { Glass } from "./Glass";
import { Island } from "./Island";
import { readLayout } from "./layout";
import { Side, ViewKeys, type SlotDrag } from "./Slots";
import { Strip } from "./Strip";

const noop = () => {};
const html = (node: ReactElement) => renderToStaticMarkup(node);
const titles = (markup: string) => [...markup.matchAll(/ title="([^"]*)"/g)].map((m) => m[1].replace(/&#x27;/g, "'"));
const frame = (more: Partial<FrameState>) => {
  const f = new WindowFrame();
  f.take({ n: 1, own: true, round: true, maximized: false, ...more });
  return f;
};

describe("the strip", () => {
  const actions = { minimize: noop, toggleMaximize: noop, close: noop, windowMenu: noop };
  const strip = (f: WindowFrame, asks = false) => html(<Strip frame={f} actions={actions} asks={asks} island={<b>the island</b>} children={<b>keys</b>} />);

  test("the window's buttons stand at the ends that the desktop names", () => {
    expect(titles(strip(frame({ right: ["minimize", "maximize", "close"] })))).toEqual(["Minimize", "Maximize", "Close"]);
    const left = strip(frame({ left: ["close"], right: [] }));
    expect(left.indexOf("Close")).toBeLessThan(left.indexOf("the island"));
    expect(titles(strip(frame({ right: ["maximize"], maximized: true })))).toEqual(["Restore"]);
  });

  test("where the system draws the frame there are none", () => expect(titles(strip(new WindowFrame()))).toEqual([]));

  test("booster's mark is lit while an agent waits", () => {
    expect(strip(frame({}), true)).toContain('class="home asks"');
    expect(strip(frame({}))).toContain('class="home"');
  });
});

describe("the island", () => {
  const island = (more: Partial<Parameters<typeof Island>[0]> = {}) => html(<Island name="harbour" what="Fix the tide tables" state="working" tip="feat, ~/code/harbour" onSwitch={noop} rooms={null} waiting={0} onNextWaiting={noop} lost={false} {...more} />);

  test("it names the place and the session, and leads to another Project", () => {
    expect(island()).toContain("<strong>harbour</strong>");
    expect(titles(island())[0]).toBe("Switch Project (Ctrl+Shift+P)\nfeat, ~/code/harbour");
    expect(island({ onSwitch: undefined })).not.toContain("<button");
  });

  test("each side of the switch says what its room holds", () => {
    const rooms = { room: "code" as const, waiting: 1, changed: 12, onRoom: noop };
    expect(titles(island({ rooms })).slice(-2)).toEqual(["The agents: 1 waits for you (Ctrl+Shift+Space)", "The code: 12 files changed (Ctrl+Shift+Space)"]);
    expect(titles(island({ rooms: { ...rooms, waiting: 0, changed: 0 } })).slice(-2)).toEqual(["The agents (Ctrl+Shift+Space)", "The code (Ctrl+Shift+Space)"]);
  });

  test("the bead counts the agents that wait, and is not there for none", () => {
    expect(island({ waiting: 2 })).toMatch(/class="bead"[^>]*title="2 agents wait for you: go to the next one \(Ctrl\+Shift\+J\)">2</);
    expect(island()).not.toContain("bead");
  });

  test("a lost core stands before the place", () => expect(island({ lost: true })).toMatch(/<strong>Core lost<\/strong><span class="what">harbour/));
});

describe("the dock", () => {
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const dock = (limits?: Limits, restarts = 0) => html(<Dock limits={limits} onNoticeSettings={noop} restarts={restarts} onRestarts={noop} children={null} />);

  test("the rings show how much of each limit is used, and their tip has the numbers", () => {
    const page = dock({ fiveHour: { percent: 42, resetsAt: later }, sevenDay: { percent: 130, resetsAt: later } } as Limits);
    expect(page.match(/stroke-dasharray="[^"]*"/g)).toEqual(['stroke-dasharray="42 100"', 'stroke-dasharray="100 100"']);
    expect(titles(page)[0]).toMatch(/5 hours: 42% used, resets .*\n7 days: 130% used/);
  });

  test("with no limits known there are no rings", () => expect(dock()).not.toContain("rings"));

  test("sessions that wait for a restart have a button with their number", () => {
    expect(dock(undefined, 3)).toContain('<span class="badge">3</span>');
    expect(dock()).not.toContain("<button");
  });
});

describe("the views' buttons and the sides", () => {
  const drag: SlotDrag = { handlers: { onPointerDown: noop, onPointerMove: noop, onPointerUp: noop, onPointerCancel: noop }, justEnded: () => false };
  const at = (open: Record<string, unknown>, project = true) => ({ layout: readLayout({ open: { agents: open } }), place: "agents" as const, project });
  const keys = (slots: Parameters<typeof ViewKeys>[0]["of"], project = true) => html(<ViewKeys of={slots} at={at({ leftTop: "files" }, project)} badges={{ changes: 7 }} commands={{ onToggle: noop, onMenu: noop }} drag={drag} />);

  test("each slot has a group, and an empty one is still a place to drop a view", () => {
    const page = keys(["leftTop", "leftBottom", "bottom"]);
    expect(page.match(/data-drop="\w+"/g)).toEqual(['data-drop="leftTop"', 'data-drop="leftBottom"', 'data-drop="bottom"']);
    expect(titles(page)).toEqual(["Agents (Ctrl+Shift+1)", "Projects", "Files (Ctrl+Shift+2)", "Changes (Ctrl+Shift+3)", "Shells (Ctrl+Shift+`)"]);
    expect(page).toMatch(/data-view="files" aria-pressed="true"/);
    expect(page).toContain('<span class="badge">7</span>');
  });

  test("a view of a Project has no button where there is none", () => expect(titles(keys(["leftTop"], false))).toEqual(["Agents (Ctrl+Shift+1)", "Projects"]));

  test("a side with nothing open keeps its dock, and goes without one", () => {
    const closed = at({ leftTop: null, rightTop: null });
    expect(html(<Side side="left" at={closed} view={() => null} foot={<b>dock</b>} />)).toBe('<aside class="glass-side on-glass folded left"><b>dock</b></aside>');
    expect(html(<Side side="right" at={closed} view={() => null} />)).toBe("");
    expect(html(<Side side="left" at={at({ leftTop: "agents" })} view={(id) => <i>{id}</i>} foot={<b>dock</b>} />)).toMatch(/style="width:276px".*<i>agents<\/i>.*<b>dock<\/b>/);
  });
});

test("the glass has the picture for the theme's ground on each monitor", () => {
  const f = frame({
    monitors: [{ x: 0, y: 0, width: 1920, height: 1080 }, { x: 1920, y: 0, width: 1920, height: 1080 }],
    picture: { dark: "/glass/2/dark.jpg", light: "/glass/2/light.jpg", width: 3840, height: 2160, fit: "cover" },
    plain: { dark: "#101820", light: "#e8eef4" },
  });
  expect(html(<Glass frame={f} light={false} />).match(/\/glass\/2\/dark\.jpg/g)).toHaveLength(2);
  expect(html(<Glass frame={f} light />)).toMatch(/background-color:#e8eef4.*\/glass\/2\/light\.jpg/);
  expect(html(<Glass frame={new WindowFrame()} light={false} />)).not.toContain("desk");
});
