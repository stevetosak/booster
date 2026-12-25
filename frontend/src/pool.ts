import type { Core, Size } from "./core";
import type { Platform } from "./platform";
import { AttachedTerminal, setCurrentLook, type AttachState, type TerminalLook } from "./terminal";

/**
 * The terminals of the live sessions, in one element. A session gets its
 * terminal the first time it is shown, and keeps it, so a way back to it
 * restores nothing. A window that opened them all at its start would stand
 * still for a second: each one has WebKit compute the styles of the whole page
 * several times.
 */
export class TerminalPool {
  private readonly terminals = new Map<string, AttachedTerminal>();
  private shownID: string | null = null;

  constructor(
    private readonly stage: HTMLElement,
    private readonly core: Core,
    private readonly platform: Platform,
    private readonly onState: (session: string, s: AttachState) => void,
  ) {}

  /** Ends the terminals of the sessions that are no longer live, and shows a live one's, which takes the keys when it is another one; without keys it leaves them where they are. */
  sync(ids: readonly string[], shown: string | null, keys = true): void {
    for (const [id, t] of this.terminals) {
      if (ids.includes(id)) continue;
      t.dispose();
      this.terminals.delete(id);
    }
    if (shown && !this.terminals.has(shown)) this.terminals.set(shown, this.make(shown));
    for (const [id, t] of this.terminals) {
      if (id !== shown) t.hide();
    }
    const t = shown ? this.terminals.get(shown) : undefined;
    t?.show();
    if (keys && shown !== this.shownID) t?.focus();
    this.shownID = shown;
  }

  shown(): AttachedTerminal | undefined {
    return this.shownID ? this.terminals.get(this.shownID) : undefined;
  }

  /** The size a new session's terminal would have. */
  measure(): Size {
    const probe = this.host();
    probe.style.display = "block";
    probe.style.visibility = "hidden";
    try {
      return AttachedTerminal.measure(probe);
    } finally {
      probe.remove();
    }
  }

  /** Gives every terminal, and each new one, a new look. */
  setLook(look: TerminalLook): void {
    setCurrentLook(look);
    for (const t of this.terminals.values()) t.setLook(look);
  }

  dispose(): void {
    for (const t of this.terminals.values()) t.dispose();
    this.terminals.clear();
  }

  private make(id: string): AttachedTerminal {
    return new AttachedTerminal(this.host(), this.core, this.platform, id, (s) => this.onState(id, s));
  }

  private host(): HTMLElement {
    const host = document.createElement("div");
    host.className = "term";
    host.style.display = "none";
    this.stage.append(host);
    return host;
  }
}
