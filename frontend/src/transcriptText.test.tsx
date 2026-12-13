import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { TranscriptTurn } from "./core";
import type { Row } from "./everywhere";
import { session } from "./fixtures";
import { RowText } from "./SearchEverywhere";
import { Transcript, Turns } from "./Transcript";
import { queryMarks, turnText } from "./transcriptText";

const writer = { ...session("a@p:idle"), title: "Three themes" };
const turns: TranscriptTurn[] = [
  { who: "you", text: "Where is the\nSettings  file?" },
  { who: "agent", text: "In <b>one</b> settings file.", tools: [{ name: "Write", detail: "internal/theme/theme.go" }, { name: "TodoWrite" }] },
  { who: "agent", text: "", tools: [{ name: "Bash", detail: "go test ./..." }] },
];
const at = { session: "a", turn: 1, query: "settings file" };

describe("queryMarks", () => {
  const marked = (text: string, query: string) => queryMarks(text, query).map((m) => text.slice(m.start, m.end));
  test("neither the case nor the white space counts, as in the core's search", () => {
    expect(marked("The Settings\n  FILE and a settings file", " settings file ")).toEqual(["Settings\n  FILE", "settings file"]);
    expect(marked("Датотека", "датотека")).toEqual(["Датотека"]);
  });
  test("the query is text, not a pattern", () => {
    expect(marked("a.b (c) [d] a/b a-b axb", "a.b (c) [d] a/b a-b")).toEqual(["a.b (c) [d] a/b a-b"]);
    expect(marked("axb", "a.b")).toEqual([]);
    expect(marked("a{1}|\\^$*+?", "a{1}|\\^$*+?")).toEqual(["a{1}|\\^$*+?"]);
    expect(queryMarks("text", "  ")).toEqual([]);
  });
});

test("a transcript says who said what, with the tools, and marks the hit's turn and every match", () => {
  const html = renderToStaticMarkup(<Turns turns={turns} session={writer} at={at} />);
  expect(html.match(/class="who">[^<]*/g)).toEqual(['class="who">You', 'class="who">Claude Code', 'class="who">Claude Code']);
  expect(html.match(/<article class="turn at">/g)).toHaveLength(1);
  expect(html.indexOf('class="turn at"')).toBeGreaterThan(html.indexOf("Where is the"));
  expect(html.match(/<mark>[^<]*<\/mark>/g)).toEqual(["<mark>Settings  file</mark>", "<mark>settings file</mark>"]);
  expect(html).toContain("● Write internal/theme/theme.go");
  expect(html).toContain("● TodoWrite<");
});

test("what was said is text, never markup of the page", () => {
  const html = renderToStaticMarkup(<Turns turns={[{ who: "agent", text: '<img src=x onerror="alert(1)">', tools: [{ name: "<i>x</i>" }] }]} session={writer} at={{ ...at, query: "img" }} />);
  expect(html).toContain("&lt;<");
  expect(html).not.toMatch(/<img|<i>/);
});

test("its bar names the session and the query, with the way back to the terminal", () => {
  const html = renderToStaticMarkup(<Transcript core={{ transcript: () => Promise.resolve(turns) }} session={writer} at={at} list={{ current: null }} onBack={() => {}} />);
  expect(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).toBe("Three themes its transcript, read-only, at “settings file” Back to the terminal (Esc) Reading the transcript…");
  expect(html).toContain('class="turns" tabindex="0"'); // the keys scroll it
});

test("a hit shows whose it is, which turn, and the words with the match marked", () => {
  const hit = { session: "a", turn: 1, who: "agent" as const, text: "…<b>one</b> settings file.", ranges: [[12, 25]] as [number, number][] };
  const row: Row = { kind: "output", id: "o", label: "Three themes", where: turnText(hit, "claude"), labelMarks: [], whereMarks: [], hit, query: "settings file", state: "idle" };
  const html = renderToStaticMarkup(<RowText row={row} />);
  expect(html).toContain("turn 2, Claude Code");
  expect(html).toContain("&lt;b&gt;one&lt;/b&gt; ");
  expect(html).toContain("<mark>settings file</mark>");
  expect(turnText({ turn: 0, who: "you" }, "pi")).toBe("turn 1, you");
});
