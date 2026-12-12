/**
 * When the code room's language servers run. A server runs per checkout and
 * language while the page needs it: the first open file of its language, or
 * a search of the checkout's symbols, starts it, and it ends its idle time after
 * the last file closes, or after the search with none open. A server that
 * ended on its own, or was not installed, is tried again at the next file of
 * its language that opens, or at the next search.
 */

import type { FoundSymbol } from "../codeRoom";
import type { LanguageStatus } from "../core";

/** How long a server runs after the last file of its language closes, until the settings name another time. */
export const idleStop = 10 * 60_000;

/** How a checkout's server for a file is, by its program's name: it runs, it is not installed, or it ended on its own. */
export type ServerState =
  | { name: string; kind: "running" }
  | { name: string; kind: "missing"; install: string }
  | { name: string; kind: "ended"; why: string };

/** A symbol a server found: its file by absolute path, a line from 1 and a column from 0. */
export interface ServerSymbol {
  name: string;
  /** The protocol's SymbolKind. */
  kind: number;
  container: string;
  file: string;
  line: number;
  column: number;
}

/** A running server's client. */
export interface Connection {
  /** The workspace's symbols that match a query, once the client runs. */
  symbols(query: string, signal: AbortSignal): Promise<ServerSymbol[]>;
  stop(): void;
}

/**
 * Starts a server's client. The connection calls ended, once and never from
 * connect itself, when the server ends on its own, with why for the Operator.
 */
export type Connect = (project: string, dir: string, status: LanguageStatus, ended: (why: string) => void) => Connection;

interface Server {
  project: string;
  dir: string;
  status: LanguageStatus;
  /** The open files of its language in the checkout. */
  files: Set<string>;
  connection: Connection | null;
  idle: ReturnType<typeof setTimeout> | undefined;
  state: ServerState;
}

const keyOf = (dir: string, name: string) => `${dir}\n${name}`;

export class LanguageServers {
  private readonly servers = new Map<string, Server>();
  /** The languages of each checkout, as the core detects them. */
  private readonly languages = new Map<string, Promise<LanguageStatus[]>>();
  /** The open files, by checkout and path, with their language. */
  private readonly open = new Map<string, string>();
  /** How long a server runs after the last file of its language closes; a timer that runs keeps its own. */
  private idle = idleStop;

  constructor(
    private readonly detect: (project: string, dir: string) => Promise<LanguageStatus[]>,
    private readonly connect: Connect,
    /** A server's state changed. */
    private readonly changed: () => void = () => {},
  ) {}

  /** A file of the editor's language languageId opened in a checkout. */
  async opened(project: string, dir: string, path: string, languageId: string): Promise<void> {
    const file = keyOf(dir, path);
    this.open.set(file, languageId);
    const status = (await this.languagesOf(project, dir)).find((l) => l.languageIds.includes(languageId));
    // It closed, or opened again as another language, while the languages were read.
    if (!status || this.open.get(file) !== languageId) return;
    const s = this.serverOf(project, dir, status);
    s.files.add(path);
    clearTimeout(s.idle);
    s.idle = undefined;
    if (!s.connection) this.start(s, status);
  }

  /**
   * The checkout's symbols that match a query, from the servers of each of its
   * languages, in the checkout's files only, with their paths in the checkout.
   */
  async symbols(project: string, dir: string, query: string, signal: AbortSignal): Promise<FoundSymbol[]> {
    const langs = await this.languagesOf(project, dir);
    if (langs.length === 0) throw new Error("No language that booster has a server for is in this checkout.");
    const missing = langs.filter((l) => !l.installed);
    if (missing.length === langs.length) throw new Error(`${missing.map((l) => `${l.server} is not installed: ${l.install}`).join("; ")}.`);
    const found = await Promise.allSettled(
      langs.map((status) => {
        const s = this.serverOf(project, dir, status);
        if (!s.connection) this.start(s, status);
        // A server that no file needs ends a while after its last search.
        if (s.files.size === 0) {
          clearTimeout(s.idle);
          s.idle = setTimeout(() => this.retire(s), this.idle);
        }
        return s.connection ? s.connection.symbols(query, signal) : Promise.resolve([]);
      }),
    );
    const symbols = found.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    const failed = found.find((r) => r.status === "rejected");
    if (symbols.length === 0 && failed) throw failed.reason;
    return symbols
      .filter((sym) => sym.file.startsWith(`${dir}/`))
      .map((sym) => ({ name: sym.name, kind: sym.kind, container: sym.container, path: sym.file.slice(dir.length + 1), at: { line: sym.line, column: sym.column } }));
  }

  /** How long a server runs after the last file of its language closes, from the next close on. */
  setIdle(ms: number): void {
    this.idle = ms;
  }

  /** A file closed; the server ends its idle time after its checkout's last file of the language. */
  closed(dir: string, path: string): void {
    this.open.delete(keyOf(dir, path));
    for (const s of this.servers.values()) {
      if (s.dir !== dir || !s.files.delete(path) || s.files.size > 0) continue;
      clearTimeout(s.idle);
      s.idle = setTimeout(() => this.retire(s), this.idle);
    }
  }

  /** The state of the server for a checkout's files of a language; null for none. */
  state(dir: string, languageId: string): ServerState | null {
    for (const s of this.servers.values()) {
      if (s.dir === dir && s.status.languageIds.includes(languageId)) return s.state;
    }
    return null;
  }

  dispose(): void {
    for (const s of this.servers.values()) this.stop(s);
    this.servers.clear();
  }

  /** The server of a checkout's language, made when there is none. */
  private serverOf(project: string, dir: string, status: LanguageStatus): Server {
    const key = keyOf(dir, status.name);
    let s = this.servers.get(key);
    if (!s) {
      s = { project, dir, status, files: new Set(), connection: null, idle: undefined, state: { name: status.server, kind: "running" } };
      this.servers.set(key, s);
      this.changed();
    }
    return s;
  }

  private languagesOf(project: string, dir: string): Promise<LanguageStatus[]> {
    let langs = this.languages.get(dir);
    if (!langs) {
      langs = this.detect(project, dir).catch((e: unknown) => {
        this.languages.delete(dir); // the next file asks again
        console.warn(`languages of ${dir}:`, e);
        return [];
      });
      this.languages.set(dir, langs);
    }
    return langs;
  }

  private start(s: Server, status: LanguageStatus): void {
    s.status = status;
    if (!status.installed) {
      // The Operator may install it: the next file asks the core again.
      this.languages.delete(s.dir);
      return this.setState(s, { name: status.server, kind: "missing", install: status.install });
    }
    const connection = this.connect(s.project, s.dir, status, (why) => {
      if (s.connection !== connection) return;
      s.connection = null;
      this.setState(s, { name: status.server, kind: "ended", why });
    });
    s.connection = connection;
    this.setState(s, { name: status.server, kind: "running" });
  }

  private stop(s: Server): void {
    clearTimeout(s.idle);
    s.idle = undefined;
    const c = s.connection;
    s.connection = null;
    c?.stop();
  }

  /** Ends a server that no file needs: the checkout has none for its language until the next file or search. */
  private retire(s: Server): void {
    this.stop(s);
    this.servers.delete(keyOf(s.dir, s.status.name));
    this.changed();
  }

  private setState(s: Server, state: ServerState): void {
    const before = JSON.stringify(s.state);
    s.state = state;
    if (JSON.stringify(state) !== before) this.changed();
  }
}
