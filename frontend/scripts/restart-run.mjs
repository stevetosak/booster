import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openPage, root, scratchHome, wait } from "./scratch.mjs";

const scratch = process.argv[2] && resolve(process.argv[2]);
if (!scratch) throw new Error("usage, after make build: node frontend/scripts/restart-run.mjs <empty folder with a short path>");
const { at, env } = scratchHome(scratch, "restart");
const install = (version) => writeFileSync(at("home/harness-version"), version);
install("1.0.0");
for (const name of ["claude", "pi"]) {
  const program = at("bin", name);
  copyFileSync(join(root, "frontend/scripts/stand-in-harness.mjs"), `${program}.mjs`);
  writeFileSync(program, `#!/bin/bash\nexec -a ${name} "${at("bin/node")}" --input-type=module -e 'process.argv.splice(1, 0, "${program}"); await import("${program}.mjs")' -- "$@"\n`);
  chmodSync(program, 0o755);
}
mkdirSync(at("home/code/harbour"));
const git = (...args) => execFileSync("git", args, { cwd: at("home/code/harbour"), env });
git("init", "-q");
git("commit", "-q", "--allow-empty", "-m", "first");

const { base, send, evaluate, shot, until, click, key, says, isTrue, run } = await openPage({ at, env });
const booster = (...args) => execFileSync(join(root, "bin/booster"), args, { env, encoding: "utf8" });
const api = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path}: ${await res.text()}`);
  return res.json();
};
const list = () => api("GET", "/api/sessions");
const one = async (id) => (await list()).find((s) => s.id === id);
const screen = (id) =>
  new Promise((done, fail) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/api/sessions/${id}/attach?token=x`);
    ws.binaryType = "arraybuffer";
    ws.onmessage = ({ data }) => typeof data !== "string" && (done(new TextDecoder().decode(data)), ws.close());
    ws.onerror = () => fail(new Error(`no screen of ${id}`));
  });
async function comes(what, holds, limit = 15_000) {
  for (const end = Date.now() + limit; Date.now() < end; await wait(100)) if (await holds().catch(() => false)) return;
  throw new Error(`not seen in ${limit / 1000} s: ${what}\n${booster("list")}`);
}
const runs = (s, version) => async () => {
  const text = await screen(s.id);
  return text.includes(`stand-in ${version}`) && (!s.said || text.includes(s.said));
};
const holds = (s, why) => async () => (await one(s.id)).restart === why;
async function start(name, kind, ...prompts) {
  const { id } = await api("POST", "/api/sessions", { kind, dir: at("home/code/harbour"), size: { cols: 100, rows: 20 } });
  await api("POST", `/api/sessions/${id}/name`, { name });
  const s = { id, name, said: "" };
  await comes(`${name} on 1.0.0`, runs(s, "1.0.0"));
  for (const text of prompts) {
    await comes(`${name} idle`, async () => (await one(id)).status.state === "idle");
    await api("POST", `/api/sessions/${id}/prompt`, { text, submit: true, whenIdle: true });
    s.said = `you: ${text}`;
    await comes(`${name} has “${text}”`, runs(s, "1.0.0"));
  }
  return s;
}
async function openRestart() {
  await key("Shift", "ShiftLeft");
  await key("Shift", "ShiftLeft");
  await until("Search Everywhere", `!!document.querySelector("[role=dialog] input")`);
  await send("Input.insertText", { text: "Restart all Agent" });
  await until("the action", says("Restart all Agent sessions", "[role=dialog]"));
  await wait(200);
  await key("Enter");
}

await run(async () => {
  await api("POST", "/api/projects", { dir: at("home/code/harbour"), name: "harbour" });
  const [cart, mole, works, asks, draft, task, wake, fresh] = await Promise.all([
    start("cart", "claude", "remember the anchor"),
    start("mole", "pi", "remember the rope"),
    start("works", "claude", "remember the tide", "work"),
    start("asks", "claude", "remember the chart"),
    start("draft", "claude", "remember the buoy"),
    start("task", "claude", "task"),
    start("wake", "claude", "wake"),
    start("fresh", "claude"),
  ]);
  const shell = await api("POST", "/api/sessions", { kind: "shell", dir: at("home/code/harbour"), size: { cols: 100, rows: 20 }, perCheckout: true });
  await api("POST", `/api/sessions/${draft.id}/prompt`, { text: "half a thought", submit: false });
  await api("POST", `/api/sessions/${works.id}/prompt`, { text: "the next one", submit: true, whenIdle: true });
  await comes("the prompt waits", async () => (await one(works.id)).waiting?.count === 1);
  await api("POST", `/api/sessions/${asks.id}/prompt`, { text: "ask", submit: true, whenIdle: true });
  await comes("the question", async () => (await one(asks.id)).status.state === "waiting");
  const before = await list();
  await wait(1500);

  await api("POST", "/api/setup/end", { how: "away" }).catch(() => {});
  install("2.0.0");
  await openRestart();
  await until("the plan", says("Claude Code 2.0.0 and pi 2.0.0", "[role=dialog]"));
  await until("what holds five of them", says("Later, so that nothing is lost · 5", "[role=dialog]"));
  for (const words of ["works when its turn ends", "asks after your answer", "draft after you send or clear its text", "task after its background tasks", "wake after its planned wakeup", "At once · 3"]) isTrue(`before the yes the window says ${words}`, await evaluate(says(words, "[role=dialog]")));
  await shot("1-question");
  isTrue("nothing restarts before the yes", (await list()).every((s) => !s.restart));
  await click("Restart (Enter)");

  for (const s of [cart, mole, fresh]) await comes(`${s.name} on 2.0.0`, runs(s, "2.0.0"));
  isTrue("the idle ones came back in their conversations on 2.0.0, Claude Code and pi, and the one with no conversation started new", (await screen(cart.id)).includes("2.0.0, resumed") && !(await screen(fresh.id)).includes("resumed"));
  await until("the count at the foot of the left side", says("5 to restart", ".dock"));
  await comes("what holds each", async () => (await Promise.all([holds(works, "turn")(), holds(asks, "question")(), holds(draft, "draft")(), holds(task, "background")(), holds(wake, "wakeup")()])).every(Boolean));
  for (const s of [works, draft, task, wake]) isTrue(`${s.name} runs on on 1.0.0`, await runs(s, "1.0.0")());
  isTrue("the question still stands", (await screen(asks.id)).includes("In the old charts too?"));
  isTrue("the text that is not sent still stands", (await screen(draft.id)).includes("half a thought"));
  await click("5 to restart");
  await until("the sessions that wait", says("5 sessions still wait for the restart", "[role=dialog]"));
  await shot("2-waits");
  await key("Escape");

  writeFileSync(at("home/turn-ends"), "");
  works.said = "you: work";
  await comes("works on 2.0.0 once its turn ended", runs(works, "2.0.0"));
  works.said = "you: the next one";
  await comes("the prompt that waited, given on 2.0.0", runs(works, "2.0.0"));
  isTrue("a turn ran to its end, then its session restarted, and the prompt that waited came after it", (await screen(works.id)).indexOf("you: work") < (await screen(works.id)).indexOf("you: the next one"));

  await click("4 to restart");
  await click("Restart them now");
  for (const s of [asks, draft, task, wake]) await comes(`${s.name} on 2.0.0`, runs(s, "2.0.0"));
  await until("the dialog goes with the last one", `!document.querySelector("[role=dialog]")`);
  isTrue("Restart them now takes the rest", !(await list()).some((s) => s.restart));
  const now = await list();
  isTrue("every session is the same one as before, and the shell was left alone", JSON.stringify(now.map((s) => [s.id, s.name, s.agent, s.started])) === JSON.stringify(before.map((s) => [s.id, s.name, s.agent, s.started])) && !(await screen(shell.id)).includes("started again"));

  install("3.0.0-broken");
  await wait(1500);
  console.log(booster("restart").trim().replace(/^/gm, "     "));
  const down = async () => (await list()).filter((s) => s.status?.detail?.includes("did not start again"));
  await comes("one of each kind is down", async () => (await down()).length === 2 && !(await list()).some((s) => s.restart));
  const claudeDown = (await down()).find((s) => s.kind === "claude");
  isTrue("a harness that does not start takes one session of its kind, and the others run on on 2.0.0", claudeDown.status.detail.includes("6 other sessions was called off") && (await Promise.all([cart, works, asks, draft, task, wake, fresh].filter((s) => s.id !== claudeDown.id).map((s) => runs(s, "2.0.0")()))).every(Boolean));
  await fetch(`${base}/api/sessions/${claudeDown.id}/show`, { method: "POST" });
  await wait(1500);
  await shot("3-down");
  install("3.0.1");
  await key("Enter");
  const back = [cart, works, asks, draft, task, wake, fresh].find((s) => s.id === claudeDown.id);
  await comes("Enter in its terminal brings it back on 3.0.1", runs(back, "3.0.1"));
  await wait(1500);
  await shot("4-back");
  isTrue("Enter in its terminal brings it back in its conversation", (await one(back.id)).status.state === "idle");
});
