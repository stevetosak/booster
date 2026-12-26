/**
 * The demonstration: booster's window with stand-in agents at invented work (demo-world.mjs), for a look at the window
 * beside the daily booster. `make demo` builds and opens it, `node frontend/scripts/demo.mjs` opens it after a build.
 *
 * It has a core and folders of its own in a new folder under /tmp, and shares nothing with another booster but the
 * desktop. It goes on without its terminal, and all of it ends when the window closes. With an empty folder as its
 * argument it runs in that one, stays in the terminal, and leaves the folder there.
 */
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkoutOf, codeOf, startSession } from "./demo-session.mjs";
import { besideCards, cardFiles } from "./demo-board.mjs";
import { filesOf, filesSeen, kalfaAnswers, notYetProjects, projects, sessions, unsaved } from "./demo-world.mjs";
import { root, scratchHome, wait } from "./scratch.mjs";

const me = fileURLToPath(import.meta.url);
const built = join(root, "bin/booster");
const [given, end] = process.argv.slice(2);
if (!existsSync(built)) throw new Error("bin/booster is not there: run make build first");
if (!given) {
  const folder = mkdtempSync("/tmp/booster-demo.");
  const log = openSync(join(folder, "demo.log"), "w");
  spawn(process.execPath, [me, folder, "remove"], { detached: true, stdio: ["ignore", log, log] }).unref();
  console.log(`booster's window opens in some seconds, with stand-in agents. Close it, and all of it ends.
Some seconds after it opened an agent asks, then one starts a worker, one is done, the new worker is done, and one asks again. Type ask, run, start or done to an agent and go to another place: it does that 5 seconds later.\nIf no window comes, ${folder}/demo.log says why.`);
  process.exit();
}

const instance = `demo-${process.pid}`; // two of one name share one window
const { at, env } = scratchHome(resolve(given), instance);
const coreFile = at(`run/booster-${instance}/core.json`);
const socket = at(`run/booster-${instance}/core.sock`);
Object.assign(env, {
  BOOSTER_DEMO: at(),
  SHELL: "/bin/bash",
  PATH: `${at("bin")}:${process.env.PATH}`,
  XDG_DATA_HOME: at("data"), // the sync of a core that is not main wants a data folder of its own
});

/** What the window needs of the desktop. The place of Wayland's socket is told from the runtime folder, which is another one here. */
function ofTheDesktop() {
  const names = ["DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "XDG_CURRENT_DESKTOP", "XDG_SESSION_TYPE", "XDG_DATA_DIRS", "GDK_BACKEND", "GDK_SCALE", "WEBKIT_DISABLE_DMABUF_RENDERER", "WEBKIT_INSPECTOR_HTTP_SERVER"];
  const { WAYLAND_DISPLAY: wayland, XDG_RUNTIME_DIR: run } = process.env;
  return { ...Object.fromEntries(names.filter((n) => process.env[n]).map((n) => [n, process.env[n]])), ...(wayland && { WAYLAND_DISPLAY: resolve(run, wayland) }) };
}

const run = (command, args, more = {}) => execFileSync(command, args, { env: { ...env, ...more.env }, cwd: more.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const booster = (args, more) => run(at("bin/booster"), args, more);
const git = (cwd, ...args) => run("git", args, { cwd });
const write = (file, text) => (mkdirSync(dirname(file), { recursive: true }), writeFileSync(file, text));
const start = (args, log, more = {}) => {
  const out = openSync(at(log), "w");
  return spawn(at("bin/booster"), args, { env: { ...env, ...more }, stdio: ["ignore", out, out] });
};
const over = (child) => new Promise((done) => (child.exitCode ?? child.signalCode) !== null ? done() : child.once("exit", done));

/** Programs of the demonstration's own, which are found before the real ones. No systemd: a service would live on after the end. */
function standIns() {
  copyFileSync(built, at("bin/booster")); // the next build changes nothing here
  const programs = {
    claude: `exec node '${join(dirname(me), "demo-agent.mjs")}' "$@"`,
    kalfa: `case "$*" in
  *--help*) echo "planner agents notes"; exit ;;
  "agents add "*) # what the yes to a new Agent would do; nothing is written
    [ "$4" = --name ] && name=$5 || name=\${3##*/}
    printf '{"schema":1,"written":false,"agent":{"name":"%s","store":"github.com/acme/%s","repositories":[]},"shared":false,"notes":[]}' "$name" "$name"
    exit ;;
  "agents continue "*) exec node '${join(dirname(me), "demo-elsewhere.mjs")}' "$@" ;;
  "setup init --dry-run") printf 'write kalfa.yaml (commit it):\\n  schema: 1\\nadd .kalfa/ to .gitignore (commit it)\\n'; exit ;;
esac
for name in "$1-$2-$3-$5" "\${PWD##*/}/$1-$2-$3" "$1-$2-$3" "$1-$2"; do
  [ -f "$BOOSTER_DEMO/kalfa/$name.json" ] && exec cat "$BOOSTER_DEMO/kalfa/$name.json"
done
echo "kalfa: unknown command $*" >&2
exit 2`,
    systemctl: "exit 1",
    "systemd-run": "exit 1",
  };
  for (const [name, does] of Object.entries(programs)) {
    writeFileSync(at("bin", name), `#!/bin/sh\n${does}\n`);
    chmodSync(at("bin", name), 0o755);
  }
}

function home() {
  write(at("home/.hushlogin"), "");
  write(at("home/.bashrc"), "PS1='\\w \\$ '\n");
  write(at("home/.bash_profile"), `export PATH='${env.PATH}'\n. ~/.bashrc\n`);
  const desktopSettings = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "dconf");
  mkdirSync(at("home/.config"), { recursive: true });
  if (existsSync(desktopSettings)) symlinkSync(desktopSettings, at("home/.config/dconf")); // GTK reads them there: the picture, the window's buttons
}

const code = (project) => codeOf(at(), project);
const checkout = (session) => checkoutOf(at(), session);

function repository(name, files) {
  for (const [file, text] of Object.entries(files)) write(join(code(name), file), text);
  git(code(name), "init", "-q");
  git(code(name), "remote", "add", "origin", `https://github.com/acme/${name}.git`);
  git(code(name), "add", ".");
  git(code(name), "commit", "-qm", "The first files");
}

function repositories() {
  for (const project of projects) repository(project, filesOf(project));
  for (const name of notYetProjects) repository(name, { "README.md": `# ${name}\n` });
  for (const session of sessions.filter((s) => s.branch)) {
    git(code(session.agent), "worktree", "add", "-q", "-b", session.branch, checkout(session));
    for (const { file, was, now } of unsaved[session.branch] ?? []) {
      const path = join(checkout(session), file);
      write(path, was ? readFileSync(path, "utf8").replace(was, now) : now);
    }
  }
}

function answersOfKalfa(idOf) {
  for (const [name, answer] of Object.entries(kalfaAnswers(idOf))) write(at("kalfa", `${name}.json`), JSON.stringify(answer));
}

/** Starts each session as its parent would. */
function agentsAtWork() {
  const ids = {};
  for (const session of sessions) ids[session.id] = startSession(at(), session, { ...env, ...(session.parent && { BOOSTER_SOCKET: socket, BOOSTER_SESSION_ID: ids[session.parent] }) });
  answersOfKalfa((id) => ids[id]);
}

/** The cards, and what the Operator looked at, lie as files where the core looks for them at its start. */
function fromBefore() {
  const state = at(`home/.local/state/booster-${instance}`);
  for (const [name, doc] of Object.entries(besideCards("desk"))) write(join(state, name), JSON.stringify(doc));
  for (const [name, doc] of Object.entries(cardFiles("desk"))) write(join(state, "cards", name), JSON.stringify(doc));
  const files = filesSeen.map(([project, path, minutes]) => ({ project, dir: code(project), path, at: new Date(Date.now() - minutes * 60_000).toISOString() }));
  write(join(state, "recent.json"), JSON.stringify({ sessions: [], files, folders: [] }));
}

let core, win;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => (win ?? core)?.kill());

async function show() {
  standIns();
  home();
  repositories();
  answersOfKalfa(() => "");
  fromBefore();
  core = start(["core", "-brief-sessions", "-syncs"], "core.log"); // its small model is a stand-in too
  for (let i = 0; !existsSync(coreFile); i++) {
    if (i > 100) throw new Error(`the core did not start:\n${readFileSync(at("core.log"), "utf8")}`);
    await wait(100);
  }
  for (const project of projects) booster(["project", "add", "-name", project, code(project)]);
  agentsAtWork();
  booster(["overview", "-refresh"]);
  win = start(["window"], "window.log", ofTheDesktop());
  writeFileSync(at("opened"), "");
  await over(win);
  if (win.exitCode) throw new Error(`the window failed:\n${readFileSync(at("window.log"), "utf8")}`);
}

async function stop(child) {
  const atLast = setTimeout(() => child.kill("SIGKILL"), 8000);
  child.kill();
  await over(child);
  clearTimeout(atLast);
}

try {
  await show();
} finally {
  if (core) await stop(core);
}
if (end === "remove") rmSync(at(), { recursive: true, force: true });
