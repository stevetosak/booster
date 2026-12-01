import type { Core, Feed } from "./core";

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
  /** Why the window cannot find or start the core; "" once it can. */
  unreachable(why: string): void;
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
  private timer: ReturnType<typeof setTimeout> | undefined;
  private focused = "";
  private closed = false;
  private failures = 0;

  constructor(
    private readonly core: Core,
    private readonly handlers: EventHandlers,
  ) {
    this.connect();
  }

  /** Says which session the Operator looks at, "" for none. */
  focus(session: string): void {
    if (session === this.focused) return;
    this.focused = session;
    this.send({ type: "focus", session });
  }

  /** Asks for the Projects to be read again. */
  refresh(): void {
    this.send({ type: "refresh" });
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
      this.handlers.connected(true);
      if (this.focused) this.send({ type: "focus", session: this.focused });
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data as string);
      if (msg.type === "feed") {
        // The whole view, so that no part the core sends is lost on the way.
        const { type: _, ...feed } = msg as Feed & { type: string };
        this.handlers.feed(feed);
      } else if (msg.type === "show") {
        this.handlers.show(msg.session);
      }
    };
    ws.onclose = () => {
      if (this.closed) return;
      this.handlers.connected(false);
      this.timer = setTimeout(() => void this.reconnect(), Math.min(retryAfter * 2 ** this.failures, maxRetryAfter));
    };
  }

  private async reconnect(): Promise<void> {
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

  private send(message: object): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
}
