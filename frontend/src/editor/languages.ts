/**
 * The code room's language servers. A server runs per checkout and language
 * while the page needs it: its client connects a WebSocket to the core, which
 * starts the server in the checkout and ends it when the socket closes. The
 * first open file of a language starts it; it ends ten minutes after the last
 * one closes.
 *
 * The editor's models have a scheme of their own, so that VS Code's text file
 * service, which reads a file from disk into a model of the same name, never
 * reads over a tab's edits. The clients give the servers file URIs.
 */

import { MonacoLanguageClient } from "monaco-languageclient";
import * as vscode from "vscode";
import { CloseAction, ErrorAction, type LanguageClientOptions } from "vscode-languageclient/browser";
import { WebSocketMessageReader, WebSocketMessageWriter } from "vscode-ws-jsonrpc";
import type { LanguageStatus } from "../core";

/** The scheme of the editor's models of files. */
export const fileScheme = "booster-file";

/** The model URI of a file by its absolute path. */
export function fileUri(path: string): vscode.Uri {
  return vscode.Uri.file(path).with({ scheme: fileScheme });
}

/** What the clients need of the core. */
export interface ServerAccess {
  languages(project: string, dir: string): Promise<LanguageStatus[]>;
  lspURL(project: string, dir: string, language: string): string;
}

/** How long a server runs after the last file of its language closes. */
export const idleStop = 10 * 60_000;

/** Why a server does not run, for the Operator. */
export type ServerNotice = { dir: string; language: string; text: string };

interface Server {
  project: string;
  dir: string;
  status: LanguageStatus;
  /** The open files of its language in the checkout. */
  files: Set<string>;
  client: MonacoLanguageClient | null;
  socket: WebSocket | null;
  idle: ReturnType<typeof setTimeout> | undefined;
  /** It ended, or never started: the next open file starts it again. */
  ended: boolean;
}

const keyOf = (dir: string, language: string) => `${dir}\n${language}`;

export class LanguageClients {
  private readonly servers = new Map<string, Server>();
  private readonly languages = new Map<string, Promise<LanguageStatus[]>>();

  constructor(
    private readonly access: ServerAccess,
    private readonly notice: (n: ServerNotice) => void = () => {},
  ) {}

  /** A file of the editor's language languageId opened in a checkout. */
  async opened(project: string, dir: string, path: string, languageId: string): Promise<void> {
    const status = (await this.languagesOf(project, dir)).find((l) => l.languageIds.includes(languageId));
    if (!status) return;
    const key = keyOf(dir, status.name);
    let s = this.servers.get(key);
    if (!s) {
      s = { project, dir, status, files: new Set(), client: null, socket: null, idle: undefined, ended: true };
      this.servers.set(key, s);
    }
    s.files.add(path);
    clearTimeout(s.idle);
    s.idle = undefined;
    if (s.ended) this.start(s);
  }

  /** A file closed; the server ends idleStop after its checkout's last file of the language. */
  closed(dir: string, path: string): void {
    for (const s of this.servers.values()) {
      if (s.dir !== dir || !s.files.delete(path) || s.files.size > 0) continue;
      clearTimeout(s.idle);
      s.idle = setTimeout(() => this.stop(s), idleStop);
    }
  }

  dispose(): void {
    for (const s of this.servers.values()) this.stop(s);
    this.servers.clear();
  }

  private languagesOf(project: string, dir: string): Promise<LanguageStatus[]> {
    let langs = this.languages.get(dir);
    if (!langs) {
      langs = this.access.languages(project, dir).catch((e: unknown) => {
        this.languages.delete(dir); // the next file asks again
        console.warn(`languages of ${dir}:`, e);
        return [];
      });
      this.languages.set(dir, langs);
    }
    return langs;
  }

  private start(s: Server): void {
    s.ended = false;
    if (!s.status.installed) {
      s.ended = true;
      this.notice({ dir: s.dir, language: s.status.name, text: `The ${s.status.name} language server is not installed: ${s.status.install}` });
      return;
    }
    const socket = new WebSocket(this.access.lspURL(s.project, s.dir, s.status.name));
    s.socket = socket;
    socket.onclose = (e) => {
      if (s.socket !== socket) return;
      s.socket = null;
      s.ended = true;
      void s.client?.dispose().catch(() => {});
      s.client = null;
      if (e.code === 4000 || e.code === 4001) this.notice({ dir: s.dir, language: s.status.name, text: e.reason });
    };
    socket.onopen = () => {
      if (s.socket !== socket) return;
      const client = new MonacoLanguageClient({
        id: `booster-${s.status.name}`,
        name: `${s.status.name} (${s.dir})`,
        clientOptions: clientOptions(s.dir, s.status),
        messageTransports: { reader: new WebSocketMessageReader(socket), writer: new WebSocketMessageWriter(socket) },
      });
      s.client = client;
      client.start().catch((e: unknown) => console.warn(`${s.status.name} in ${s.dir}:`, e));
    };
  }

  private stop(s: Server): void {
    clearTimeout(s.idle);
    s.idle = undefined;
    const { client, socket } = s;
    s.client = null;
    s.socket = null;
    s.ended = true;
    // The client says goodbye to the server; the closed socket ends it in any case.
    void (client ? client.stop(2000).catch(() => {}) : Promise.resolve()).finally(() => socket?.close());
  }
}

/** The client of a checkout's server: its files only, in the checkout as the workspace. */
function clientOptions(dir: string, status: LanguageStatus): LanguageClientOptions {
  const base = vscode.Uri.file(dir);
  return {
    documentSelector: status.languageIds.map((language) => ({
      scheme: fileScheme,
      language,
      pattern: { baseUri: base.toString(), pattern: "**/*" },
    })),
    workspaceFolder: { uri: base, name: dir.slice(dir.lastIndexOf("/") + 1), index: 0 },
    uriConverters: {
      code2Protocol: (uri) => (uri.scheme === fileScheme ? uri.with({ scheme: "file" }) : uri).toString(),
      protocol2Code: (value) => {
        const uri = vscode.Uri.parse(value);
        return uri.scheme === "file" ? uri.with({ scheme: fileScheme }) : uri;
      },
    },
    // The core ends the server with the socket; booster starts it again at the next open file.
    errorHandler: {
      error: () => ({ action: ErrorAction.Continue }),
      closed: () => ({ action: CloseAction.DoNotRestart }),
    },
  };
}
