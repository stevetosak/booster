import { Terminal, type ITheme } from "@xterm/xterm";
import { ClipboardAddon, type IClipboardProvider } from "@xterm/addon-clipboard";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import type { Core, Size } from "./core";
import { hasClickModifier } from "./keys";
import type { Platform } from "./platform";
import { cssColor, tokenColor } from "./theme/colors";

/** How the terminals look: the theme's colours, the font's size and the lines they keep. */
export interface TerminalLook {
  theme: ITheme;
  fontSize: number;
  scrollback: number;
}

/**
 * The terminal in the theme's colours: the agents' room's ground, its ink and
 * the accent's cursor, from the page's tokens, and the 16 colours the theme
 * gives. Call it after the theme's tokens are on the page.
 */
export function terminalTheme(colors: Readonly<Record<string, string>>): ITheme {
  const theme: ITheme = {
    background: tokenColor("--color-paper-deep", "#060f19", 0), // the well's ground shows through
    foreground: tokenColor("--color-ink", "#f2f6f9"),
    cursor: tokenColor("--color-accent", "#7defda"),
    cursorAccent: tokenColor("--color-paper-deep", "#060f19"),
    selectionBackground: tokenColor("--color-accent", "#7defda", 0.3),
  };
  const named = theme as Record<string, string | undefined>;
  for (const [name, value] of Object.entries(colors)) {
    if (ansiNames.has(name)) named[name] = cssColor(value, "#808080");
  }
  return theme;
}

const ansiNames = new Set([
  "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
  "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite",
]);

/** The Nerd Font has the agents' icons; JetBrains Mono comes with the page. */
const fontFamily = '"JetBrainsMono Nerd Font Mono", "JetBrains Mono Variable", "DejaVu Sans Mono", Menlo, monospace';

/** The look of a new terminal; the pool changes it with the theme and the settings. */
let look: TerminalLook | undefined;

export function currentLook(): TerminalLook {
  look ??= { theme: terminalTheme({}), fontSize: 14, scrollback: 10_000 };
  return look;
}

export function setCurrentLook(l: TerminalLook): void {
  look = l;
}

/** How long after a lost connection the terminal attaches again. */
const retryAfter = 1000;
/** The same after the program ended: the session may keep its place, and a key must reach it. */
const goesOnAfter = 50;
/**
 * How long a hidden terminal keeps its WebGL renderer, in ms. At its end xterm
 * makes another renderer, which draws at once unless xterm has seen by then that
 * the terminal is hidden: in the change of sessions that took half of the time.
 */
const restsAfter = 500;

const encoder = new TextEncoder();

export type AttachState = "attaching" | "attached" | "lost";

/**
 * One xterm.js terminal attached to one session of the core. The core sends
 * a "hello" with the snapshot's size, the snapshot, then the live output; the
 * terminal takes the snapshot's size, writes it, and then fits itself to its
 * element, which resizes the session. A terminal whose connection ends
 * attaches again until it is disposed.
 *
 * Only a shown terminal has the WebGL renderer: WebKitGTK keeps 16 WebGL
 * contexts per page and drops the oldest beyond that.
 */
export class AttachedTerminal {
  readonly term: Terminal;
  readonly search = new SearchAddon();
  private readonly fit = new FitAddon();
  private readonly observer: ResizeObserver;
  private socket: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private webgl: WebglAddon | null = null;
  private rest: ReturnType<typeof setTimeout> | undefined;
  private shown = false;
  private restoring = false;
  private disposed = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly core: Core,
    private readonly platform: Platform,
    readonly id: string,
    private readonly onState: (s: AttachState) => void,
  ) {
    const open = (ev: MouseEvent, url: string) => {
      if (hasClickModifier(ev)) void platform.openURL(url);
    };
    const l = currentLook();
    this.term = new Terminal({
      fontFamily,
      fontSize: l.fontSize,
      scrollback: l.scrollback,
      theme: l.theme,
      allowTransparency: true,
      // On macOS the mouse selects text in a program that takes the mouse only with Option; elsewhere Shift does it.
      macOptionClickForcesSelection: true,
      linkHandler: { activate: open }, // OSC 8; xterm's own handler asks with confirm()
    });
    this.term.loadAddon(this.fit);
    this.term.loadAddon(this.search);
    this.term.loadAddon(new WebLinksAddon(open));
    this.term.loadAddon(new ClipboardAddon(undefined, writeOnly(platform)));
    this.term.open(host);
    this.term.onData((d) => this.send(encoder.encode(d)));
    this.term.onBinary((d) => this.send(Uint8Array.from(d, (c) => c.charCodeAt(0))));
    this.term.onResize(({ cols, rows }) => {
      if (!this.restoring) this.sendResize({ cols, rows });
    });
    this.observer = new ResizeObserver(() => requestAnimationFrame(() => this.redraw()));
    this.observer.observe(host);
    this.attach();
  }

  /** The size the terminal would have in its element. */
  static measure(host: HTMLElement): Size {
    const t = new Terminal({ fontFamily, fontSize: currentLook().fontSize });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host);
    const d = fit.proposeDimensions();
    t.dispose();
    return { cols: d?.cols || 120, rows: d?.rows || 36 }; // none, or no number, in an element off the page
  }

  show(): void {
    if (this.shown) return;
    this.shown = true;
    this.host.style.display = "block";
    clearTimeout(this.rest);
    if (!this.webgl) this.loadWebgl();
    this.fitToHost();
    this.term.refresh(0, this.term.rows - 1);
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.host.style.display = "none";
    this.rest = setTimeout(() => {
      this.webgl?.dispose();
      this.webgl = null;
    }, restsAfter);
  }

  focus(): void {
    this.term.focus();
  }

  hasKeys(): boolean {
    return document.activeElement === this.term.textarea;
  }

  /** Sends data to the program as if typed. */
  input(data: string): void {
    this.term.input(data);
  }

  async copy(): Promise<void> {
    const text = this.term.getSelection();
    if (text) await this.platform.copy(text);
  }

  async paste(): Promise<void> {
    const text = await this.platform.paste();
    if (text) this.term.paste(text);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.retry);
    clearTimeout(this.rest);
    this.observer.disconnect();
    this.socket?.close();
    this.term.dispose();
    this.host.remove();
  }

  private loadWebgl(): void {
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        webgl.dispose();
        if (this.webgl === webgl) this.webgl = null;
      });
      this.term.loadAddon(webgl);
      this.webgl = webgl;
    } catch (e) {
      console.warn("WebGL renderer not available, using the DOM renderer", e);
    }
  }

  private attach(): void {
    this.onState("attaching");
    const ws = new WebSocket(this.core.attachURL(this.id));
    ws.binaryType = "arraybuffer";
    this.socket = ws;
    let gotSnapshot = false;
    let ended = false;
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        const msg = JSON.parse(ev.data);
        if (msg.type === "hello") this.startRestore(msg.size);
        if (msg.type === "end") ended = true;
        return; // "end" comes before the close, which attaches again
      }
      const bytes = new Uint8Array(ev.data as ArrayBuffer);
      if (gotSnapshot) {
        this.term.write(bytes);
        return;
      }
      gotSnapshot = true;
      this.term.write(bytes, () => this.endRestore());
    };
    ws.onclose = () => {
      if (this.disposed) return;
      this.restoring = false;
      this.onState(ended ? "attaching" : "lost");
      this.retry = setTimeout(() => this.attach(), ended ? goesOnAfter : retryAfter);
    };
  }

  /** A fresh terminal for the snapshot: the old content goes. */
  private startRestore(size: Size): void {
    this.restoring = true;
    this.term.reset();
    this.term.clear();
    this.term.resize(size.cols, size.rows);
  }

  /** Fits the terminal to its element; when that changes the size, the session follows. */
  private endRestore(): void {
    if (this.disposed) return;
    this.restoring = false;
    this.onState("attached");
    this.fitToHost();
  }

  /** Takes a new look; a new font size changes the columns and rows, which the program gets. */
  setLook(l: TerminalLook): void {
    const o = this.term.options;
    o.theme = l.theme;
    if (o.scrollback !== l.scrollback) o.scrollback = l.scrollback;
    if (o.fontSize !== l.fontSize) {
      o.fontSize = l.fontSize;
      this.redraw();
    }
  }

  /**
   * Fits the terminal to its element and draws it whole: the element may come
   * back into the page after a fault of its region, and a WebGL canvas that
   * left the page lost its picture.
   */
  private redraw(): void {
    this.fitToHost();
    if (this.shown && this.host.isConnected) this.term.refresh(0, this.term.rows - 1);
  }

  private fitToHost(): void {
    if (this.disposed || this.restoring || !this.shown || this.host.offsetParent === null) return;
    this.fit.fit();
  }

  private send(data: Uint8Array): void {
    if (this.socket?.readyState === WebSocket.OPEN && !this.restoring) this.socket.send(data);
  }

  private sendResize(size: Size): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "resize", ...size }));
  }
}

/**
 * The clipboard of the programs (OSC 52): they may set it. They may not read
 * it, since it may hold what the Operator copied for another program.
 */
function writeOnly(platform: Platform): IClipboardProvider {
  return {
    readText: () => "",
    writeText: (_selection, text) => platform.copy(text),
  };
}
