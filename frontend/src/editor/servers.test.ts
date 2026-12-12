import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LanguageStatus } from "../core";
import { idleStop, LanguageServers, type ServerSymbol } from "./servers";

const go: LanguageStatus = { name: "go", server: "gopls", languageIds: ["go"], installed: true, install: "go install gopls" };
const ts: LanguageStatus = { name: "typescript", server: "tls", languageIds: ["typescript"], installed: false, install: "npm i tls" };

/** A fake core and connections: each connection records its stop, ends on its own when asked, and finds the symbols set for its language. */
function setup(languages: LanguageStatus[] = [go, ts]) {
  const connections: { dir: string; name: string; stopped: boolean; end: (why: string) => void }[] = [];
  const symbols: Record<string, () => Promise<ServerSymbol[]>> = {};
  const detect = vi.fn(async () => languages);
  let changes = 0;
  const servers = new LanguageServers(
    detect,
    (_project, dir, status, ended) => {
      const c = { dir, name: status.name, stopped: false, end: ended };
      connections.push(c);
      return { symbols: () => symbols[status.name]?.() ?? Promise.resolve([]), stop: () => void (c.stopped = true) };
    },
    () => changes++,
  );
  return { servers, connections, detect, symbols, changes: () => changes };
}

const sym = (name: string, file: string, line = 1, column = 0): ServerSymbol => ({ name, kind: 12, container: "main", file, line, column });
const signal = new AbortController().signal;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("language servers", () => {
  it("start with the first file of their language in a checkout, once", async () => {
    const { servers, connections } = setup();
    await servers.opened("app", "/a", "main.go", "go");
    await servers.opened("app", "/a", "util.go", "go");
    await servers.opened("app", "/a", "README.md", "markdown");
    await servers.opened("lib", "/b", "lib.go", "go");
    expect(connections.map((c) => `${c.dir} ${c.name}`)).toEqual(["/a go", "/b go"]);
    expect(servers.state("/a", "go")).toEqual({ name: "gopls", kind: "running" });
    expect(servers.state("/a", "markdown")).toBeNull();
  });

  it("end after the idle time the settings name, from the next close on", async () => {
    const { servers, connections } = setup();
    servers.setIdle(1000);
    await servers.opened("app", "/a", "main.go", "go");
    servers.closed("/a", "main.go");
    vi.advanceTimersByTime(999);
    expect(connections[0].stopped).toBe(false);
    vi.advanceTimersByTime(1);
    expect(connections[0].stopped).toBe(true);
  });

  it("end idleStop after the last file of their language closes, unless one opens again", async () => {
    const { servers, connections } = setup();
    await servers.opened("app", "/a", "main.go", "go");
    await servers.opened("app", "/a", "util.go", "go");
    servers.closed("/a", "main.go");
    vi.advanceTimersByTime(idleStop);
    expect(connections[0].stopped).toBe(false);
    servers.closed("/a", "util.go");
    vi.advanceTimersByTime(idleStop - 1);
    await servers.opened("app", "/a", "main.go", "go");
    vi.advanceTimersByTime(idleStop);
    expect(connections[0].stopped).toBe(false);
    servers.closed("/a", "main.go");
    vi.advanceTimersByTime(idleStop);
    expect(connections[0].stopped).toBe(true);
    expect(servers.state("/a", "go")).toBeNull();
    // The next file starts it again.
    await servers.opened("app", "/a", "main.go", "go");
    expect(connections).toHaveLength(2);
  });

  it("tell why one ended on its own, and start it again at the next file", async () => {
    const { servers, connections, changes } = setup();
    await servers.opened("app", "/a", "main.go", "go");
    const before = changes();
    connections[0].end("gopls ended");
    expect(servers.state("/a", "go")).toEqual({ name: "gopls", kind: "ended", why: "gopls ended" });
    expect(changes()).toBe(before + 1);
    await servers.opened("app", "/a", "util.go", "go");
    expect(connections).toHaveLength(2);
    expect(servers.state("/a", "go")?.kind).toBe("running");
    // A stopped connection that ends late changes nothing.
    connections[0].end("late");
    expect(servers.state("/a", "go")?.kind).toBe("running");
  });

  it("name the install command of one that is not installed, and ask the core again at the next file", async () => {
    const { servers, connections, detect } = setup();
    await servers.opened("app", "/a", "main.ts", "typescript");
    expect(connections).toHaveLength(0);
    expect(servers.state("/a", "typescript")).toEqual({ name: "tls", kind: "missing", install: "npm i tls" });
    // The Operator installs it.
    detect.mockResolvedValue([go, { ...ts, installed: true }]);
    await servers.opened("app", "/a", "util.ts", "typescript");
    expect(detect).toHaveBeenCalledTimes(2);
    expect(connections.map((c) => c.name)).toEqual(["typescript"]);
    expect(servers.state("/a", "typescript")).toEqual({ name: "tls", kind: "running" });
  });

  it("start none for a file that closed while the core detected the languages", async () => {
    const { servers, connections } = setup();
    const opening = servers.opened("app", "/a", "main.go", "go");
    servers.closed("/a", "main.go");
    await opening;
    expect(connections).toHaveLength(0);
  });

  it("search the symbols of every installed language of a checkout, in the checkout's files only", async () => {
    const { servers, connections, symbols } = setup([go, { ...ts, installed: true }]);
    symbols.go = async () => [sym("Double", "/a/util.go", 4, 5), sym("Println", "/usr/go/src/fmt/print.go", 314, 5)];
    symbols.typescript = async () => [sym("area", "/a/web/shapes.ts", 7, 16)];
    const found = await servers.symbols("app", "/a", "d", signal);
    expect(connections.map((c) => `${c.dir} ${c.name}`)).toEqual(["/a go", "/a typescript"]);
    expect(found).toEqual([
      { name: "Double", kind: 12, container: "main", path: "util.go", at: { line: 4, column: 5 } },
      { name: "area", kind: 12, container: "main", path: "web/shapes.ts", at: { line: 7, column: 16 } },
    ]);
    // The next search asks the same servers.
    await servers.symbols("app", "/a", "do", signal);
    expect(connections).toHaveLength(2);
  });

  it("end a server that no file needs idleStop after its last search, and not one with open files", async () => {
    const { servers, connections } = setup();
    await servers.symbols("app", "/a", "d", signal);
    vi.advanceTimersByTime(idleStop - 1);
    await servers.symbols("app", "/a", "do", signal);
    vi.advanceTimersByTime(idleStop - 1);
    expect(connections[0].stopped).toBe(false);
    vi.advanceTimersByTime(1);
    expect(connections[0].stopped).toBe(true);

    await servers.opened("app", "/a", "main.go", "go");
    await servers.symbols("app", "/a", "d", signal);
    vi.advanceTimersByTime(idleStop * 2);
    expect(connections[1].stopped).toBe(false);
  });

  it("say why a search finds nothing: no language, no installed server, or the server's error", async () => {
    await expect(setup([]).servers.symbols("app", "/a", "d", signal)).rejects.toThrow("No language that booster has a server for is in this checkout.");
    await expect(setup([ts]).servers.symbols("app", "/a", "d", signal)).rejects.toThrow("tls is not installed: npm i tls.");
    const one = setup([go]);
    one.symbols.go = () => Promise.reject(new Error("gopls: no views"));
    await expect(one.servers.symbols("app", "/a", "d", signal)).rejects.toThrow("gopls: no views");
    // Another server's symbols still count.
    const two = setup([go, { ...ts, installed: true }]);
    two.symbols.go = () => Promise.reject(new Error("gopls: no views"));
    two.symbols.typescript = async () => [sym("area", "/a/shapes.ts")];
    expect(await two.servers.symbols("app", "/a", "a", signal)).toHaveLength(1);
  });

  it("all end with the editor", async () => {
    const { servers, connections } = setup();
    await servers.opened("app", "/a", "main.go", "go");
    await servers.opened("lib", "/b", "lib.go", "go");
    servers.dispose();
    expect(connections.every((c) => c.stopped)).toBe(true);
  });
});
