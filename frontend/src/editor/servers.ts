/**
 * When the code room's language servers run. A server runs per checkout and
 * language while the page needs it: the first open file of its language
 * starts it, and it ends idleStop after the last one closes. A server that
 * ended on its own, or was not installed, is tried again at the next file of
 * its language that opens.
 */

import type { LanguageStatus } from "../core";

/** How long a server runs after the last file of its language closes. */
export const idleStop = 10 * 60_000;

/** How a checkout's server for a file is: it runs, it is not installed, or it ended on its own. */
export type ServerState =
  | { name: string; kind: "running" }
  | { name: string; kind: "missing"; install: string }
  | { name: string; kind: "ended"; why: string };

/** A running server's client. */
export interface Connection {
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
    const key = keyOf(dir, status.name);
    let s = this.servers.get(key);
    if (!s) {
      s = { project, dir, status, files: new Set(), connection: null, idle: undefined, state: { name: status.name, kind: "running" } };
      this.servers.set(key, s);
      this.changed();
    }
    s.files.add(path);
    clearTimeout(s.idle);
    s.idle = undefined;
    if (!s.connection) this.start(s, status);
  }

  /** A file closed; the server ends idleStop after its checkout's last file of the language. */
  closed(dir: string, path: string): void {
    this.open.delete(keyOf(dir, path));
    for (const s of this.servers.values()) {
      if (s.dir !== dir || !s.files.delete(path) || s.files.size > 0) continue;
      clearTimeout(s.idle);
      s.idle = setTimeout(() => this.stop(s), idleStop);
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
      return this.setState(s, { name: status.name, kind: "missing", install: status.install });
    }
    const connection = this.connect(s.project, s.dir, status, (why) => {
      if (s.connection !== connection) return;
      s.connection = null;
      this.setState(s, { name: status.name, kind: "ended", why });
    });
    s.connection = connection;
    this.setState(s, { name: status.name, kind: "running" });
  }

  private stop(s: Server): void {
    clearTimeout(s.idle);
    s.idle = undefined;
    const c = s.connection;
    s.connection = null;
    c?.stop();
  }

  private setState(s: Server, state: ServerState): void {
    const before = JSON.stringify(s.state);
    s.state = state;
    if (JSON.stringify(state) !== before) this.changed();
  }
}
