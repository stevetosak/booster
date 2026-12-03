import { describe, expect, it } from "vitest";
import { kept, leftOut } from "./reading";

const dynamic = (method: string) => ({ registrationType: { method } }) as unknown as Parameters<typeof kept>[0];

describe("the reading client's features", () => {
  it("leaves out the features where a server edits files or runs commands, and the file watch", () => {
    for (const method of ["textDocument/rename", "textDocument/formatting", "textDocument/codeAction", "workspace/executeCommand", "workspace/didChangeWatchedFiles"]) {
      expect(leftOut.has(method), method).toBe(true);
      expect(kept(dynamic(method)), method).toBe(false);
    }
  });

  it("keeps the reading features and the static ones", () => {
    for (const method of ["textDocument/definition", "textDocument/references", "textDocument/hover", "textDocument/completion", "workspace/symbol"]) {
      expect(kept(dynamic(method)), method).toBe(true);
    }
    expect(kept({ fillClientCapabilities() {}, initialize() {}, getState: () => ({ kind: "static" }), clear() {} })).toBe(true);
  });
});
