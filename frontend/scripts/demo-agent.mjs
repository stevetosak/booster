/**
 * Stands in for Claude Code in the demonstration (demo.mjs). It shows the talk that was written for its session, tells
 * booster its state as Claude Code does, and works for some seconds on what is typed. Of itself, or after the words ask,
 * run, start and done, it asks something, wants a yes for a command, starts a worker, or ends its work. Run as claude -p,
 * it says what a session is about.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkoutOf, closeTask, startWorker } from "./demo-session.mjs";
import { aboutOf, workerToCome } from "./demo-world.mjs";
import { wait } from "./scratch.mjs";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("2.1.346 (Claude Code)");
  process.exit();
}
if (args.includes("-p") || args.includes("--print")) {
  const about = readFileSync(0, "utf8");
  if (!about.startsWith('{"name":')) {
    console.error("the stand-in says only what a session is about");
    process.exit(1);
  }
  await wait(about.includes('"present":""') ? 200 : 1800); // the words that are there show for a moment, as with the real one
  console.log(JSON.stringify({ type: "result", subtype: "success", result: JSON.stringify(aboutOf(JSON.parse(about))) }));
  process.exit();
}

const { BOOSTER_SESSION_ID: id, BOOSTER_DEMO: folder } = process.env;
const [GREY, GREEN, BLUE, ORANGE, BOLD, DIM, PLAIN] = ["38;5;244", "32", "34", "38;5;208", "1", "2", "0"].map((code) => `\x1b[${code}m`);
const PROMPT = "\x1b[48;5;237m";
const SPINNER = [..."·✢✳✶✻✽✻✶✳✢"];

const tell = (command, message) => spawnSync(join(folder, "bin/booster"), [command, "claude"], { input: JSON.stringify(message), stdio: ["pipe", "ignore", "ignore"] });
const hook = (name, more = {}) => {
  keepTalk();
  tell("hook", { hook_event_name: name, ...more });
};

/** Writes down what was said as Claude Code does, since booster reads it there. */
function keepTalk() {
  const file = join(process.env.HOME, ".claude/projects/stand-in", `stand-in-${id}.jsonl`);
  const who = { you: "user", say: "assistant" };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, talk.lines.filter((line) => who[line.kind]).map((line) => `${JSON.stringify({ type: who[line.kind], message: { content: [{ type: "text", text: line.text }] } })}\n`).join(""));
}

/** The talk of this session. demo.mjs writes it once booster has named the session, so it can come a moment late, and for a session of the Operator's there is none. */
async function written() {
  const file = join(folder, "talks", id);
  for (let i = 0; !existsSync(file) && i < 40; i++) await wait(50);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { title: "", state: "idle", lines: [{ kind: "say", text: "A stand-in for Claude Code. Type something, and it works on it for some seconds." }] };
}

const talk = { typed: "", choice: 0, since: Date.now() - 72_000, does: "Working", ...(await written()) };
let steps = [];
let round = 0;
/** The first prompt stands after the options, each of which has a value. */
const firstPrompt = args.length % 2 ? args.at(-1) : undefined;
const asked = () => (talk.lines.at(-1)?.kind === "question" ? talk.lines.at(-1) : undefined);
const works = () => talk.state === "working";
const showTitle = () => process.stdout.write(`\x1b]0;${works() ? "⠂" : "✳"} ${talk.title || "Claude Code"}\x07`);

function tellState() {
  hook("SessionStart", { session_id: `stand-in-${id}`, source: "startup" });
  showTitle();
  const soon = Math.floor(Date.now() / 1000);
  tell("statusline", {
    model: { id: "claude-opus-5-6", display_name: "Opus 5.6" },
    effort: { level: "high" },
    context_window: { total_input_tokens: 61_000, context_window_size: 200_000, used_percentage: 31 },
    rate_limits: { five_hour: { used_percentage: 42, resets_at: soon + 7200 }, seven_day: { used_percentage: 61, resets_at: soon + 260_000 } },
  });
  if (!talk.title) return;
  hook("UserPromptSubmit", { prompt: talk.title });
  if (works()) void goThroughTools(talk.tools ?? [["Bash", "npm test"]]);
  else if (talk.state === "waiting") askWith(asked().text.startsWith("Which") ? { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: asked().text }] } } : { tool_name: "Bash", tool_input: { command: "npm install --save-dev vitest" } });
  else if (talk.state === "background") hook("Stop", { last_assistant_message: "The page prints on white.", background_tasks: [{ id: "preview", type: "shell", description: "the preview server", command: "npm run dev" }] });
  else hook("Stop", { last_assistant_message: `${talk.title}: done.` });
}

/** Goes from one tool to the next and thinks between them, until its work ends or the Operator has other work for it. */
async function goThroughTools(tools) {
  const mine = ++round;
  for (let i = 0; works() && round === mine; i++) {
    const [name, on] = tools[i % tools.length];
    const report = { tool_name: name, tool_use_id: `round ${i}`, tool_input: name === "Bash" ? { command: on } : { file_path: join(process.cwd(), on) } };
    hook("PreToolUse", report);
    await wait(3000 + 4000 * Math.random());
    if (works() && round === mine) hook("PostToolUse", report);
    await wait(800 + 1500 * Math.random());
  }
}

/** The tool's report has the text of what it asks. */
function askWith(tool) {
  hook("PreToolUse", { ...tool, tool_use_id: "asks" });
  hook("PermissionRequest", tool);
}

function workOn(prompt) {
  round++;
  talk.lines.push({ kind: "you", text: prompt });
  Object.assign(talk, { title: talk.title || prompt.slice(0, 40), state: "working", does: "Reading the code", since: Date.now() });
  showTitle();
  hook("UserPromptSubmit", { prompt });
  steps.forEach(clearTimeout);
  const later = typedWords[prompt.toLowerCase()];
  if (later) return doLater({ after: 5, ...later });
  steps = [setTimeout(test, 1500), setTimeout(() => finish(), 6000)];
}

function test() {
  talk.does = "Running the tests";
  hook("PreToolUse", { tool_name: "Bash", tool_use_id: "test", tool_input: { command: "npm test" } });
}

/** What it does some seconds from now, whatever the Operator does then. */
function doLater({ after, asks, runs, why, starts, done }) {
  Object.assign(talk, { state: "working", since: Date.now() });
  steps = [setTimeout(() => (done ? close(done) : starts ? startOne() : asks ? ask(asks) : askToRun(runs, why)), after * 1000)];
}

const typedWords = {
  ask: { asks: "Both ways work. Do I take the short one?" },
  run: { runs: "npm install --save-dev playwright", why: "I want to see the page in a browser." },
  start: { starts: true },
  done: { done: "It works, and a test shows it. PR #44 is merged." },
};

function ask(text) {
  talk.lines.push({ kind: "say", text });
  talk.state = "idle";
  showTitle();
  hook("Stop", { last_assistant_message: text });
}

function askToRun(command, why) {
  talk.lines.push({ kind: "say", text: why }, { kind: "tool", name: "Bash", input: command, output: "waits for you" }, { kind: "question", text: "Do you want to proceed?", options: ["Yes", "No, and tell Claude what to do instead"] });
  talk.state = "waiting";
  showTitle();
  askWith({ tool_name: "Bash", tool_input: { command } });
}

/** Starts the next worker of its Agent, under itself. */
function startOne() {
  const agent = /\/home\/code\/([^/]+?)(?:\.worktrees)?(?:\/|$)/.exec(process.cwd())[1];
  const worker = workerToCome(agent, (branch) => existsSync(checkoutOf(folder, { agent, branch })));
  if (!worker) return finish("No work is left to give away.");
  startWorker(folder, worker, id);
  const place = checkoutOf(folder, worker).split("/home/code/")[1];
  talk.lines.push({ kind: "tool", name: "Bash", input: `kalfa agents worker --branch ${worker.branch} "${worker.title}"`, output: `worker started in ${place}` }, { kind: "say", text: `${worker.title} is with a worker now. I tell you when it is done.` });
  talk.state = "idle";
  showTitle();
  hook("Stop", { last_assistant_message: "A worker has it now." });
}

function close(text) {
  closeTask(folder, process.cwd());
  spawnSync(join(folder, "bin/booster"), ["close", "-idle", "-finished", "demo", id, text], { stdio: "ignore" });
  finish(text);
}

function finish(text = "That works now, and a test shows it.") {
  talk.lines.push({ kind: "tool", name: "Bash", input: "npm test", output: "34 passed" }, { kind: "say", text });
  talk.state = "idle";
  showTitle();
  hook("Stop", { last_assistant_message: text });
}

function interrupt() {
  steps.forEach(clearTimeout);
  talk.lines.push({ kind: "note", text: "Interrupted. What should it do instead?" });
  talk.state = "idle";
  showTitle();
}

function enter() {
  const box = asked();
  const prompt = talk.typed.trim() || box?.options[talk.choice];
  if (!prompt) return;
  if (box) talk.lines.pop();
  talk.typed = "";
  workOn(prompt);
}

let pasting = false;
function press(key) {
  const arrow = /^\x1b[[O]([AB])$/.exec(key)?.[1];
  if (key === "\x1b[200~" || key === "\x1b[201~") pasting = key === "\x1b[200~";
  else if (key === "\r" && !pasting) enter();
  else if (key === "\x1b" && works()) interrupt();
  else if (key === "\x7f") talk.typed = talk.typed.slice(0, -1);
  else if (key === "\x03") talk.typed = "";
  else if (arrow && asked()) talk.choice = (talk.choice + (arrow === "B" ? 1 : asked().options.length - 1)) % asked().options.length;
  else if (!key.startsWith("\x1b")) talk.typed += key.replace(/\s/g, " ");
}

function wrap(text, width) {
  const rows = [""];
  for (const word of text.split(" ")) {
    if (rows.at(-1) && rows.at(-1).length + word.length >= width) rows.push(word);
    else rows.push(`${rows.pop()} ${word}`.trimStart());
  }
  return rows;
}

function rowsOf(line, columns) {
  const block = (first, rest, on = "", off = "") => wrap(line.text, Math.max(20, columns - 8)).map((row, i) => `${i ? rest : first}${on}${row}${off}`);
  switch (line.kind) {
    case "you": return block(`${PROMPT}❯ `, `${PROMPT}  `, "", ` ${PLAIN}`);
    case "say": return block("● ", "  ");
    case "item": return block("    ", "       ");
    case "note": return block(`  ${GREY}⎿  `, `     ${GREY}`, "", PLAIN);
    case "tool": return [`${GREEN}●${PLAIN} ${BOLD}${line.name}${PLAIN}(${line.input.slice(0, Math.max(8, columns - 20))})`, `  ${GREY}⎿  ${line.output}${PLAIN}`];
    case "question": return [`${BLUE}${"─".repeat(columns)}${PLAIN}`, ` ${BOLD}${line.text}${PLAIN}`, ...line.options.map((o, i) => ` ${i === talk.choice ? "❯" : " "} ${i + 1}. ${o}`)];
  }
}

function atWork() {
  const seconds = Math.floor((Date.now() - talk.since) / 1000);
  const time = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${ORANGE}${SPINNER[Math.floor(Date.now() / 200) % SPINNER.length]} ${talk.does}…${PLAIN} ${GREY}(${time} · esc to interrupt)${PLAIN}`;
}

/** Draws the whole screen: the end of the talk, and Claude Code's input between its two rules, with the cursor in it. */
function draw() {
  const { columns = 80, rows = 24 } = process.stdout;
  const said = talk.lines.flatMap((line) => [...(line.kind === "item" ? [] : [""]), ...rowsOf(line, columns)]);
  if (works()) said.push("", atWork());
  const rule = `${GREY}${"─".repeat(columns)}${PLAIN}`;
  const box = [rule, `❯ ${talk.typed.slice(4 - columns)}\x1b7`, rule, `  ${DIM}? for shortcuts${PLAIN}`];
  const screen = [...said.slice(-Math.max(1, rows - 5)), "", ...box].join("\x1b[K\r\n");
  process.stdout.write(`\x1b[?2026h\x1b[?25l\x1b[H${screen}\x1b[K\x1b[J\x1b8\x1b[?25h\x1b[?2026l`);
}

process.stdin.setRawMode(true);
process.stdout.write("\x1b[?2004h");
process.stdout.on("resize", draw);
process.stdin.on("data", (data) => {
  for (const key of data.toString().split(/(\x1b(?:\[[0-?]*[ -/]*[@-~]|O.)?|[\r\x03\x7f])/)) if (key) press(key);
  draw();
});
process.stdin.on("end", () => process.exit());
draw();
tellState();
setInterval(() => works() && draw(), 200);
if (firstPrompt) {
  workOn(firstPrompt);
  draw();
} else if (talk.later) {
  while (!existsSync(join(folder, "opened"))) await wait(250);
  doLater(talk.later);
}
