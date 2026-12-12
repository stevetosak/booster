import { FileAccess } from "@codingame/monaco-vscode-api/vscode/vs/base/common/network";
import { URI } from "@codingame/monaco-vscode-api/vscode/vs/base/common/uri";
import { afterEach, expect, test, vi } from "vitest";
import { serveExtensionWorkers } from "./extensionWorker";

afterEach(() => vi.unstubAllGlobals());

test("an extension's worker starts from the address the page serves its script at, any other from its own", () => {
  const started: [string, WorkerOptions | undefined][] = [];
  const page = {
    Worker: class {
      constructor(url: string | URL, options?: WorkerOptions) {
        started.push([String(url), options]);
      }
    },
  };
  vi.stubGlobal("window", page);
  serveExtensionWorkers();
  const script = "extension-file://vscode.json-language-features/extension/server/dist/browser/jsonServerMain.js";
  FileAccess.registerStaticBrowserUri(URI.parse(script), URI.parse("wails://localhost/assets/jsonServerMain-x1.js"));
  new page.Worker(script);
  new page.Worker("/assets/editor.worker.js", { name: "editor" });
  expect(started).toEqual([
    ["wails://localhost/assets/jsonServerMain-x1.js", undefined],
    ["/assets/editor.worker.js", { name: "editor" }],
  ]);
});
