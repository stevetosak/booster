import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openPage, root, scratchHome, wait } from "./scratch.mjs";

const scratch = process.argv[2] && resolve(process.argv[2]);
if (!scratch) throw new Error("usage, after make build: node frontend/scripts/bring-back-run.mjs <empty folder with a short path>");
const { at, env } = scratchHome(scratch, "back");
const install = (version) => writeFileSync(at("home/harness-version"), version);
install("1.0.0");
const claude = at("bin/claude");
copyFileSync(join(root, "frontend/scripts/stand-in-harness.mjs"), `${claude}.mjs`);
writeFileSync(claude, `#!/bin/sh\nexec -a claude "${at("bin/node")}" --input-type=module -e 'process.argv.splice(1, 0, "${claude}"); await import("${claude}.mjs")' -- "$@"\n`);
chmodSync(claude, 0o755);

const harbour = at("home/code/harbour");
const cartDir = `${harbour}.cart`;
mkdirSync(harbour);
const git = (...args) => execFileSync("git", args, { cwd: harbour, env });
git("init", "-q");
git("commit", "-q", "--allow-empty", "-m", "first");
git("remote", "add", "origin", "https://github.com/acme/harbour.git");
git("worktree", "add", "-q", "-b", "feat/cart", cartDir);

const now = new Date().toISOString();
const task = { id: "feat-cart", goal: "Paint the cart red", doneWhen: "The cart is red.", status: "open", branch: "feat/cart", started: now.slice(0, 10), record: at("home/cart.md"), updated: now };
const answers = {
  "agents list": { agents: [{ name: "harbour", store: "github.com/acme/harbour", repositories: ["github.com/acme/harbour"], systems: [] }] },
  "agents request list": { requests: [] },
  "planner task list": { tasks: [task] },
  "planner plan list": { plans: [] },
  "defer list": { items: [] },
};
const cases = Object.entries(answers).map(([command, answer], i) => {
  writeFileSync(at(`home/kalfa-${i}.json`), JSON.stringify({ schema: 1, problems: [], ...answer }));
  return `"${command}"*) cat "${at(`home/kalfa-${i}.json`)}";;`;
});
writeFileSync(at("bin/kalfa"), `#!/bin/sh\ncase "$*" in\n*nudge*) ;;\n${cases.join("\n")}\n--version) echo 1.0.0;;\n*) exit 1;;\nesac\n`);
chmodSync(at("bin/kalfa"), 0o755);

const { base, send, evaluate, shot, until, click, key, says, isTrue, run } = await openPage({ at, env });
const api = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${text}`);
  return text && JSON.parse(text);
};
const one = async (id) => (await api("GET", "/api/sessions")).find((s) => s.id === id);
async function comes(what, holds, limit = 10_000) {
  for (const end = Date.now() + limit; Date.now() < end; await wait(100)) if (await holds().catch(() => false)) return;
  await shot("failed");
  throw new Error(`not seen in ${limit / 1000} s: ${what}`);
}
const screen = (id) =>
  new Promise((done, fail) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/api/sessions/${id}/attach?token=x`);
    ws.binaryType = "arraybuffer";
    ws.onmessage = ({ data }) => typeof data !== "string" && (done(new TextDecoder().decode(data)), ws.close());
    ws.onerror = () => fail(new Error(`no screen of ${id}`));
  });
async function start(name, dir, spec, prompt) {
  const { id } = await api("POST", "/api/sessions", { kind: "claude", dir, size: { cols: 100, rows: 20 }, ...spec });
  await api("POST", `/api/sessions/${id}/name`, { name });
  await comes(`${name} idle`, async () => (await one(id)).status.state === "idle");
  await api("POST", `/api/sessions/${id}/prompt`, { text: prompt, submit: true, whenIdle: true });
  await comes(`${name} has “${prompt}”`, async () => (await screen(id)).includes(`you: ${prompt}`));
  return one(id);
}
const show = async (s) => {
  await api("POST", `/api/sessions/${s.id}/show`);
  await until(`${s.name} on the screen`, says(s.name, ".session-bar"));
  await wait(300);
};
const ctrlC = async () => {
  const c = { key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: 2 };
  for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, ...c });
  await wait(150);
};
const type = async (text) => {
  await send("Input.insertText", { text });
  await wait(150);
  await key("Enter");
};
const goesOn = (s) => async () => {
  const got = await one(s.id);
  return !got.stopped && got.status.state === "idle" && (await screen(s.id)).includes("resumed");
};
const same = async (s) => {
  const of = ({ id, agent, name, dir, kalfaAgent, kalfaRole, startedBy, started }) => JSON.stringify({ id, agent, name, dir, kalfaAgent, kalfaRole, startedBy, started });
  return of(await one(s.id)) === of(s);
};
const rows = () => evaluate(`[...document.querySelectorAll(".atree :is(.gname, .gtopic, .gr .name)")].map((e) => e.textContent).join(" | ")`);
const strip = ".ended-strip";
const openPast = async (s) => {
  if (await evaluate(`!!document.querySelector('[title^="Show the recent past sessions"]')`)) await evaluate(`document.querySelector('[title^="Show the recent past sessions"]').click()`);
  await until(`the past row of ${s.name}`, `!!document.querySelector('[data-card="p:${s.id}"]')`);
  await evaluate(`document.querySelector('[data-card="p:${s.id}"]').click()`);
  await until("its page", says("What it did", ".past-session"));
};

await run(async () => {
  await api("POST", "/api/projects", { dir: harbour, name: "harbour" });
  await api("POST", "/api/setup/end", { how: "away" }).catch(() => {});
  const main = await start("harbour today", harbour, { kalfaAgent: "harbour", kalfaRole: "main" }, "what is there to do");
  const [cart, own] = await Promise.all([
    start("cart", cartDir, { kalfaAgent: "harbour", kalfaRole: "worker", startedBy: main.id }, "paint the cart"),
    start("mine", harbour, { kalfaAgent: "harbour" }, "look at the rope"),
  ]);
  await until("the tree", `document.querySelectorAll(".atree .gr").length === 2`);
  await show(cart);
  const before = await rows();

  await ctrlC();
  isTrue("the first Ctrl+C ends nothing", !(await one(cart.id)).stopped);
  await ctrlC();
  await until("the strip", says("Claude Code ended here at", strip));
  await until("that its Task is open", says("Its Task is still open. The conversation is kept.", strip));
  isTrue("after the second one the session stays on the screen, with what it said last", (await evaluate(says("cart", ".session-bar"))) && (await screen(cart.id)).includes("you: paint the cart"));
  isTrue("its row says that it ended, and its Agent that one waits", (await evaluate(`document.querySelector('[data-card="s:${cart.id}"]').textContent.includes("ended")`)) && (await evaluate(says("1 waits", ".gh"))));
  await shot("1-ended");
  await key("Enter");
  await comes("Enter brings it back", goesOn(cart));
  await until("the strip goes", `!document.querySelector("${strip}")`);
  isTrue("it is the same session, in its conversation and in its place in the tree", (await same(cart)) && (await rows()) === before && (await screen(cart.id)).includes("you: paint the cart"));
  await shot("2-back");

  install("2.0.0-broken");
  await ctrlC();
  await ctrlC();
  await until("the strip again", says("Claude Code ended here at", strip));
  await click("Bring it back", { within: strip });
  await until("why it did not start", says("Claude Code did not start again", strip));
  await shot("3-did-not-start");
  install("2.0.1");
  await click("Bring it back", { within: strip });
  await comes("the button brings it back", goesOn(cart));

  await ctrlC();
  await ctrlC();
  await until("the strip a third time", says("Claude Code ended here at", strip));
  await show(main);
  await shot("4-seen-from-main");
  await show(cart);
  await click("Close it", { within: strip });
  await comes("Close it takes it away", async () => !(await one(cart.id)));

  await openPast(cart);
  await shot("5-past");
  await click("Bring it back", { within: ".past-session" });
  await comes("a past session comes back", goesOn(cart));
  await until("it is on the screen", says("cart", ".session-bar"));
  isTrue("it is the same session as before its end", await same(cart));

  await api("DELETE", `/api/sessions/${cart.id}`);
  git("worktree", "remove", "--force", cartDir);
  await openPast(cart);
  await until("that its checkout is made again", says("booster makes it again from the branch feat/cart", ".past-session"));
  isTrue("a look at it makes nothing", !existsSync(cartDir));
  await shot("6-checkout-gone");
  await click("Bring it back", { within: ".past-session" });
  await comes("it comes back in a new checkout", goesOn(cart));
  await until("it is on the screen, in its Project", `${says("cart", ".session-bar")} && ${says("harbour · feat/cart", ".session-bar")}`);
  isTrue("in the same folder, on the same branch", (await same(cart)) && execFileSync("git", ["branch", "--show-current"], { cwd: cartDir, env, encoding: "utf8" }).trim() === "feat/cart");

  await api("DELETE", `/api/sessions/${cart.id}`);
  git("worktree", "remove", "--force", cartDir);
  git("branch", "-D", "feat/cart");
  await openPast(cart);
  await until("why it cannot come back", says("It cannot come back: its checkout and its branch feat/cart are gone", ".past-session"));
  isTrue("and there is no button", !(await evaluate(says("Bring it back", ".past-session"))));
  const starts = `(document.body.innerText.match(/started a worker in .*/g) ?? []).length`;
  await until("its start in Activity", `${starts} > 0`);
  await wait(500);
  isTrue("its start is once in Activity", (await evaluate(starts)) === 1);
  await shot("7-cannot");
  git("worktree", "add", "-q", "-b", "feat/cart", cartDir);
  for (const dir of readdirSync(at("home/.claude/projects"))) rmSync(at("home/.claude/projects", dir, `${cart.agent}.jsonl`), { force: true });
  await key("Escape");
  await openPast(cart);
  await until("that its conversation is gone", says("It cannot come back: its conversation is gone", ".past-session"));

  await show(own);
  await type("/exit");
  await comes("/exit takes a session of the Operator's own away", async () => !(await one(own.id)));
  await show(main);
  await ctrlC();
  await ctrlC();
  await until("a main session that just began", says("Claude Code ended here at", strip));
  await key("Enter");
  await comes("the main session comes back", goesOn(main));
});
