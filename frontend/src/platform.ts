import { Browser, Clipboard } from "@wailsio/runtime";

/** What the page needs from the shell it runs in. */
export interface Platform {
  copy(text: string): Promise<void>;
  /** The clipboard's text. */
  paste(): Promise<string>;
  /** Opens a web address in the Operator's browser. */
  openURL(url: string): Promise<void>;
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
};
