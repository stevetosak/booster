import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openPage, root, scratchHome, wait } from "./scratch.mjs";

const [scratch, kalfa] = process.argv.slice(2).map((p) => resolve(p));
if (!scratch || !kalfa) throw new Error("usage, after make build: node frontend/scripts/continue-here-run.mjs <empty folder with a short path> <kalfa.mjs>");
const hub = join(scratch, "hub");
const memory = join(hub, "pier/memory.git");
const cut = join(scratch, "offline");
mkdirSync(join(hub, "pier"), { recursive: true });
for (const folder of [memory, join(hub, "pier/harbor.git")]) execFileSync("git", ["init", "-q", "--bare", "-b", "main", folder]);

/** A machine: a home of its own, with a clone of harbor and kalfa's Shared home over one remote. */
function machine(name) {
  const { at, env } = scratchHome(join(scratch, name), name);
  Object.assign(env, { XDG_DATA_HOME: at("data"), TMPDIR: at("tmp") }); // a core that is not main syncs only beside a data folder of its own
  for (const dir of ["tmp", "somewhere", "home/.config/kalfa"]) mkdirSync(at(dir), { recursive: true });
  const program = (file, text) => (writeFileSync(at("bin", file), text), chmodSync(at("bin", file), 0o755));
  program("ssh", `#!/bin/sh\nfor last; do :; done\n[ -e '${cut}' ] && { echo "ssh: connect to host github.com port 22: Network is unreachable" >&2; exit 255; }\nPATH="$(git --exec-path):$PATH"\ncd '${hub}' && eval "$last"\n`);
  program("claude", `#!/bin/bash\nexec -a claude "${at("bin/node")}" --input-type=module -e 'process.argv.splice(1, 0, "claude"); await import("${at("bin/claude")}.mjs")' -- "$@"\n`);
  copyFileSync(join(root, "frontend/scripts/stand-in-harness.mjs"), at("bin/claude.mjs"));
  writeFileSync(at("home/harness-version"), "1.0.0");
  symlinkSync(kalfa, at("bin/kalfa"));
  writeFileSync(at("home/.config/kalfa/config.yaml"), `schema: 1\nmachine: ${name}\nmodules: [planner, agents, sync]\n`);
  const run = (program, args, { cwd = at("somewhere"), as, input } = {}) => {
    const session = as && { BOOSTER_SESSION_ID: as.id, BOOSTER_SOCKET: at(`run/booster-${name}/core.sock`), KALFA_AGENT: "harbor", KALFA_AGENT_ROLE: as.role };
    try {
      return execFileSync(program, args, { cwd, env: { ...env, ...session }, input, encoding: "utf8", stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] }).trim();
    } catch (e) {
      throw new Error(`${name}: ${program} ${args.join(" ")}\n${e.stdout}${e.stderr}`);
    }
  };
  const harbor = at("home/code/harbor");
  const tree = (branch) => at("home/code/harbor.worktrees", branch.replace("/", "-"));
  return { name, at, env, run, harbor, tree, git: (dir, ...args) => run("git", args, { cwd: dir }) };
}

const macbook = machine("macbook");
const desk = machine("desk");
const branch = "feat/tide-table";

mkdirSync(macbook.harbor);
macbook.git(macbook.harbor, "init", "-q");
writeFileSync(join(macbook.harbor, "tides.md"), "low\nhigh\n");
writeFileSync(join(macbook.harbor, "hours.md"), "day\nnight\n");
writeFileSync(join(macbook.harbor, ".gitignore"), ".kalfa/\n");
macbook.git(macbook.harbor, "add", ".");
macbook.git(macbook.harbor, "commit", "-qm", "first");
macbook.git(macbook.harbor, "remote", "add", "origin", "git@github.com:pier/harbor.git");
macbook.git(macbook.harbor, "push", "-qu", "origin", "main");
desk.git(desk.at("home/code"), "clone", "-q", "git@github.com:pier/harbor.git");
for (const m of [macbook, desk]) {
  m.run("kalfa", ["sync", "init", "--remote", memory, "--share", "github.com/pier/harbor", "--yes"], { cwd: m.harbor });
  if (m === macbook) m.run("kalfa", ["agents", "add", m.harbor, "--name", "harbor"]);
  if (m === macbook) m.run("kalfa", ["sync", "run", "--json"]);
}
for (const m of [macbook, desk]) symlinkSync(join(root, "bin/booster"), m.at("bin/booster")); // kalfa asks it for the checkouts, so only once a core runs

for (const m of [macbook, desk]) {
  m.page = await openPage({ at: m.at, env: m.env, args: ["-syncs"] });
  m.api = (path, more) => fetch(`${m.page.base}/api/${path}`, more).then((r) => r.json());
  m.sessions = () => m.api("sessions");
  m.starts = (role) => ({ role, id: m.run("booster", ["new", "-kind", "claude", "-dir", m.harbor, "-agent", "harbor", "-role", role]).split(/\s/).at(-1) });
  m.edit = (file, text) => writeFileSync(join(m.tree(branch), file), text);
  m.section = (title, next, as) => m.run("kalfa", ["planner", "section", "close", title, "--task", "feat-tide-table"], { cwd: m.tree(branch), as, input: `**Done:** ${title}.\n\n**Found:** none\n\n**Decisions:** none\n\n**Remember:** none\n\n**Next:** ${next}\n` });
  /** What the core does by itself after some time. A Section close starts a sync of its own, and one that runs already takes this one's place. */
  m.sync = () =>
    eventually(`${m.name} is in step`, () => {
      const { state, busy } = JSON.parse(m.run("kalfa", ["sync", "run", "--json", "--code"]));
      return state === "in-step" && !busy;
    });
  m.works = async () => (await m.api("elsewhere?refresh=1")).works;
}
async function eventually(what, asks, limit = 20_000) {
  for (const end = Date.now() + limit; ; await wait(200)) {
    const got = await asks();
    if (got) return got;
    if (Date.now() > end) throw new Error(`not so in ${limit / 1000} s: ${what}`);
  }
}
const idle = (m, id) => eventually(`${m.name}'s session ${id} is idle`, async () => (await m.sessions()).find((s) => s.id === id)?.status?.state === "idle");
const list = ".work-list";
/** Opens the list from Search Everywhere. */
async function open({ page: { click, until, key, says, send } }) {
  await click("Search Everywhere");
  await until("the search", `!!document.querySelector(".search-face input")`);
  await send("Input.insertText", { text: "continue here" });
  await until("the action", says("Continue here with the work", ".search-face"));
  await key("Enter");
  await until("the list", `!!document.querySelector("${list}")`);
}

const { isTrue } = desk.page;
const read = (m, file) => readFileSync(join(m.tree(branch), file), "utf8");
/** What the stand-ins of a machine were told, all of them. */
const told = (m) => readdirSync(m.at("home/conversations")).map((f) => readFileSync(m.at("home/conversations", f), "utf8")).join("");
/** Clicks the button of the list, and gives how long the core took. */
async function goesOn(m, text = "Continue here") {
  const from = Date.now();
  await m.page.click(text, { within: list });
  await eventually(`the click on ${m.name} has its end`, async () => (await m.api("elsewhere")).clicks.every((c) => c.came || c.refused), 60_000);
  return `${((Date.now() - from) / 1000).toFixed(1)} s`;
}
/** The Operator comes to the window, and the core syncs then, once its last run is 20 s old. */
const comesBack = (m, what, shows) => eventually(what, () => m.page.evaluate(`window.dispatchEvent(new Event("focus")), ${shows}`), 40_000);
async function onScreen(m, name) {
  const row = `[...document.querySelectorAll(".atree .gr")].find((e) => e.innerText.includes(${JSON.stringify(name)}))`;
  await m.page.until(`the row ${name} on ${m.name}`, `!!${row}`);
  await m.page.evaluate(`${row}.click()`);
}

async function trial() {
  for (const m of [macbook, desk]) {
    m.run("booster", ["project", "add", "-name", "harbor", m.harbor]);
    await m.page.send("Page.reload"); // past the setup of a first start
    await m.page.until("the Agent harbor", m.page.says("harbor", ".atree"));
  }
  const main = macbook.starts("main");
  await idle(macbook, main.id);
  await idle(desk, desk.starts("main").id);
  macbook.run("kalfa", ["agents", "worker", "--branch", branch, "A tide table that fits a phone", "--done-when", "The table fits a phone."], { cwd: macbook.harbor, as: main });
  const worker = await eventually("the worker on macbook", async () => (await macbook.sessions()).find((s) => s.kalfaRole === "worker"));
  await idle(macbook, worker.id);
  macbook.edit("table.md", "the table\n");
  const commits = (m, message, ...files) => (m.git(m.tree(branch), "add", ...files), m.git(m.tree(branch), "commit", "-qm", message));
  commits(macbook, "The table", "table.md");
  macbook.git(macbook.tree(branch), "push", "-qu", "origin", branch); // so the code needs origin too
  macbook.edit("now.md", "the hour of now\n");
  commits(macbook, "The hour of now", "now.md");
  macbook.edit("tides.md", "low, edited\nhigh\n");
  macbook.edit("mine.txt", "a word to myself\n");
  macbook.section("The table", "The hour of now stays in view", { id: worker.id, role: "worker" });
  await macbook.sync();
  await desk.sync();
  await eventually("the work in desk's list", async () => (await desk.works()).length === 1);

  // Without the network the click is refused, and the same click goes on once it is there again.
  await open(desk);
  for (const text of ["macbook", "Next: The hour of now stays in view", "1 commit and 1 changed file come", "1 file that git does not track stays on macbook"]) isTrue(`the list says: ${text}`, await desk.page.until(text, desk.page.says(text, list)));
  await desk.page.shot("1-list");
  writeFileSync(cut, "");
  let took = await goesOn(desk);
  await desk.page.until("the reason", `!!document.querySelector("${list} .facts .no")`);
  isTrue(`without the network it is refused, in ${took}: ${await desk.page.evaluate(`document.querySelector("${list} .facts .no").innerText`)}`, (await desk.api("elsewhere")).clicks.at(-1).refused.reason === "offline");
  isTrue("nothing is here yet", !existsSync(desk.tree(branch)));
  await desk.page.shot("2-refused");
  rmSync(cut);
  took = await goesOn(desk);
  await desk.page.until("the word", desk.page.says("goes on here", ".over-word"));
  await desk.page.shot("3-came");
  const { came } = (await desk.api("elsewhere")).clicks.at(-1);
  isTrue(`the same click started a session, in ${took}`, came.how === "started" && (await desk.sessions()).some((s) => s.id === came.session.id && s.kalfaRole === "worker"));
  isTrue("the commits and the edits are here, and what git does not know is not", read(desk, "table.md") === "the table\n" && existsSync(join(desk.tree(branch), "now.md")) && read(desk, "tides.md").includes("edited") && !existsSync(join(desk.tree(branch), "mine.txt")));
  await eventually("the new session has its prompt", () => told(desk).includes("goes on with Task feat-tide-table"));
  isTrue("the new session has its prompt, and nothing is in the list any more", (await desk.works()).length === 0);
  await desk.page.until("its row", desk.page.says("Tide table", ".atree"));
  await wait(6500); // the word goes by itself
  await desk.page.shot("4-row");

  // The session on macbook keeps its row, and says where its work is.
  await idle(desk, came.session.id);
  desk.edit("hours.md", "day\nnight, in the dark\n");
  commits(desk, "The hours", "hours.md");
  desk.section("The hours", "The last tide of a day", { id: came.session.id, role: "worker" });
  await desk.sync();
  await onScreen(macbook, "Tide table");
  await comesBack(macbook, "the strip on macbook", `!!document.querySelector(".moved-strip")`);
  isTrue(`the session on macbook says: ${await macbook.page.evaluate(`document.querySelector(".moved-strip .says").innerText.replace("\\n", ". ")`)}`, await macbook.page.evaluate(macbook.page.says("on desk", ".atree")));
  await macbook.page.shot("5-moved");

  // While it asks, the button leads to it; after the answer the same click goes on in it.
  macbook.run("booster", ["prompt", "-now", worker.id, "ask"]);
  await eventually("it asks", async () => (await macbook.sessions()).find((s) => s.id === worker.id).status.state === "waiting");
  await macbook.page.click("Continue here", { within: ".moved-strip" });
  await macbook.page.until("the button leads to it", macbook.page.says("Go to it", list));
  await macbook.page.shot("6-asks");
  await macbook.page.click("Go to it", { within: list });
  await macbook.page.until("the session is on the screen", `!document.querySelector("${list}") && document.activeElement?.closest(".term, .xterm") !== null`);
  await macbook.page.key("Enter");
  await idle(macbook, worker.id);
  await macbook.page.click("Continue here", { within: ".moved-strip" });
  await macbook.page.until("the button goes on", macbook.page.says("Continue here", `${list} .act.first`));
  took = await goesOn(macbook);
  await macbook.page.until("the word", macbook.page.says("goes on here", ".over-word"));
  await macbook.page.shot("7-went-on");
  const back = (await macbook.api("elsewhere")).clicks.at(-1).came;
  isTrue(`the open session of before went on, in ${took}`, back.how === "went-on" && back.session.id === worker.id && (await macbook.sessions()).length === 2);
  isTrue("what desk made is here, and the file that git does not know is still here", read(macbook, "hours.md").includes("in the dark") && read(macbook, "mine.txt") === "a word to myself\n");
  await eventually("it has the prompt", () => told(macbook).includes("is back in this session"));
  await macbook.page.until("the strip is gone", `!document.querySelector(".moved-strip")`);

  // Changes of its own in the checkout here are never lost: the click is refused.
  await idle(macbook, worker.id);
  macbook.edit("tides.md", "low\nhigh, edited\n");
  macbook.section("The tides", "The night", { id: worker.id, role: "worker" });
  await macbook.sync();
  desk.edit("table.md", "a table of desk's own\n");
  await desk.sync();
  await eventually("the work in desk's list again", async () => (await desk.works()).length === 1);
  await open(desk);
  took = await goesOn(desk);
  await desk.page.until("the reason", `!!document.querySelector("${list} .facts .no")`);
  isTrue(`changes of its own here refuse it, in ${took}: ${await desk.page.evaluate(`document.querySelector("${list} .facts .no").innerText`)}`, (await desk.api("elsewhere")).clicks.at(-1).refused.reason === "changes-here");
  isTrue("and they are still here", read(desk, "table.md") === "a table of desk's own\n");
  await desk.page.shot("8-changes-here");
}
await desk.page.run(() => macbook.page.run(trial));
