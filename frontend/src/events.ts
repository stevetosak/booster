import type { Core, Feed } from "./core";

/** How long after a lost connection the page tries again. */
const retryAfter = 1000;

export interface EventHandlers {
  feed(feed: Feed): void;
  /** A notification was clicked, or a command asked for the session. */
  show(session: string): void;
  connected(yes: boolean): void;
}

/**
 * The events of the core over one WebSocket: what is open, at each change,
 * and which session to show. The page says which session the Operator looks
 * at, so that the core does not notify about it.
 */
export class Events {
  private socket: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private focused = "";
  private closed = false;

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
      this.handlers.connected(true);
      if (this.focused) this.send({ type: "focus", session: this.focused });
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data as string);
      if (msg.type === "feed") {
        this.handlers.feed({ projects: msg.projects, sessions: msg.sessions, error: msg.error });
      } else if (msg.type === "show") {
        this.handlers.show(msg.session);
      }
    };
    ws.onclose = () => {
      if (this.closed) return;
      this.handlers.connected(false);
      this.timer = setTimeout(() => this.connect(), retryAfter);
    };
  }

  private send(message: object): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
}
