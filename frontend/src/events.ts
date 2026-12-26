import type { Changes, Core, Elsewhere, Feed, FileChanges, SettingsState, ThemesState } from "./core";

/**
 * How long after a lost connection the page tries again. Each time in a row
 * that the window cannot find or start the core doubles it, up to
 * maxRetryAfter, so a core that fails at start is not started every second.
 */
const retryAfter = 1000;
const maxRetryAfter = 30_000;

export interface EventHandlers {
  feed(feed: Feed): void;
  /** A notification was clicked, or a command asked for the session. */
  show(session: string): void;
  connected(yes: boolean): void;
  /** When the next try to reach the core starts, in ms since the epoch; null while one runs or none is needed. */
  retry(at: number | null): void;
  /** Why the window cannot find or start the core; "" once it can. */
  unreachable(why: string): void;
  /** What changed in the folders the window watches. */
  files(changes: FileChanges): void;
  /** The changes of the checkout the window shows: at once, and again at each change. */
  changes(changes: Changes): void;
  /** The Operator's settings: at once, and again at each change of the file. */
  settings(state: SettingsState): void;
  /** The themes: at once, and again at each change of the themes folder. */
  themes(state: ThemesState): void;
  /** The work of the other machines: at once, and again at each change. */
  elsewhere(state: Elsewhere): void;
}

/** A Project's checkout, by its folder. */
export interface Checkout {
  project: string;
  dir: string;
}

/** The checkout whose folders the window watches, and those folders. */
export interface Watched {
  project: string;
  dir: string;
  folders: string[];
}

/**
 * The events of the core over one WebSocket: what is open, at each change,
 * and which session to show. The page says which session the Operator looks
 * at, so that the core does not notify about it. After a lost connection it
 * asks the window where the core is now before it connects again: a core
 * that started since listens elsewhere.
 */
export class Events {
  private socket: WebSocket | null = null;
  /** The next try to reach the core, while one waits. */
  private timer: ReturnType<typeof setTimeout> | undefined;
  private focused = "";
  /** The core knows what is focused; one that connects again has it as a look from before, not a new one. */
  private focusTold = false;
  private watched: Watched = { project: "", dir: "", folders: [] };
  private changesOf: Checkout = { project: "", dir: "" };
  private closed = false;
  private failures = 0;

  constructor(
    private readonly core: Core,
    private readonly handlers: EventHandlers,
  ) {
    this.connect();
  }

  /** Says that the window got the desktop's focus: the Operator came to it. */
  active(): void {
    this.send({ type: "active" });
  }

  /** Says which session the Operator looks at, "" for none. */
  focus(session: string): void {
    if (session === this.focused) return;
    this.focused = session;
    this.focusTold = this.send({ type: "focus", session });
  }

  /** Says which folders of a checkout the code room shows, so that the core reports their changes; no dir for none. */
  watch(w: Watched): void {
    if (w.project === this.watched.project && w.dir === this.watched.dir && w.folders.join("\n") === this.watched.folders.join("\n")) return;
    this.watched = w;
    this.send({ type: "watch", ...w });
  }

  /**
   * Says which checkout's changes the window shows, null for none: the core
   * sends them now and again at each change. Said again, it reads them again.
   */
  changes(c: Checkout | null): void {
    this.changesOf = c ?? { project: "", dir: "" };
    this.send({ type: "changes", ...this.changesOf });
  }

  /** Asks for the Projects to be read again. */
  refresh(): void {
    this.send({ type: "refresh" });
  }

  /** Tries to reach the core at once instead of at the next try's time. */
  retryNow(): void {
    if (this.timer === undefined || this.closed) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    void this.reconnect();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.socket?.close();
  }

  private connect(): void {
    const ws = new WebSocket(this.core.eventsURL());
    this.socket = ws;
    ws.onopen = () => {
      this.failures = 0;
      this.handlers.unreachable("");
      this.handlers.retry(null);
      this.handlers.connected(true);
      if (this.focused) {
        this.send({ type: "focus", session: this.focused, ...(this.focusTold && { again: true }) });
        this.focusTold = true;
      }
      // A new core watches nothing, and the window may have missed changes meanwhile.
      if (this.watched.dir) {
        this.send({ type: "watch", ...this.watched });
        this.handlers.files({ dir: this.watched.dir, all: true });
      }
      if (this.changesOf.dir) this.send({ type: "changes", ...this.changesOf });
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data as string);
      if (msg.type === "feed") {
        // The whole view, so that no part the core sends is lost on the way.
        const { type: _, ...feed } = msg as Feed & { type: string };
        this.handlers.feed(feed);
      } else if (msg.type === "show") {
        this.handlers.show(msg.session);
      } else if (msg.type === "files") {
        const { type: _, ...changes } = msg as FileChanges & { type: string };
        this.handlers.files(changes);
      } else if (msg.type === "changes") {
        const { type: _, ...changes } = msg as Changes & { type: string };
        this.handlers.changes(changes);
      } else if (msg.type === "settings") {
        const { type: _, ...state } = msg as SettingsState & { type: string };
        this.handlers.settings(state);
      } else if (msg.type === "themes") {
        const { type: _, ...state } = msg as ThemesState & { type: string };
        this.handlers.themes(state);
      } else if (msg.type === "elsewhere") {
        const { type: _, ...state } = msg as Elsewhere & { type: string };
        this.handlers.elsewhere(state);
      }
    };
    ws.onclose = () => {
      if (this.closed) return;
      this.handlers.connected(false);
      const wait = Math.min(retryAfter * 2 ** this.failures, maxRetryAfter);
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.reconnect();
      }, wait);
      this.handlers.retry(Date.now() + wait);
    };
  }

  private async reconnect(): Promise<void> {
    this.handlers.retry(null);
    try {
      await this.core.locate();
      this.failures = 0;
      this.handlers.unreachable("");
    } catch (e) {
      this.failures++;
      this.handlers.unreachable(e instanceof Error ? e.message : String(e));
    }
    if (!this.closed) this.connect();
  }

  /** Says whether the message went: not while there is no connection. */
  private send(message: object): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }
}
