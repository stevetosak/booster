import { describe, expect, test } from "vitest";
import type { Offer, OfferClone } from "./core";
import { clonedPart, hostOf, isCloning, offerFor, offerName, offerOwners, offerRows, offerSays, offersLine } from "./offers";

const offer = (name: string, more: Partial<Offer> = {}): Offer => ({ key: `git.example/harbour/${name}`, agents: ["harbour"], ...more });
const clone = (more: Partial<OfferClone> = {}): OfferClone => ({ address: "git@git.example:harbour/x.git", dir: "/home/op/x", started: "", ...more });

test("a key has a name and a host", () => {
  expect([offerName("git.example/harbour/pier"), hostOf("git.example/harbour/pier")]).toEqual(["pier", "git.example"]);
});

test("no mark moves in the open island: one that came or was put away keeps its place, and what is new comes after them", () => {
  const names = (rows: ReturnType<typeof offerRows>) => rows.map((r) => offerName(r.offer.key) + (r.isHere ? " here" : r.offer.away ? " away" : ""));
  const first = offerRows([], [offer("dock", { away: true }), offer("pier", { clone: clone() }), offer("quay")]);
  expect(names(first)).toEqual(["pier", "quay", "dock away"]);
  const next = offerRows(first, [offer("buoy"), offer("dock", { away: true }), offer("quay", { away: true })]);
  expect(names(next)).toEqual(["pier here", "quay away", "dock away", "buoy"]);
  expect(next[0].offer.clone?.dir).toBe("/home/op/x"); // where it lies now
  expect(names(offerRows(next, [offer("buoy"), offer("pier")]))).toEqual(["pier", "quay here", "dock here", "buoy"]);
});

describe("the quiet line", () => {
  test("none with no offer, and none when each one is put away", () => {
    expect(offersLine([])).toBeNull();
    expect(offersLine([offer("pier", { away: true })])).toBeNull();
  });

  test("counts the offers that are not put away, and leads to the first", () => {
    expect(offersLine([offer("pier", { away: true }), offer("quay")])).toEqual({ text: "Clone or add 1 missing repository", key: "git.example/harbour/quay", cloning: false });
    expect(offersLine([offer("pier"), offer("quay")])?.text).toBe("Clone or add 2 missing repositories");
  });

  test("a clone that runs comes first, also of an offer that is put away, then one that failed", () => {
    const failed = offer("pier", { clone: clone({ failed: "no access" }) });
    expect(offersLine([offer("dock"), failed])).toMatchObject({ text: "pier is not cloned: see why", key: failed.key, cloning: false });
    expect(offersLine([failed, offer("quay", { away: true, clone: clone() })])).toMatchObject({ text: "Cloning quay", cloning: true });
    expect(offersLine([offer("pier", { clone: clone() }), offer("quay", { clone: clone() })])?.text).toBe("Cloning 2 repositories");
    expect(offersLine([{ ...failed, away: true }])).toBeNull();
  });
});

test("Switch Project names the offer that has what was typed, also one put away", () => {
  const all = [offer("pier"), offer("quay", { away: true })];
  expect(offerFor("", all)?.text).toBe("Clone or add 1 missing repository");
  expect(offerFor(" QUA ", all)).toEqual({ text: "Clone or add quay", key: "git.example/harbour/quay", cloning: false });
  expect(offerFor("dock", all)).toBeNull();
});

test("a clone has come as far as git received it, and never goes back while git puts it in its place", () => {
  const part = (progress?: string) => clonedPart(offer("pier", { clone: clone({ progress }) }));
  expect([part(), part("remote: Counting objects:  80% (40/50)"), part("Receiving objects:  42% (21/50), 1.20 MiB | 2.40 MiB/s"), part("Resolving deltas:   3% (1/33)"), part("Updating files:  12% (6/50)")]).toEqual([0, 0, 42, 100, 100]);
  expect([isCloning(offer("pier")), isCloning(offer("pier", { clone: clone() })), isCloning(offer("pier", { clone: clone({ failed: "x" }) }))]).toEqual([false, true, false]);
});

test("the Agents that own it are named where its own name does not say so", () => {
  expect([offerOwners(offer("pier", { agents: ["pier"] })), offerOwners(offer("pier")), offerOwners(offer("pier", { agents: ["pier", "quay"] }))]).toEqual(["", "The Agent harbour owns it.", "The Agents pier, quay own it."]);
});

test("the yes is told before it is said: what is cloned and where it goes, or which checkout is added", () => {
  const plan = { key: "git.example/harbour/pier", dir: "/home/op/Projects/pier", name: "pier" };
  expect(offerSays({ ...plan, way: "clone", address: "git@git.example:harbour/pier.git", reach: "ssh" }, "/home/op")).toEqual({
    text: "Clones", what: "git@git.example:harbour/pier.git", into: "~/Projects/pier", then: "and adds it as the Project", name: "pier",
  });
  expect(offerSays({ ...plan, way: "add" }, "/home/op")).toEqual({ text: "Its checkout is here already:", what: "~/Projects/pier", then: "becomes the Project", name: "pier" });
});
