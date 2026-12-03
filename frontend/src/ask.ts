/**
 * Ask about code on the page: the thread of a checkout, which the core keeps
 * and sends over a WebSocket, and the texts that its answers become. No React.
 */

import type { AskEvent, AskQuote, AskThread, AskTurn, Core, Session } from "./core";
import { baseName } from "./model";

/** The thread after an event of the core: the whole thread, or text an answer grows by. */
export function applyAsk(thread: AskThread | null, ev: AskEvent): AskThread | null {
  if (ev.type === "thread") return ev.thread ?? null;
  const turn = thread?.turns[ev.turn];
  if (!thread || !turn) return thread;
  const turns = thread.turns.slice();
  turns[ev.turn] = { ...turn, answer: turn.answer + ev.text };
  return { ...thread, turns };
}

/** The last turn waits for its answer. */
export function asking(thread: AskThread | null): boolean {
  return thread?.turns[thread.turns.length - 1]?.state === "asking";
}

/** A turn of a thread, unique in the window: "<thread id>/<turn>". */
export function turnKey(thread: AskThread, turn: number): string {
  return `${thread.id}/${turn}`;
}

/** Where a quote is, as the drawer heads it: "notes.go 161 to 162". */
export function quoteHead(q: AskQuote): string {
  const name = baseName(q.path);
  return q.to > q.from ? `${name} ${q.from} to ${q.to}` : `${name} ${q.from}`;
}

/** The lines of a quote in words: "lines 161 to 162 of internal/notes/notes.go". */
function linesOf(q: AskQuote): string {
  return q.to > q.from ? `lines ${q.from} to ${q.to} of ${q.path}` : `line ${q.from} of ${q.path}`;
}

/** An answer as a note: the question and the answer; its context names the quote and the checkout. */
export function noteOf(thread: AskThread, turn: AskTurn, where: string): { text: string; context: string } {
  const about = thread.quote ? ` about ${linesOf(thread.quote)}` : "";
  return { text: `${turn.question}\n\n${turn.answer}`, context: `the answer of Ask about code${about} (in ${where})` };
}

/** An answer as a draft for an agent: what it is about, the question quoted, and the answer. */
export function draftOf(thread: AskThread, turn: AskTurn): string {
  const head = thread.quote ? `About ${linesOf(thread.quote)}, I asked:` : "I asked:";
  const question = turn.question.replace(/^/gm, "> ");
  return `${head}\n\n${question}\n\nAsk about code answered:\n\n${turn.answer}\n\n`;
}

/** The sessions that can take an answer: the agents at work in its checkout. A shell would run it as commands. */
export function agentsOf(dir: string, sessions: Session[]): Session[] {
  return sessions.filter((s) => s.worktree === dir && s.kind !== "shell");
}

/** A Project's checkout, by its folder. */
export interface AskPlace {
  project: string;
  dir: string;
}

export interface AskState {
  /** The checkout watched; null for none. */
  place: AskPlace | null;
  /** Its thread; null for none, or before the core sent it. */
  thread: AskThread | null;
  /** The core sent the thread, and the socket is open. */
  live: boolean;
}

/** How long after a lost socket the watch tries again; each failure in a row doubles it, up to maxRetryAfter. */
const retryAfter = 1000;
const maxRetryAfter = 10_000;

/**
 * Watches the thread of one checkout at a time. A socket that closes connects
 * again; the core then sends the whole thread, so nothing is lost while it was
 * gone.
 */
export class AskWatch {
  private state: AskState = { place: null, thread: null, live: false };
  private readonly listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;

  constructor(private readonly core: Pick<Core, "askURL">) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): AskState => this.state;

  /** Watches a checkout's thread, or none. */
  watch(place: AskPlace | null): void {
    const now = this.state.place;
    if (place?.project === now?.project && place?.dir === now?.dir) return;
    this.stop();
    this.set({ place, thread: null, live: false });
    if (place) this.connect(place);
  }

  dispose(): void {
    this.watch(null);
  }

  private connect(place: AskPlace): void {
    this.timer = undefined;
    const ws = new WebSocket(this.core.askURL(place.project, place.dir));
    this.socket = ws;
    ws.onmessage = (m: MessageEvent<string>) => {
      if (this.socket !== ws) return;
      this.failures = 0;
      this.set({ ...this.state, thread: applyAsk(this.state.thread, JSON.parse(m.data) as AskEvent), live: true });
    };
    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.set({ ...this.state, live: false }); // the thread stays on the screen
      const wait = Math.min(retryAfter * 2 ** this.failures++, maxRetryAfter);
      this.timer = setTimeout(() => this.connect(place), wait);
    };
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const ws = this.socket;
    this.socket = null;
    ws?.close();
    this.failures = 0;
  }

  private set(state: AskState): void {
    this.state = state;
    for (const l of this.listeners) l();
  }
}
