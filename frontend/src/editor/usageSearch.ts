/**
 * The search of a symbol's usages: the language servers' references at the
 * cursor, without the declaration, as find in files' hits for the code room's
 * popup. Each search has its own id and tells the code room as it starts and
 * as it ends; a new search cancels the one before.
 */

import { CancellationTokenSource } from "@codingame/monaco-vscode-api/vscode/vs/base/common/cancellation";
import type { URI } from "@codingame/monaco-vscode-api/vscode/vs/base/common/uri";
import type { Position } from "@codingame/monaco-vscode-api/vscode/vs/editor/common/core/position";
import type { Location, ReferenceProvider } from "@codingame/monaco-vscode-api/vscode/vs/editor/common/languages";
import type { ITextModel } from "@codingame/monaco-vscode-api/vscode/vs/editor/common/model";
import type { TextEvents, Usages } from "../codeRoom";
import { usageHits, type UsagePlace } from "./usages";

/** Where the search finds the references and the lines they are on. */
export interface UsageSources {
  /** The reference providers of a model, the language server's among them. */
  providers(model: ITextModel): ReferenceProvider[];
  /** A file's lines, from its model or from disk; undefined when it cannot be read. */
  lines(uri: URI): Promise<readonly string[] | undefined>;
  /** The checkout of a model's file; null for a model of no checkout. */
  checkout(uri: URI): string | null;
}

export class UsageSearch {
  private last = 0;
  private running: CancellationTokenSource | null = null;

  constructor(
    private readonly sources: UsageSources,
    private readonly events: Pick<TextEvents, "usages">,
  ) {}

  /** Finds the usages of the symbol at a position of a model. */
  async find(model: ITextModel, position: Position): Promise<void> {
    const dir = this.sources.checkout(model.uri);
    if (dir === null) return;
    this.running?.cancel();
    const cts = new CancellationTokenSource();
    this.running = cts;
    const id = ++this.last;
    const name = model.getWordAtPosition(position)?.word ?? "the symbol";
    this.events.usages({ id, name, dir, hits: null, error: "" });
    const end = (u: Pick<Usages, "hits" | "error">) => {
      if (!cts.token.isCancellationRequested) this.events.usages({ id, name, dir, ...u });
    };
    const providers = this.sources.providers(model);
    if (providers.length === 0) return end({ hits: [], error: "No language server knows this file." });
    const results = await Promise.allSettled(
      providers.map(async (p) => (await p.provideReferences(model, position, { includeDeclaration: false }, cts.token)) ?? []),
    );
    const found = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    const failed = results.find((r) => r.status === "rejected");
    if (found.length === 0 && failed) return end({ hits: [], error: message(failed.reason) });
    const locations = distinct(found);
    const lines = await this.linesOf(locations);
    end({ hits: usageHits(locations.map(placeOf), dir, (path) => lines.get(path)), error: "" });
  }

  dispose(): void {
    this.running?.cancel();
  }

  /** The lines of each file of the locations, by its path. */
  private async linesOf(locations: readonly Location[]): Promise<Map<string, readonly string[]>> {
    const files = new Map(locations.map((l) => [l.uri.path, l.uri]));
    const lines = new Map<string, readonly string[]>();
    await Promise.all(
      [...files].map(async ([path, uri]) => {
        const l = await this.sources.lines(uri).catch(() => undefined);
        if (l) lines.set(path, l);
      }),
    );
    return lines;
  }
}

/** The locations without the ones that two providers both gave. */
function distinct(locations: readonly Location[]): Location[] {
  const seen = new Set<string>();
  return locations.filter((l) => {
    const r = l.range;
    const key = `${l.uri.toString()}#${r.startLineNumber}:${r.startColumn}-${r.endLineNumber}:${r.endColumn}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function placeOf({ uri, range }: Location): UsagePlace {
  return { path: uri.path, startLine: range.startLineNumber, startColumn: range.startColumn, endLine: range.endLineNumber, endColumn: range.endColumn };
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
