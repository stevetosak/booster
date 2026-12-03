/**
 * The code room's language clients. A client connects a WebSocket to the
 * core, which starts its server in the checkout and ends it when the socket
 * closes; servers.ts says when.
 *
 * The editor's models have a scheme of their own, so that VS Code's text file
 * service, which reads a file from disk into a model of the same name, never
 * reads over a tab's edits. The clients give the servers file URIs.
 */

import { MonacoLanguageClient } from "monaco-languageclient";
import * as vscode from "vscode";
import {
  CloseAction,
  ErrorAction,
  WorkspaceSymbolRequest,
  type ClientCapabilities,
  type LanguageClientOptions,
  type StaticFeature,
  type SymbolInformation,
  type WorkspaceSymbol,
} from "vscode-languageclient/browser";
import { WebSocketMessageReader, WebSocketMessageWriter } from "vscode-ws-jsonrpc";
import type { LanguageStatus } from "../core";
import { kept, type Feature } from "./reading";
import { fileScheme, type Schemes } from "./schemes";
import type { Connect, ServerSymbol } from "./servers";

/** What the clients need of the core. */
export interface ServerAccess {
  languages(project: string, dir: string): Promise<LanguageStatus[]>;
  lspURL(project: string, dir: string, language: string): string;
}

/** The core's close codes for a server that cannot start, and for one that ended. */
const closedByServer = new Set([4000, 4001]);

/** Connects a server's client through the core. */
export function connectThrough(access: ServerAccess, schemes: Schemes): Connect {
  return (project, dir, status, ended) => {
    let client: ReadingClient | null = null;
    let stopped = false;
    // The client once it runs, for a request; it fails when the connection ends first.
    let started!: { resolve(c: ReadingClient): void; reject(e: Error): void };
    const running = new Promise<ReadingClient>((resolve, reject) => (started = { resolve, reject }));
    running.catch(() => {});
    const socket = new WebSocket(access.lspURL(project, dir, status.name));
    // Listeners, not onopen and onclose: the message reader sets the socket's onclose for its own.
    socket.addEventListener("open", () => {
      if (stopped) return;
      const c = new ReadingClient({
        id: `booster-${status.name}`,
        name: `${status.name} (${dir})`,
        clientOptions: clientOptions(dir, schemes.outsideOf(dir), status),
        messageTransports: { reader: new WebSocketMessageReader(socket), writer: new WebSocketMessageWriter(socket) },
      });
      client = c;
      c.start().then(
        () => started.resolve(c),
        (e: unknown) => {
          console.warn(`${status.name} in ${dir}:`, e);
          started.reject(e instanceof Error ? e : new Error(String(e)));
        },
      );
    });
    socket.addEventListener("close", (e) => {
      void client?.dispose().catch(() => {});
      client = null;
      const why = closedByServer.has(e.code) ? e.reason : `${status.server}'s connection closed (${e.code}).`;
      started.reject(new Error(why));
      if (stopped) return;
      stopped = true;
      ended(why);
    });
    return {
      async symbols(query, signal) {
        const c = await untilAborted(running, signal);
        const cancel = new vscode.CancellationTokenSource();
        signal.addEventListener("abort", () => cancel.cancel(), { once: true });
        try {
          const found = await c.sendRequest(WorkspaceSymbolRequest.type, { query }, cancel.token);
          return (found ?? []).map(serverSymbol);
        } finally {
          cancel.dispose();
        }
      },
      stop() {
        if (stopped) return;
        stopped = true;
        started.reject(new Error(`${status.server} stopped.`));
        // The client says goodbye to the server; the closed socket ends it in any case.
        const bye = client ? client.stop(2000).catch(() => {}) : Promise.resolve();
        client = null;
        void bye.finally(() => socket.close());
      },
    };
  };
}

/** A promise that fails as the signal aborts. */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException("aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    p.then(resolve, reject);
  });
}

/** A symbol of the protocol, in booster's terms; a workspace symbol with no range is at its file's start. */
function serverSymbol(s: SymbolInformation | WorkspaceSymbol): ServerSymbol {
  const start = "range" in s.location ? s.location.range.start : undefined;
  return { name: s.name, kind: s.kind, container: s.containerName ?? "", file: vscode.Uri.parse(s.location.uri).path, line: (start?.line ?? 0) + 1, column: start?.character ?? 0 };
}

/** A client with the reading features only, which applies no edit a server asks for. */
class ReadingClient extends MonacoLanguageClient {
  constructor(options: ConstructorParameters<typeof MonacoLanguageClient>[0]) {
    super(options);
    this.registerFeature(noWorkspaceEdits);
  }

  // The base class registers its features from its constructor.
  override registerFeature(feature: Feature): void {
    if (kept(feature)) super.registerFeature(feature);
  }
}

/** Says that the client applies no edit a server asks for; it fills the capabilities after the base class. */
const noWorkspaceEdits: StaticFeature = {
  fillClientCapabilities(capabilities: ClientCapabilities) {
    capabilities.workspace = { ...capabilities.workspace, applyEdit: false };
  },
  initialize() {},
  getState: () => ({ kind: "static" }),
  clear() {},
};

/**
 * The client of a checkout's server: the checkout's files and the files outside
 * it that it opened, with the checkout as the workspace. The server's file URIs
 * are the editor's models of the one or the other.
 */
function clientOptions(dir: string, outside: string, status: LanguageStatus): LanguageClientOptions {
  const base = vscode.Uri.file(dir);
  return {
    initializationOptions: status.initializationOptions,
    documentSelector: status.languageIds.flatMap((language) => [
      { scheme: fileScheme, language, pattern: { baseUri: base.toString(), pattern: "**/*" } },
      { scheme: outside, language },
    ]),
    workspaceFolder: { uri: base, name: dir.slice(dir.lastIndexOf("/") + 1), index: 0 },
    uriConverters: {
      code2Protocol: (uri) => (uri.scheme === fileScheme || uri.scheme === outside ? uri.with({ scheme: "file" }) : uri).toString(),
      protocol2Code: (value) => {
        const uri = vscode.Uri.parse(value);
        if (uri.scheme !== "file") return uri;
        return uri.with({ scheme: uri.path.startsWith(`${dir}/`) ? fileScheme : outside });
      },
    },
    // The core ends the server with the socket; booster starts it again at the next open file.
    errorHandler: {
      error: () => ({ action: ErrorAction.Continue }),
      closed: () => ({ action: CloseAction.DoNotRestart }),
    },
  };
}
