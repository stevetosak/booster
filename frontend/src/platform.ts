import { Browser, Clipboard, Events, Window } from "@wailsio/runtime";
import type { Address } from "./core";
import type { FrameState } from "./frame";
import { newest } from "./newest";
import { shellKeys, type ShellKey } from "./shellKeys";
import type { GlassTone } from "./theme/apply";
import { cssHex } from "./theme/colors";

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
  /** Hands on the window's frame as it is now, and then each change of it. It resolves with the first one, or when no window answers. */
  onFrame(take: (state: FrameState) => void): Promise<void>;
  /** Tells the window the tone of its glass. */
  tone(tone: GlassTone): void;
  /** The address of a picture of the glass that the page lies on, small and as it is now, ready to be drawn; it fails where the window draws none. */
  glass(): Promise<string>;
  /** Says that the page has drawn its first picture; the window shows from then on. */
  drawn(): void;
  minimize(): void;
  toggleMaximize(): void;
  /** Closes the window, once the page has saved. */
  close(): void;
  /** Opens the window manager's menu for the window, at the pointer. */
  windowMenu(): void;
}

export type MenuCommand = "settings";

/** The event the window sends a key the shell took in (internal/window). */
export const shellKeyEvent = "booster:key";
/** The event of a command of the menu bar (internal/window). */
export const menuEvent = "booster:menu";
/** The window asks for the saves before it closes, and the page answers when they end (internal/window). */
export const closingEvent = "booster:closing";
export const savedEvent = "booster:saved";
/** A change of the window's frame, the tone of its glass, the page's first picture, and the wish for the window manager's menu (internal/window). */
export const frameEvent = "booster:frame";
export const toneEvent = "booster:tone";
export const drawnEvent = "booster:drawn";
export const windowMenuEvent = "booster:window-menu";

const sendTone = newest(({ light, tint, through }: GlassTone) => Events.Emit(toneEvent, { light, tint: cssHex(tint, "#00000000"), through }));

/** A browser has no window that answers what the page says and asks by itself. */
const noWindow = () => {};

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
  onFrame: (take) => {
    Events.On(frameEvent, (ev) => take(ev.data as FrameState));
    return fetch("/frame.json", { cache: "no-store" })
      .then((res) => res.json() as Promise<FrameState>)
      .then(take)
      .catch(noWindow);
  },
  tone: (tone) => void sendTone(tone).catch(noWindow),
  glass: async () => {
    const picture = new Image();
    picture.src = `/glass.png?${Date.now()}`; // another address each time, or WebKit would give the last picture again
    await picture.decode();
    return picture.src;
  },
  drawn: () => void Events.Emit(drawnEvent).catch(noWindow),
  minimize: () => void Window.Minimise(),
  toggleMaximize: () => void Window.ToggleMaximise(),
  close: () => void Window.Close(),
  windowMenu: () => void Events.Emit(windowMenuEvent),
};
