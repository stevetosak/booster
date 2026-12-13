import { Browser, Clipboard, Events } from "@wailsio/runtime";
import type { Address } from "./core";
import { shellKeys, type ShellKey } from "./shellKeys";

/** What the page needs from the shell it runs in. */
export interface Platform {
  copy(text: string): Promise<void>;
  /** The clipboard's text. */
  paste(): Promise<string>;
  /** Opens a web address in the Operator's browser. */
  openURL(url: string): Promise<void>;
  /** Opens a page of the system's settings that the core named. */
  openSettings(url: string): Promise<void>;
  /** Where the core listens now; the window starts a core when none answers. */
  locateCore(): Promise<Address>;
  /** Hands on each key the shell takes before the page sees it; it returns the end of it. */
  onShellKey(take: (key: ShellKey) => void): () => void;
  /** Hands on each command of booster's own in the menu bar, which macOS alone has; it returns the end of it. */
  onMenu(run: (command: MenuCommand) => void): () => void;
  /** Runs save before the window closes; the window waits for its end, a few seconds at most. */
  onClosing(save: () => Promise<void>): () => void;
}

export type MenuCommand = "settings";

/** The event the window sends a key the shell took in (internal/window). */
export const shellKeyEvent = "booster:key";
/** The event of a command of the menu bar (internal/window). */
export const menuEvent = "booster:menu";
/** The window asks for the saves before it closes, and the page answers when they end (internal/window). */
export const closingEvent = "booster:closing";
export const savedEvent = "booster:saved";

/** The Wails window. */
export const wails: Platform = {
  copy: (text) => Clipboard.SetText(text),
  paste: () => Clipboard.Text(),
  openURL: async (url) => {
    // What a program prints may name any scheme; only the web's are opened.
    if (!/^https?:\/\//i.test(url)) return;
    await Browser.OpenURL(url);
  },
  openSettings: (url) => Browser.OpenURL(url),
  locateCore: async () => {
    // The window serves it beside the page (internal/window).
    const res = await fetch("/core.json", { cache: "no-store" });
    if (!res.ok) throw new Error((await res.text()).trim() || `core.json: ${res.status}`);
    return (await res.json()) as Address;
  },
  onShellKey: (take) =>
    Events.On(shellKeyEvent, (ev) => {
      const key = shellKeys.find((k) => k === ev.data);
      if (key) take(key);
    }),
  onMenu: (run) =>
    Events.On(menuEvent, (ev) => {
      if (ev.data === "settings") run(ev.data);
    }),
  onClosing: (save) => Events.On(closingEvent, () => void save().finally(() => void Events.Emit(savedEvent))),
};
