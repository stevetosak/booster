import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const [scratch, kalfa, olderKalfa] = process.argv.slice(2).map((p) => resolve(p));
if (!scratch || !kalfa) throw new Error("usage, after make build: node frontend/scripts/setup-run.mjs <empty folder with a short path> <kalfa.mjs> [<an older kalfa.mjs>]");
const chromePath = process.env.CHROME ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const at = (...p) => join(scratch, ...p);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const started = [];

for (const dir of ["home/code", "bin", "run", "shots", "chrome"]) mkdirSync(at(dir), { recursive: true });
const env = {
  HOME: at("home"), USER: "sailor", SHELL: "/bin/sh", TERM: "xterm-256color", LANG: "en_US.UTF-8", BOOSTER_INSTANCE: "setup",
  PATH: `${at("bin")}:/usr/bin:/bin`, XDG_CONFIG_HOME: at("home/.config"), XDG_DATA_HOME: at("home/.local/share"), XDG_STATE_HOME: at("home/.local/state"), XDG_CACHE_HOME: at("home/.cache"), XDG_RUNTIME_DIR: at("run"),
};
writeFileSync(at("home/.gitconfig"), "[user]\n\tname = Sailor\n\temail = sailor@harbour.example\n[init]\n\tdefaultBranch = main\n");
symlinkSync(process.execPath, at("bin/node"));
symlinkSync(kalfa, at("bin/kalfa"));
writeFileSync(at("bin/claude"), `#!/bin/bash\n[ "$1" = --version ] && { echo "2.0.0 (stand-in)"; exit; }\n${readFileSync(join(root, "internal/session/ptyhost/testdata/claude-stand-in.sh"), "utf8")}`);
chmodSync(at("bin/claude"), 0o755);
const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, env });
for (const name of ["harbour", "pier", "reef"]) {
  mkdirSync(at("home/code", name));
  git(at("home/code", name), "init", "-q");
  git(at("home/code", name), "remote", "add", "origin", `https://git.example/fleet/${name}.git`);
  git(at("home/code", name), "commit", "-q", "--allow-empty", "-m", "first");
}

const socket = at("run/booster-setup/core.sock");
const core = spawn(join(root, "bin/booster"), ["core"], { env, stdio: ["ignore", "pipe", "pipe"] });
started.push(core);
let log = "";
for (const s of [core.stdout, core.stderr]) s.on("data", (d) => (log += d));
const infoFile = at("run/booster-setup/core.json");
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
const step = (id) => `li.setup-step[aria-labelledby="setup-${id}"]`;
const agentsNow = () => JSON.parse(execFileSync("kalfa", ["agents", "list", "--json"], { env, encoding: "utf8" })).agents.map((a) => `${a.name} ${a.store}`);
const onSocket = (method, path, body) =>
  new Promise((done, fail) => {
    const r = request({ socketPath: socket, path, method, headers: { "Content-Type": "application/json" } }, (res) => (res.resume(), done(res.statusCode)));
    r.on("error", fail);
    r.end(body && JSON.stringify(body));
  });

try {
  await send("Page.navigate", { url: `${base}/?${new URLSearchParams({ core: base, token: "x", home: at("home") })}` });
  await until("the setup page opens by itself", says("Set up booster", ".setup h1"));
  await until("the steps", `!!document.querySelector('${step("projects")}')`);
  isTrue("the setup page opens by itself on an empty home, with kalfa's two steps", await evaluate(`!!document.querySelector('${step("agents")}') && !!document.querySelector('${step("modules")}')`));

  await click("Import from a folder");
  await until("the field", `!!document.querySelector(".import-projects input")`);
  await evaluate(`document.querySelector(".import-projects input").select()`);
  await send("Input.insertText", { text: "~/code/" });
  await click("harbour", { within: ".import-projects" });
  await click("pier", { within: ".import-projects" });
  await click("Make harbour an Agent too");
  await until("the tick", `document.querySelector('[aria-label="Make harbour an Agent too"]').ariaChecked === "true" && document.querySelector('[aria-label="Make pier an Agent too"]').ariaChecked === "false"`);
  await shot("1-import");
  await click("Add 2 Projects");
  await until("the result", says("1 Agent made: harbour.", ".import-says"), 20_000);
  await click("Done");
  isTrue("two repositories are Projects, and only the ticked one has an Agent", JSON.stringify(agentsNow()) === JSON.stringify(["harbour git.example/fleet/harbour"]));
  await until("the step Agents is done", `document.querySelector('${step("agents")}').classList.contains("done")`);
  isTrue("the setup page has the step Agents done", await evaluate(says("the Agent harbour", step("agents"))));

  await until("the Modules", `!!document.querySelector(".setup-modules")`, 20_000);
  await shot("2-setup");
  const toggle = `[role=switch][aria-labelledby]`;
  const meter = `[...document.querySelectorAll(${JSON.stringify(toggle)})].find((e) => document.getElementById(e.getAttribute("aria-labelledby")).innerText === "meter")`;
  for (const on of [true, false]) {
    await evaluate(`${meter}.click()`);
    await until("what the switch does", says(`This turns meter ${on ? "on" : "off"} for this machine`, ".setup-modules"));
    if (on) await shot("3-module");
    isTrue(`nothing is written before the yes to ${on ? "on" : "off"}`, (await evaluate(`${meter}.ariaChecked`)) === String(!on));
    await click(`Turn it ${on ? "on" : "off"}`);
    await until("the switch", `${meter}.ariaChecked === "${on}"`);
    isTrue(`the Module meter is ${on ? "on" : "off"}, by the window`, true);
  }

  const settings = at("home/.claude/settings.json");
  isTrue("kalfa has not touched the agents' settings yet", !existsSync(settings));
  await until("the changes", `!!document.querySelector('${step("modules")} [aria-label^="Put kalfa into"]')`);
  await evaluate(`document.querySelector('[aria-label^="Put kalfa into"]').scrollIntoView({ block: "center" })`);
  await shot("4-install");
  for (const theme of ["tosak-dusk", "tosak-contrast"]) {
    await fetch(`${base}/api/settings/theme`, { method: "PUT", body: JSON.stringify(theme) });
    await wait(400);
    await shot(`4-install-${theme}`);
  }
  await fetch(`${base}/api/settings/theme`, { method: "DELETE" });
  await send("Emulation.setDeviceMetricsOverride", { width: 640, height: 860, deviceScaleFactor: 1, mobile: false });
  await evaluate(`document.querySelector('${step("agents")}').scrollIntoView()`);
  await wait(300);
  await shot("4-narrow");
  await send("Emulation.clearDeviceMetricsOverride");
  await click("Make these changes");
  await until("the step Modules is done", `document.querySelector('${step("modules")}').classList.contains("done")`, 60_000);
  isTrue("kalfa's install ran after its yes", existsSync(settings) && readFileSync(settings, "utf8").includes("kalfa-hook"));
  await shot("5-setup-done");

  await evaluate(`[...document.querySelectorAll("button")].find((b) => b.innerText.trim() === "Put the setup away" || b.innerText.trim() === "Finish the setup").click()`);
  await until("the setup is away", `!document.querySelector(".setup")`);
  await wait(500);
  if (!(await evaluate(`!!document.querySelector(".atree")`))) await click("Agents");
  await until("pier among the Projects with no Agent", says("Projects with no Agent", ".atree"));
  await shot("6-tree-before");
  await click("Make pier an Agent", { within: ".atree" });
  await until("the plan", says("kalfa writes pier for git.example/fleet/pier", ".agent-dialog"));
  await shot("7-make-agent");
  for (const [name, answer] of [["harbour", "Another Agent has the name harbour"], ["Not Good", "A name starts with a letter"], ["pier", "kalfa writes pier for"]]) {
    await evaluate(`document.querySelector(".agent-dialog input").select()`);
    await send("Input.insertText", { text: name });
    await until(`the answer to the name ${name}`, `${says(answer, ".agent-dialog")} && document.querySelector(".agent-dialog .primary").disabled === ${name !== "pier"}`);
  }
  isTrue("a name that is taken or malformed gets its reason and no yes", agentsNow().length === 1);
  const before = Date.now();
  await click("Make it an Agent (Enter)");
  await until("both Agents", `!!document.querySelector('[aria-label="The Agent harbour"]') && !!document.querySelector('[aria-label="The Agent pier"]')`, 5_000);
  isTrue(`the tree has both Agents with no restart, ${Date.now() - before} ms after the yes`, true);
  isTrue("the repository that nobody ticked has no Agent and is no Project", JSON.stringify(agentsNow()) === JSON.stringify(["harbour git.example/fleet/harbour", "pier git.example/fleet/pier"]));
  await click("ha harbour", { within: '[aria-label="The Agent harbour"]' });
  await until("the main session", `!!document.querySelector('[aria-label="The Agent harbour"] .gh.here')`, 20_000);
  await wait(500);
  const { sessions } = { sessions: await (await fetch(`${base}/api/sessions`)).json() };
  isTrue("the main session of harbour runs in its checkout", sessions.some((s) => s.kalfaAgent === "harbour" && s.kalfaRole === "main" && s.dir === at("home/code/harbour")));
  await shot("8-main-session");

  await click("pi pier", { within: '[aria-label="The Agent pier"]', button: "right" });
  await click("Remove the Agent pier", { within: "[role=menu]" });
  await until("what the removal does", says("Remove the Agent pier?", ".agent-dialog"));
  await until("its plan", `!document.querySelector(".agent-dialog .danger").disabled`);
  await shot("9-remove");
  await click("Remove it (Enter)");
  await until("pier with no Agent again", `!!document.querySelector('[aria-label="The Project pier, which has no Agent"]')`, 5_000);
  isTrue("an Agent goes away again, from its own menu", JSON.stringify(agentsNow()) === JSON.stringify(["harbour git.example/fleet/harbour"]));

  for (const [method, path, body] of [
    ["POST", "/api/projects/pier/agent", { name: "pier" }],
    ["DELETE", "/api/agents/harbour"],
    ["POST", "/api/kalfa/modules/meter/switch", { on: true }],
    ["POST", "/api/kalfa/install", { shown: [] }],
  ])
    isTrue(`${method} ${path} is 403 on the Unix socket`, (await onSocket(method, path, body)) === 403);
  isTrue("and changed nothing", JSON.stringify(agentsNow()) === JSON.stringify(["harbour git.example/fleet/harbour"]));

  if (olderKalfa) {
    symlinkSync(olderKalfa, at("bin/kalfa.next"));
    unlinkSync(at("bin/kalfa"));
    renameSync(at("bin/kalfa.next"), at("bin/kalfa"));
    await click("Make pier an Agent", { within: ".atree" });
    await until("the words for an older kalfa", says("kalfa needs an update", ".agent-dialog"), 20_000);
    await shot("10-older-kalfa");
    await click("Set up booster (Enter)");
    await until("the setup page's words", says("kalfa needs an update", step("modules")), 20_000);
    const tree = await (await fetch(`${base}/api/agents?refresh=1`)).json();
    isTrue(`with an older kalfa the tree is as before, and its agents Module that is off is no fault`, tree.agents.map((a) => a.name).join() === "harbour" && tree.errors.length === 0);
    await until("the ways to a first session", says("Start in pier", step("session")));
    await shot("11-older-kalfa-setup");
  }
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
