import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FaultView, faultOf, Region } from "./Region";

const boom = faultOf(new Error("boom"));

describe("Region", () => {
  it("takes the fault of what a part of it threw", () => {
    const state = Region.getDerivedStateFromError(new Error("boom"));
    expect(state.fault?.message).toBe("boom");
    expect(state.fault?.detail).toContain("Error: boom");
  });

  it("keeps the fault while the place stays, and draws again at a new place", () => {
    const caught = { fault: boom, place: "overview" };
    expect(Region.getDerivedStateFromProps({ name: "The main area", place: "overview" }, caught)).toBeNull();
    expect(Region.getDerivedStateFromProps({ name: "The main area", place: "app" }, caught)).toEqual({ fault: null, place: "app" });
  });

  it("draws its content again on Try again, and then gives the keys back", () => {
    const back: string[] = [];
    const region = new Region({ name: "The main area", children: "content", onAgain: () => back.push("keys") });
    expect(region.render()).toBe("content");

    region.state = { fault: boom, place: undefined };
    const view = region.render() as ReactElement<{ onAgain(): void }>;
    expect(renderToStaticMarkup(view)).toContain("The main area cannot be shown.");
    let next: unknown;
    region.setState = (s, drawn) => {
      next = s;
      expect(back).toEqual([]);
      drawn?.();
    };
    view.props.onAgain();
    expect(next).toEqual({ fault: null });
    expect(back).toEqual(["keys"]);
  });

  it("puts its error view in the box it is given", () => {
    const region = new Region({ name: "Ask about code", frame: (v) => <div className="slot-box">{v}</div> });
    region.state = { fault: boom, place: undefined };
    expect(renderToStaticMarkup(region.render() as ReactElement)).toMatch(/^<div class="slot-box"><div class="fault" role="alert">/);
  });
});

describe("faultOf", () => {
  it("reads an Error, a thrown text and any other value", () => {
    expect(faultOf(new TypeError("")).message).toBe("TypeError");
    expect(faultOf("lost")).toEqual({ message: "lost", detail: "lost" });
    expect(faultOf({ code: 7 })).toEqual({ message: '{"code":7}', detail: '{"code":7}' });
    expect(faultOf(undefined).message).toBe("undefined");
  });
});

describe("FaultView", () => {
  const view = (line: boolean) => renderToStaticMarkup(<FaultView name="Files" fault={boom} line={line} onAgain={() => {}} onReload={() => {}} />);

  it("names the part and the fault, with Try again, Reload the window and the details", () => {
    const html = view(false);
    expect(html).toContain("Files cannot be shown.");
    expect(html).toContain('<p class="message">boom</p>');
    expect(html).toContain("Try again");
    expect(html).toContain("Reload the window");
    expect(html).toContain("<summary>Details</summary>");
  });

  it("is one line with Try again in a bar", () => {
    const html = view(true);
    expect(html).toContain("Files cannot be shown: boom");
    expect(html).toContain("Try again");
    expect(html).not.toContain("Reload the window");
  });
});
