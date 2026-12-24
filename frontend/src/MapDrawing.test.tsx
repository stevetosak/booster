import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { Session } from "./core";
import { agent, finished, node, orchestrator, project, session, thread, tree } from "./fixtures";
import { linesOf, MapDrawing } from "./MapDrawing";
import { kinOf, mapScene, type MapNode } from "./mapNodes";
import { mapPlaces } from "./mapPlaces";
import { treeView } from "./tree";

const agents = [
  agent("quay", { main: "q", workers: [node("crates"), node("gate")], orchestrators: [orchestrator("night", { started: [node("ink")], sent: ["r1"] })] }),
  agent("infra", { main: "i", threads: [thread("r1", { from: { agent: "quay" }, summary: "raise the limit" })] }),
  agent("lamp", { threads: [thread("r2", { from: { agent: "infra" }, session: "l", summary: "a softer light" })] }),
  agent("still"),
];
const titled = (s: string, title: string, more: Partial<Session> = {}) => ({ ...session(s), title, ...more });
const live = [
  titled("q@quay:idle", "The quay this week"), titled("crates@quay:working", "Crates", { tool: { name: "Edit", detail: "/p/quay/src/crane.ts", since: "2026-12-12T10:20:00Z" } }),
  titled("night@quay:working", "The quay at night"), titled("ink@quay:waiting", "Ink"), titled("i@infra:idle", "Mail"), titled("l@lamp:working", "Dusk"), titled("alone@orchard:idle", "Pears"),
];
const scene = mapScene(treeView(tree(agents, [node("alone")]), live, [{ ...finished("gate@quay", { for: "q" }), title: "The gate" }], [project("orchard")]));

type More = Partial<Parameters<typeof MapDrawing>[0]> & { height?: number };
const html = ({ height = 846, ...more }: More = {}) => {
  const places = mapPlaces(scene.trees, { width: 1400, height, dock: { width: 280, column: false } });
  return renderToStaticMarkup(
    <MapDrawing
      scene={scene} places={places} lines={linesOf(scene, places)} kin={null} current={null} home="/home/me" now={new Date("2026-12-12T10:26:00Z")} card={null}
      noneOf={() => "a click starts it"} wayOf={() => () => {}} onMenu={() => {}} {...more}
    />,
  );
};
/** The classes and the words of a part of a box. */
const part = (h: string, kind: "box" | "now" | "name", id: string) => {
  const m = new RegExp(`<(\\w+)[^>]*class="map-${kind} ([^"]*)"[^>]*data-id="${id}"[^>]*>(.*?)</\\1>(?=<|$)`).exec(h);
  return m && { is: m[2].split(" "), says: m[3].replace(/<span class="(?:visually-hidden|pmark plain)"[^>]*>[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "|").split("|").map((t) => t.trim()).filter(Boolean) };
};

describe("the drawing of the map", () => {
  test("each box has its glass, its name and what its session does", () => {
    const h = html();
    expect(part(h, "name", "a:quay")!.says).toEqual(["quay", "The quay this week"]);
    expect(part(h, "box", "s:crates")!.is).toEqual(["session", "working"]);
    expect(part(h, "name", "s:crates")!.says).toEqual(["Crates"]);
    expect(h).toContain("<code>src/crane.ts</code>");
    expect(part(h, "name", "s:night")!.is).toContain("leads");
    expect(part(h, "name", "t:r1")!.says).toEqual(["quay", "raise the limit"]);
    expect(part(h, "name", "s:gate")!.is).toContain("finished");
    expect(part(h, "name", "g:orchard")!.says).toEqual(["orchard", "no Agent"]);
  });
  test("an Agent without a main session says why, and one with no session is a name without glass", () => {
    const h = html();
    expect(part(h, "name", "a:lamp")!.says).toEqual(["lamp", "a click starts it"]);
    expect(part(h, "name", "a:still")).toEqual({ is: ["head", "none", "quiet"], says: ["still"] });
    expect(part(h, "box", "a:still")).toBeNull();
  });
  test("the session on the screen under it is marked, and it is the current one for a reader", () => {
    const h = html({ current: "crates" });
    expect(part(h, "box", "s:crates")!.is).toContain("here");
    expect(h.match(/aria-current/g)).toHaveLength(1);
  });
  test("Tab stops at one box: that of the session on the screen, else the first one", () => {
    const stops = (h: string) => [...h.matchAll(/tabindex="0"[^>]*data-id="([^"]*)"/g)].map((m) => m[1]);
    expect([stops(html({ current: "ink" })), stops(html())]).toEqual([["s:ink"], ["a:quay"]]);
  });
  test("a branch has the light of what it leads to, and a thread an arrow", () => {
    const h = html();
    expect(h).toMatch(/<path class="branch waiting" d="M/);
    expect(h.match(/class="thread"/g)).toHaveLength(2);
    expect(h.match(/class="arrow"/g)).toHaveLength(2);
  });
  test("what belongs to the box under the pointer is marked, with the way to its Agent and the thread of its orchestrator", () => {
    const h = html({ kin: kinOf(scene, "s:ink") });
    expect(["a:quay", "s:night", "s:ink", "s:crates"].map((id) => part(h, "name", id)!.is.includes("kin"))).toEqual([true, true, true, false]);
    expect(h.match(/<g class="kin/g)).toHaveLength(4);
  });
  test("a low window leaves the words out", () => {
    expect(html({ height: 240 })).not.toContain("map-now");
    expect(part(html({ height: 240 }), "name", "s:crates")!.says).toEqual(["Crates"]);
  });
  test("what leads nowhere is no button for a reader, and each box finds the card of its row in the tree", () => {
    const h = html({ wayOf: (n: MapNode) => (n.kind === "thread" ? undefined : () => {}) });
    expect(h.match(/aria-disabled="true"/g)).toHaveLength(2);
    expect(["s:q", "s:crates", "t:r1", "a:lamp", "g:orchard"].filter((key) => !h.includes(`data-card="${key}"`))).toEqual([]);
  });
});
