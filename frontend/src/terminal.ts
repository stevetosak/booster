import { Terminal, type ITerminalOptions, type ITheme } from "@xterm/xterm";
import { ClipboardAddon, type IClipboardProvider } from "@xterm/addon-clipboard";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import type { Core, Size } from "./core";
import type { Platform } from "./platform";
import { tokenColor } from "./theme/colors";

/** The terminal in the theme's colours: the agents' room's ground, its ink and the accent's cursor. */
let theme: ITheme | undefined;

function themeOf(): ITheme {
  theme ??= {
    background: tokenColor("--color-paper-deep", "#16181c"),
    foreground: tokenColor("--color-ink", "#e6e8eb"),
    cursor: tokenColor("--color-accent", "#f06bb0"),
    cursorAccent: tokenColor("--color-paper-deep", "#16181c"),
    selectionBackground: tokenColor("--color-accent", "#f06bb0", 0.3),
  };
  return theme;
}

/** The Nerd Font has the agents' icons; JetBrains Mono comes with the page. */
const font: ITerminalOptions = {
  fontFamily: '"JetBrainsMono Nerd Font Mono", "JetBrains Mono Variable", "DejaVu Sans Mono", monospace',
  fontSize: 14,
};

/** How long after a lost connection the terminal attaches again. */
const retryAfter = 1000;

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
      if (ev.ctrlKey) void platform.openURL(url);
    };
    this.term = new Terminal({
      ...font,
      scrollback: 10_000,
      theme: themeOf(),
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
    const t = new Terminal(font);
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host);
    const d = fit.proposeDimensions();
    t.dispose();
    return { cols: d?.cols ?? 120, rows: d?.rows ?? 36 };
  }

  show(): void {
    if (this.shown) return;
    this.shown = true;
    this.host.style.display = "block";
    this.loadWebgl();
    this.fitToHost();
    this.term.refresh(0, this.term.rows - 1);
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.host.style.display = "none";
    this.webgl?.dispose();
    this.webgl = null;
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
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        const msg = JSON.parse(ev.data);
        if (msg.type === "hello") this.startRestore(msg.size);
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
      this.onState("lost");
      this.retry = setTimeout(() => this.attach(), retryAfter);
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
