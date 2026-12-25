import { describe, expect, it } from "vitest";
import { Play } from "./play";

/** An element with only what a Play uses of it. */
function element() {
  const runs: { cancelled: boolean }[] = [];
  const animate = () => {
    const run = { cancelled: false, cancel: () => (run.cancelled = true) };
    runs.push(run);
    return run;
  };
  return { el: { style: { willChange: "" }, animate } as unknown as HTMLElement, runs };
}

describe("a play", () => {
  it("keeps the layer of all that moves until all of it is over", () => {
    const [bell, row, play] = [element(), element(), new Play()];
    play.run(bell.el, [], { duration: 1 });
    play.next(() => play.run(row.el, [], { duration: 1 }));
    expect([bell, row].map(({ el }) => el.style.willChange)).toEqual(["transform, opacity", "transform, opacity"]);
    play.end();
    expect([bell, row].map(({ el, runs }) => [el.style.willChange, runs[0].cancelled])).toEqual([["", true], ["", true]]);
  });

  it("makes no layer for a pseudo element, whose colour the page paints", () => {
    const [branch, play] = [element(), new Play()];
    play.run(branch.el, [], { duration: 1, pseudoElement: "::after" });
    expect(branch.el.style.willChange).toBe("");
  });

  it("begins the next scene before it ends the last one, so nothing stands without either", () => {
    const [bell, play, seen] = [element(), new Play(), [] as boolean[]];
    play.run(bell.el, [], { duration: 1 });
    play.next(() => seen.push(bell.runs[0].cancelled));
    expect([...seen, bell.runs[0].cancelled]).toEqual([false, true]);
  });
});
