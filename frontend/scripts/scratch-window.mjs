import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const chromePath = process.env.CHROME ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export async function scratchWindow(scratch, kalfa, prepare) {
  const at = (...p) => join(scratch, ...p);
  const started = [];

  for (const dir of ["home/code", "bin", "run", "shots", "chrome"]) mkdirSync(at(dir), { recursive: true });
  const env = {
    HOME: at("home"), USER: "sailor", SHELL: "/bin/sh", TERM: "xterm-256color", LANG: "en_US.UTF-8", BOOSTER_INSTANCE: "scratch",
    PATH: `${at("bin")}:/usr/bin:/bin`, XDG_CONFIG_HOME: at("home/.config"), XDG_DATA_HOME: at("home/.local/share"), XDG_STATE_HOME: at("home/.local/state"), XDG_CACHE_HOME: at("home/.cache"), XDG_RUNTIME_DIR: at("run"),
  };
  writeFileSync(at("home/.gitconfig"), "[user]\n\tname = Sailor\n\temail = sailor@harbour.example\n[init]\n\tdefaultBranch = main\n");
  symlinkSync(process.execPath, at("bin/node"));
  symlinkSync(kalfa, at("bin/kalfa"));
  writeFileSync(at("bin/claude"), `#!/bin/bash\n[ "$1" = --version ] && { echo "2.0.0 (stand-in)"; exit; }\n${readFileSync(join(root, "internal/session/ptyhost/testdata/claude-stand-in.sh"), "utf8")}`);
  chmodSync(at("bin/claude"), 0o755);
  const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, env });
  prepare({ at, env, git });

  const socket = at("run/booster-scratch/core.sock");
  const core = spawn(join(root, "bin/booster"), ["core"], { env, stdio: ["ignore", "pipe", "pipe"] });
  started.push(core);
  let log = "";
  for (const s of [core.stdout, core.stderr]) s.on("data", (d) => (log += d));
  const infoFile = at("run/booster-scratch/core.json");
  for (let i = 0; !existsSync(infoFile); i++) {
    if (i > 100) throw new Error(`the core did not start:\n${log}`);
    await wait(100);
  }
  const { addr, token } = JSON.parse(readFileSync(infoFile, "utf8"));
  const [host, port] = addr.split(":");

  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".wasm": "application/wasm" };
  const headersOf = (h) => {
    const { origin: _, ...rest } = h;
    return { ...rest, host: addr, authorization: `Bearer ${token}` };
  };
  const server = createServer((req, res) => {
    if (req.url.startsWith("/api/")) {
      const up = request({ host, port, path: req.url, method: req.method, headers: headersOf(req.headers) }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      up.on("error", () => res.destroy());
      return req.pipe(up);
    }
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = join(root, "frontend/dist", path === "/" ? "index.html" : path);
    if (!file.startsWith(join(root, "frontend/dist")) || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  server.on("upgrade", (req, client, head) => {
    const up = connect(Number(port), host, () => {
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(headersOf(req.headers)).map(([k, v]) => `${k}: ${v}\r\n`).join("")}\r\n`);
      if (head.length) up.write(head);
      up.pipe(client).pipe(up);
    });
    for (const s of [up, client]) s.on("error", () => (up.destroy(), client.destroy()));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;

  const chrome = spawn(chromePath, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${at("chrome")}`, "--no-first-run", "--window-size=1280,860", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  started.push(chrome);
  const devtools = await new Promise((done, fail) => {
    let text = "";
    chrome.stderr.on("data", (d) => {
      text += d;
      const found = /ws:\/\/(\S+?)\//.exec(text);
      if (found) done(found[1]);
    });
    setTimeout(() => fail(new Error(`Chrome did not start: ${text}`)), 15_000).unref();
  });
  const [target] = (await (await fetch(`http://${devtools}/json`)).json()).filter((t) => t.type === "page");
  const cdp = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done) => cdp.addEventListener("open", done));
  let turn = 0;
  const answers = new Map();
  const faults = [];
  cdp.addEventListener("message", ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) answers.get(m.id)?.(m);
    if (m.method === "Runtime.exceptionThrown") faults.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  });
  const send = (method, params = {}) =>
    new Promise((done, fail) => {
      answers.set(++turn, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result)));
      cdp.send(JSON.stringify({ id: turn, method, params }));
    });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });

  const shot = async (name) => writeFileSync(at("shots", `${name}.png`), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  async function until(what, expression, limit = 8_000) {
    const end = Date.now() + limit;
    for (;;) {
      const got = await evaluate(expression);
      if (got) return got;
      if (Date.now() > end) {
        await shot("failed");
        throw new Error(`not seen in ${limit / 1000} s: ${what}\n${await evaluate("(document.querySelector('[role=dialog]') ?? document.body).innerText.slice(0, 1200)")}`);
      }
      await wait(100);
    }
  }
  const find = (name, within = "body") => `[...document.querySelectorAll(${JSON.stringify(within)} + " :is(button, input, summary, [role=switch])")].filter((e) => e.offsetParent !== null && !e.disabled).find((e) => (e.getAttribute("aria-label") ?? e.innerText).trim().replace(/\\s+/g, " ").startsWith(${JSON.stringify(name)}))`;
  async function click(name, { within, button = "left" } = {}) {
    await until(`${name}${within ? ` in ${within}` : ""}`, `!!${find(name, within)}`);
    const p = await evaluate(`(() => { const e = ${find(name, within)}; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.x + Math.min(r.width / 2, 60), y: r.y + r.height / 2 }; })()`);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...p, button: type === "mouseMoved" ? "none" : button, clickCount: type === "mouseMoved" ? 0 : 1 });
  }
  async function key(name, code = name) {
    const text = name === "Enter" ? { text: "\r" } : {};
    const windowsVirtualKeyCode = { Enter: 13, Escape: 27, ArrowDown: 40, Shift: 16 }[name] ?? 0;
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode, ...text });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode });
  }
  const says = (text, within = "body") => `(document.querySelector(${JSON.stringify(within)})?.innerText ?? "").replace(/\\s+/g, " ").includes(${JSON.stringify(text)})`;
  const isTrue = (what, is) => {
    if (!is) void shot("failed");
    if (!is) throw new Error(`does not hold: ${what}`);
    console.log(`ok   ${what}`);
  };
  const agentsNow = () => JSON.parse(execFileSync("kalfa", ["agents", "list", "--json"], { env, encoding: "utf8" })).agents.map((a) => `${a.name} ${a.store}`);
  const onSocket = (method, path, body) =>
    new Promise((done, fail) => {
      const r = request({ socketPath: socket, path, method, headers: { "Content-Type": "application/json" } }, (res) => (res.resume(), done(res.statusCode)));
      r.on("error", fail);
      r.end(body && JSON.stringify(body));
    });

  const open = () => send("Page.navigate", { url: `${base}/?${new URLSearchParams({ core: base, token: "x", home: at("home") })}` });
  const run = async (checks) => {
    try {
      await checks();
      isTrue(`the page threw nothing${faults.length ? `: ${faults.join("\n")}` : ""}`, faults.length === 0);
      console.log(`\nall holds; pictures in ${at("shots")}`);
    } catch (e) {
      console.error(`\n${e.message}\n\nthe core's log:\n${log.split("\n").slice(-25).join("\n")}\nthrown in the page: ${faults.join("\n") || "nothing"}`);
      process.exitCode = 1;
    } finally {
      server.close();
      server.closeAllConnections();
      cdp.close();
      await Promise.all(started.map((p) => new Promise((done) => (p.once("exit", done), p.kill("SIGTERM")))));
    }
  };
  return { at, env, git, base, send, evaluate, shot, until, find, click, key, says, isTrue, agentsNow, onSocket, open, run };
}
