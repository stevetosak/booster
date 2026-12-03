import { URI } from "@codingame/monaco-vscode-api/vscode/vs/base/common/uri";
import type { Position } from "@codingame/monaco-vscode-api/vscode/vs/editor/common/core/position";
import type { Location, ReferenceProvider } from "@codingame/monaco-vscode-api/vscode/vs/editor/common/languages";
import type { ITextModel } from "@codingame/monaco-vscode-api/vscode/vs/editor/common/model";
import { expect, test, vi } from "vitest";
import type { Usages } from "../codeRoom";
import { UsageSearch, type UsageSources } from "./usageSearch";

const dir = "/w/app";
const at = { lineNumber: 3, column: 7 } as Position;
const fileOf = (path: string) => URI.from({ scheme: "booster-file", path });
const model = (path = `${dir}/main.go`) => ({ uri: fileOf(path), getWordAtPosition: () => ({ word: "Double" }) }) as unknown as ITextModel;
const loc = (path: string, line: number, from: number, to: number): Location => ({
  uri: fileOf(path),
  range: { startLineNumber: line, startColumn: from, endLineNumber: line, endColumn: to },
});
const provider = (find: ReferenceProvider["provideReferences"]): ReferenceProvider => ({ provideReferences: find });

const files: Record<string, string[]> = {
  [`${dir}/main.go`]: ["package main", "", "func main() { Double(2) }"],
  [`${dir}/util.go`]: ["package main", "func Twice() int { return Double(1) + Double(2) }"],
  "/go/src/lib/lib.go": ["var _ = app.Double"],
};

function search(providers: ReferenceProvider[], checkout: (uri: URI) => string | null = () => dir) {
  const told: Usages[] = [];
  const sources: UsageSources = {
    providers: () => providers,
    lines: (uri) => Promise.resolve(files[uri.path]),
    checkout,
  };
  return { told, search: new UsageSearch(sources, { usages: (u) => told.push(u) }) };
}

test("a search tells that it starts, then the usages as hits, without the declaration", async () => {
  const find = vi.fn<ReferenceProvider["provideReferences"]>(() => [
    loc("/go/src/lib/lib.go", 1, 13, 19),
    loc(`${dir}/util.go`, 2, 46, 52),
    loc(`${dir}/util.go`, 2, 27, 33),
    loc(`${dir}/main.go`, 3, 15, 21),
  ]);
  const { told, search: s } = search([provider(find)]);
  await s.find(model(), at);
  expect(find.mock.calls[0][2]).toEqual({ includeDeclaration: false });
  expect(told).toHaveLength(2);
  expect(told[0]).toEqual({ id: 1, name: "Double", dir, hits: null, error: "" });
  expect(told[1].id).toBe(1);
  expect(told[1].error).toBe("");
  expect(told[1].hits?.map((h) => [h.path, h.line, h.columns])).toEqual([
    ["main.go", 3, [[14, 20]]],
    ["util.go", 2, [[26, 32], [45, 51]]],
    ["/go/src/lib/lib.go", 1, [[12, 18]]],
  ]);
  expect(told[1].hits?.[0].text).toBe("func main() { Double(2) }");
});

test("a file that no language server knows has no usages, and says why", async () => {
  const { told, search: s } = search([]);
  await s.find(model(`${dir}/README.md`), at);
  expect(told.map((u) => [u.hits, u.error])).toEqual([
    [null, ""],
    [[], "No language server knows this file."],
  ]);
});

test("a server that fails gives its error; another one's usages still count", async () => {
  const fails = provider(() => Promise.reject(new Error("gopls: no package for file")));
  const one = search([fails]);
  await one.search.find(model(), at);
  expect(one.told[1]).toMatchObject({ hits: [], error: "gopls: no package for file" });

  const two = search([fails, provider(() => [loc(`${dir}/main.go`, 3, 15, 21)])]);
  await two.search.find(model(), at);
  expect(two.told[1].error).toBe("");
  expect(two.told[1].hits).toHaveLength(1);
});

test("a usage that two servers both give counts once", async () => {
  const same = () => [loc(`${dir}/main.go`, 3, 15, 21)];
  const { told, search: s } = search([provider(same), provider(same)]);
  await s.find(model(), at);
  expect(told[1].hits?.[0].columns).toEqual([[14, 20]]);
});

test("a new search cancels the one before, whose end is never told", async () => {
  let release: (l: Location[]) => void = () => {};
  const slow = provider((_m, _p, _c, token) => {
    const found = new Promise<Location[]>((r) => (release = r));
    expect(token.isCancellationRequested).toBe(false);
    return found;
  });
  const { told, search: s } = search([slow]);
  const first = s.find(model(), at);
  const firstRelease = release;
  const second = s.find(model(), at);
  firstRelease([loc(`${dir}/main.go`, 3, 15, 21)]);
  release([]);
  await Promise.all([first, second]);
  expect(told.map((u) => [u.id, u.hits?.length ?? null])).toEqual([
    [1, null],
    [2, null],
    [2, 0],
  ]);
});

test("a model of no checkout, as the preview's, starts no search", async () => {
  const { told, search: s } = search([provider(() => [])], () => null);
  await s.find(model("/elsewhere/x.go"), at);
  expect(told).toEqual([]);
});
