/**
 * The page's copy of the core's settings: what the core sent last, with the
 * window's own changes on it until the core has them, so that a change shows
 * at once and an older message does not undo it. No DOM, no React.
 */

import type { SettingsState } from "./core";
import { newest } from "./newest";

/** How the copy writes a key to the core. */
export interface SettingsWriter {
  put(key: string, value: unknown): Promise<unknown>;
  remove(key: string): Promise<unknown>;
}

export interface SettingsView {
  /** The settings in use, with the window's changes on them. */
  settings: Readonly<Record<string, unknown>>;
  /** The settings file's path, "" until the core sent it. */
  file: string;
  /** Why the file on the disk is not in use, "" when it is. */
  fault: string;
  /** The core sent its settings. */
  ready: boolean;
}

const removed = Symbol("removed");

/** The least time between two writes of a key, in ms: the drag of a slider gives a value for each picture. */
const writeRest = 100;

/** A key's change that the core may not have yet. */
interface Change {
  value: unknown;
  /** The writes of the key that have not ended. */
  writes: number;
}

export class Settings {
  private core: SettingsState | null = null;
  private changes = new Map<string, Change>();
  private senders = new Map<string, (value: unknown) => Promise<void>>();
  private snap: SettingsView = { settings: {}, file: "", fault: "", ready: false };
  private listeners = new Set<() => void>();

  constructor(private readonly writer: SettingsWriter) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = (): SettingsView => this.snap;

  /** The settings the core sent: when the window connects, and at each change. */
  take(state: SettingsState): void {
    this.core = state;
    for (const [key, c] of this.changes) if (c.writes === 0) this.changes.delete(key);
    this.update();
  }

  /** Writes a key; the window shows the value at once. A refused write brings back the core's value. */
  set(key: string, value: unknown): Promise<void> {
    return this.write(key, value);
  }

  /** Removes a key, so that its defaults hold again. */
  remove(key: string): Promise<void> {
    return this.write(key, removed);
  }

  /** What sends a key's values to the core, one after the other. */
  private sender(key: string): (value: unknown) => Promise<void> {
    let send = this.senders.get(key);
    if (!send) {
      send = newest((value) => (value === removed ? this.writer.remove(key) : this.writer.put(key, value)), writeRest);
      this.senders.set(key, send);
    }
    return send;
  }

  private async write(key: string, value: unknown): Promise<void> {
    const c = this.changes.get(key) ?? { value, writes: 0 };
    c.value = value;
    c.writes++;
    this.changes.set(key, c);
    this.update();
    let ok = false;
    try {
      await this.sender(key)(value);
      ok = true;
    } finally {
      c.writes--;
      // A write the core took stays until the core's next message, which has it.
      if (c.writes === 0 && !ok) this.changes.delete(key);
      this.update();
    }
  }

  private update(): void {
    const settings: Record<string, unknown> = { ...this.core?.settings };
    for (const [key, c] of this.changes) {
      if (c.value === removed) delete settings[key];
      else settings[key] = c.value;
    }
    this.snap = { settings, file: this.core?.file ?? "", fault: this.core?.fault ?? "", ready: this.core !== null };
    for (const l of this.listeners) l();
  }
}
