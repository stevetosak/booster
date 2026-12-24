import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Core, CoreError, ShareError, type Share } from "./core";
import { askedFirst, KeptHere } from "./share";
import { ShareDialog } from "./ShareDialog";

const share = (yes: string, more: Partial<Share> = {}): Share => ({ project: "quay", cards: [{ name: "Faster reads", says: [{ name: "Title", text: "Faster reads" }, { name: "Note of 1 Dec 2026 15:00", text: "reads are slow\nin the morning" }] }], leftOut: null, yes, ...more });
const refused = (yes: string) => new ShareError("only the Operator says yes", share(yes));

describe("a change that brings text to the other machines", () => {
  /** A core whose text changes as often as there are yeses: it takes the last one. */
  const coreOf = (...yeses: string[]) => {
    let at = 0;
    const calls: (string | undefined)[] = [];
    const call = async (yes?: string) => {
      calls.push(yes);
      if (yes === yeses[yeses.length - 1]) return "done";
      throw refused(yeses[at++]);
    };
    return { call, calls };
  };
  test("is asked about, and made again with the yes to what was shown", async () => {
    const { call, calls } = coreOf("y1");
    const shown: string[] = [];
    expect(await askedFirst(call, async (s) => !!shown.push(s.yes))).toBe("done");
    expect([calls, shown]).toEqual([[undefined, "y1"], ["y1"]]);
  });
  test("is asked about anew when the text changed in between", async () => {
    const { call, calls } = coreOf("y1", "y2");
    const shown: string[] = [];
    expect(await askedFirst(call, async (s) => !!shown.push(s.yes))).toBe("done");
    expect([calls, shown]).toEqual([[undefined, "y1", "y2"], ["y1", "y2"]]);
  });
  test("is not made after a no", async () => {
    const { call, calls } = coreOf("y1");
    await expect(askedFirst(call, async () => false)).rejects.toBeInstanceOf(KeptHere);
    expect(calls).toEqual([undefined]);
  });
  test("asks nothing for another fault, and nothing where no text goes", async () => {
    const ask = vi.fn(async () => true);
    await expect(askedFirst(() => Promise.reject(new CoreError("gone", 404)), ask)).rejects.toThrow("gone");
    expect(await askedFirst(async () => 1, ask)).toBe(1);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("the core's refusal", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answers = (body: string, type: string) => vi.stubGlobal("fetch", async () => new Response(body, { status: 409, headers: { "Content-Type": type } }));
  const core = new Core({ base: "http://127.0.0.1:1", token: "t" }, async () => ({ base: "http://127.0.0.1:1", token: "t" }));
  test("has what would go", async () => {
    answers(JSON.stringify({ error: "no", share: share("y1") }), "application/json");
    const e = await core.editCard("1", { project: "quay" }).catch((e: unknown) => e);
    expect(e).toBeInstanceOf(ShareError);
    expect(e).toMatchObject({ message: "no", status: 409, share: { yes: "y1" } });
  });
  test("is answered by the same call with the yes", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      sent.push(JSON.parse(init.body as string));
      return sent.length % 2 ? new Response(JSON.stringify({ error: "no", share: share("y1") }), { status: 409, headers: { "Content-Type": "application/json" } }) : new Response("{}");
    });
    for (const call of [
      (yes?: string) => core.putCardBack("1", true, yes),
      (yes?: string) => core.mergeCards(["1", "2"], false, yes),
      (yes?: string) => core.topicToReady("t", "", yes),
      (yes?: string) => core.splitCard("1", yes),
    ])
      await askedFirst<unknown>(call, async () => true);
    const yes = { share: "y1" };
    expect(sent).toEqual([{ mark: true }, { mark: true, ...yes }, { cards: ["1", "2"], plan: false }, { cards: ["1", "2"], plan: false, ...yes }, { before: "" }, { before: "", ...yes }, {}, yes]);
  });
  test("of any other kind stays a plain fault", async () => {
    answers("the card is closed\n", "text/plain; charset=utf-8");
    const e = await core.editCard("1", { project: "quay" }).catch((e: unknown) => e);
    expect(e).not.toBeInstanceOf(ShareError);
    expect(e).toMatchObject({ message: "the card is closed", status: 409 });
  });
});

describe("the question", () => {
  const textOf = (s: Share) => renderToStaticMarkup(<ShareDialog share={s} onAnswer={() => {}} />).replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
  test("shows all the text and what stays", () => {
    const text = textOf(share("y", { leftOut: ["its topic “Mail”", "the link to its Task", "its topic “Mail”"] }));
    expect(text).toContain("Send this card to your other machines?");
    expect(text).toContain("The cards of quay go there");
    expect(text).toContain("|Title|Faster reads|Note of 1 Dec 2026 15:00|reads are slow\nin the morning|");
    expect(text).toContain("Stays on this machine: its topic “Mail”; the link to its Task.");
  });
  test("names each of several cards, and says nothing of what stays where nothing does", () => {
    const two = share("y");
    const text = textOf({ ...two, cards: [...two.cards, { name: "Second", says: [] }] });
    expect(text).toContain("Send these 2 cards to your other machines?");
    expect(text).toContain("|Second|");
    expect(text).not.toContain("Stays on this machine");
  });
});
