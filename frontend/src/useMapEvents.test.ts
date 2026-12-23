import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AgentsTree, Session } from "./core";
import { agent, finished, node, session, thread, tree } from "./fixtures";
import type { MapLife } from "./mapLife";
import { mapScene, shapeOf } from "./mapNodes";
import { mapPlaces } from "./mapPlaces";
import { treeView } from "./tree";
import { tell } from "./useMapEvents";

beforeEach(() => void vi.stubGlobal("matchMedia", () => ({ matches: true }))); // no movement, so no page is needed
afterEach(() => void vi.unstubAllGlobals());

const asked = (verb: string, at: string) => thread("r1", { from: { agent: "quay" }, last: { verb, by: "quay", at } });
const agents = (last = asked("take", "1")): AgentsTree => tree([agent("quay", { main: "q", workers: [node("w")] }), agent("infra", { main: "i", threads: [last] })]);
const live = ["q@quay:idle", "w@quay:working", "i@infra:idle"].map(session);

const drawn = (of: AgentsTree, sessions: Session[], done: Parameters<typeof treeView>[2] = []) => {
  const view = treeView(of, sessions, done);
  const scene = mapScene(view);
  const { boxes } = mapPlaces(scene.trees, { width: 1400, height: 846, dock: { width: 280, column: false } });
  return { view, shape: shapeOf(scene), net: { scene, boxes, branches: new Map(), threads: new Map() } };
};
/** What the life of the map is told, one word for each. */
function told(before: ReturnType<typeof drawn>, after: ReturnType<typeof drawn>) {
  const said: string[] = [];
  const life = new Proxy({} as MapLife, { get: (_, name: string) => (...args: unknown[]) => (said.push([name, ...args.filter((a) => typeof a === "string")].join(" ")), Promise.resolve()) });
  const [rising, asking] = [new Map<string, Promise<void>>(), new Map<string, Promise<void>>()];
  tell(before, after, {} as HTMLElement, life, rising, asking);
  return { said, rising: [...rising.keys()], asking: [...asking.keys()] };
}
const now = (s: string, more: Partial<Session> = {}) => live.map((old) => (old.id === s.split("@")[0] ? { ...session(s), ...more } : old));
const was = drawn(agents(), live);

test("a drawing with nothing new tells nothing", () => {
  expect(told(was, drawn(agents(), [...live])).said).toEqual([]);
});
test("one that asks sends its light to the bead, and the island waits for it", () => {
  expect(told(was, drawn(agents(), now("w@quay:waiting")))).toEqual({ said: ["asks s:w"], rising: [], asking: ["w"] });
});
test("one that goes on with something else answers once, also when it began to work with it", () => {
  const tool = { name: "Edit", detail: "a.ts", since: "" };
  expect(told(was, drawn(agents(), now("w@quay:working", { tool }))).said).toEqual(["worksOn s:w"]);
  expect(told(was, drawn(agents(), now("q@quay:working", { tool }))).said).toEqual(["worksOn a:quay"]);
});
test("one that is done sends its light home", () => {
  const { said, rising } = told(was, drawn(agents(), live.filter((s) => s.id !== "w"), [finished("w@quay", { for: "q" })]));
  expect([said, rising]).toEqual([["finishes s:w"], ["w"]]);
});
test("one that starts gets its box when the others have made room", () => {
  const more = tree([agent("quay", { main: "q", workers: [node("w"), node("n")] }), agent("infra", { main: "i", threads: [asked("take", "1")] })]);
  expect(told(was, drawn(more, [...live, session("n@quay:working")])).said).toEqual(["makeRoom", "begins s:n"]);
});
test("a message on a thread is a letter, and what is no message sends none", () => {
  const after = (verb: string) => told(was, drawn(agents(asked(verb, "2")), live)).said;
  expect([after("ask"), after("answer"), after("reply"), after("done")]).toEqual([["sendLater t:r1 question"], ["sendLater t:r1 answer"], ["sendLater t:r1 request"], []]);
});
