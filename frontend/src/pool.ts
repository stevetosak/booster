import type { Core, Size } from "./core";
import type { Platform } from "./platform";
import { AttachedTerminal, setCurrentLook, type AttachState, type TerminalLook } from "./terminal";

/**
 * The terminals of the live sessions, in one element. Each session has one
 * while the window is open, so a switch between sessions restores nothing; one of
 * them is shown.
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

  /** Makes the terminals follow the live sessions, and shows one of them, which takes the keys when it is another one; without keys it leaves them where they are. */
  sync(ids: readonly string[], shown: string | null, keys = true): void {
    for (const [id, t] of this.terminals) {
      if (ids.includes(id)) continue;
      t.dispose();
      this.terminals.delete(id);
    }
    for (const id of ids) {
      if (!this.terminals.has(id)) this.terminals.set(id, this.make(id));
    }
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
