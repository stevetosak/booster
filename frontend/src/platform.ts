import { Browser, Clipboard } from "@wailsio/runtime";
import type { Address } from "./core";

/** What the page needs from the shell it runs in. */
export interface Platform {
  copy(text: string): Promise<void>;
  /** The clipboard's text. */
  paste(): Promise<string>;
  /** Opens a web address in the Operator's browser. */
  openURL(url: string): Promise<void>;
  /** Where the core listens now; the window starts a core when none answers. */
  locateCore(): Promise<Address>;
}

/** The Wails window. */
export const wails: Platform = {
  copy: (text) => Clipboard.SetText(text),
  paste: () => Clipboard.Text(),
  openURL: async (url) => {
    // What a program prints may name any scheme; only the web's are opened.
    if (!/^https?:\/\//i.test(url)) return;
    await Browser.OpenURL(url);
  },
  locateCore: async () => {
    // The window serves it beside the page (internal/window).
    const res = await fetch("/core.json", { cache: "no-store" });
    if (!res.ok) throw new Error((await res.text()).trim() || `core.json: ${res.status}`);
    return (await res.json()) as Address;
  },
};
