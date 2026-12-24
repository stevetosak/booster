import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openPageWithKalfa } from "./scratch-kalfa.mjs";
import { root, wait } from "./scratch.mjs";

const [scratch, kalfa] = process.argv.slice(2).map((p) => resolve(p));
if (!scratch || !kalfa) throw new Error("usage, after make build: node frontend/scripts/new-agent-github-run.mjs <empty folder with a short path> <kalfa.mjs>");
const mood = (of, says) => writeFileSync(join(scratch, "bin", `${of}-mood`), says);
const { at, git, base, send, evaluate, shot, until, click, key, says, isTrue, agentsNow, onSocket, run } = await openPageWithKalfa(scratch, kalfa, "hub", ({ at, git }) => {
  for (const name of ["gh", "ssh"]) {
    copyFileSync(join(root, "internal/github/testdata", `${name}-stand-in.sh`), at("bin", name));
    chmodSync(at("bin", name), 0o755);
  }
  const make = (dir, files) => {
    mkdirSync(dir, { recursive: true });
    git(dir, "init", "-q");
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "first");
  };
  make(at("home/code/harbour"), { "log.md": "one\n" });
  make(at("home/code/reef"), { "map.md": "one\n", ".env": "TOKEN=1\n" });
  git(at("home/code/reef"), "branch", "trial");
  writeFileSync(at("home/code/reef/map.md"), "two\n");
  mkdirSync(at("bin/hub/sailor"), { recursive: true });
  for (const name of ["lighthouse", "buoy"]) {
    make(at("made", name), { "README.md": `the ${name}\n`, "AGENTS.md": "rules\n", "CLAUDE.md": "more rules\n" });
    git(at("made", name), "clone", "-q", "--bare", ".", at("bin/hub/sailor", `${name}.git`));
  }
  writeFileSync(at("bin/hub/sailor/buoy.git/public"), "");
});
const dialog = ".new-agent";
const type = async (selector, text) => {
  await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(`${dialog} ${selector}`)}); e.focus(); e.select(); })()`);
  await send("Input.insertText", { text });
};
const planned = (text) => until(`the plan says ${text}`, `${says(text, dialog)} && document.querySelector("${dialog} [role=status]").ariaBusy === "false" && !document.querySelector("${dialog} .stale")`);
const has = (text) => evaluate(says(text, dialog));
const open = async () => {
  await click("New Agent");
  await until("the dialog", `!!document.querySelector("${dialog}")`);
};
const onScreen = (name) => until(`${name} on the screen`, `!!document.querySelector('[aria-label="The Agent ${name}"] .gh.here') && !document.querySelector("${dialog}")`, 30_000);
const hub = (name, ...args) => String(git(at("bin/hub/sailor", `${name}.git`), ...args)).trim();
const created = () => readFileSync(at("bin/gh.log"), "utf8").split("\n").filter((l) => l.startsWith("repo create")).length;
const isOn = () => evaluate(`document.querySelector("${dialog} [role=switch]")?.ariaChecked`);

await run(async () => {
  await fetch(`${base}/api/projects`, { method: "POST", body: JSON.stringify({ dir: at("home/code/harbour") }) });
  await send("Page.reload");
  await until("the Project harbour", says("harbour", ".atree"));

  await open();
  await type("input[name=folder]", "~/code/pier");
  await planned("Makes the private repository sailor/pier on GitHub");
  await type("textarea", "Keeps the log of my sailing trips.");
  await shot("1-new-folder");
  isTrue("the switch is on, with the owner beside the name", (await isOn()) === "true" && (await has("sailor /")) && (await evaluate(`document.querySelector("${dialog} [name=repository]").value`)) === "pier");
  isTrue("the Agent gets the key of GitHub, and nothing is made before the yes", (await has("for github.com/sailor/pier")) && created() === 0 && !existsSync(at("home/code/pier")));
  await evaluate(`document.querySelector("${dialog} [role=switch]").click()`);
  await planned("for local/pier");
  isTrue("with the switch off there is no step of GitHub", !(await has("on GitHub, ")) && (await isOn()) === "false");
  await evaluate(`document.querySelector("${dialog} [role=switch]").click()`);
  await planned("for github.com/sailor/pier");
  await type("[name=repository]", "lighthouse");
  await planned("sailor/lighthouse is on GitHub already");
  isTrue("a name that is taken has no yes", await evaluate(`document.querySelector("${dialog} .act.first").disabled`));
  await shot("2-name-taken");
  await type("[name=repository]", "pier-log");
  await planned("Makes the private repository sailor/pier-log on GitHub");
  await send("Emulation.setDeviceMetricsOverride", { width: 640, height: 760, deviceScaleFactor: 1, mobile: false });
  await wait(300);
  await shot("1-new-folder-narrow");
  await send("Emulation.clearDeviceMetricsOverride");
  await click("Make the Agent");
  await onScreen("pier-log");
  isTrue(`the setup is on GitHub: ${hub("pier-log", "log", "--format=%s", "main")}`, hub("pier-log", "log", "--format=%s", "main") === "Set up kalfa" && created() === 1);
  isTrue(`kalfa has the Agent by its key: ${agentsNow()}`, agentsNow().join() === "pier-log github.com/sailor/pier-log");

  await open();
  await type("input[name=folder]", "~/code/reef");
  await planned("for local/reef");
  isTrue("a history with the name of a secret turns the switch off at first, and says why", (await isOn()) === "false" && (await has("can hold a secret: .env.")));
  await shot("3-secret-off");
  await evaluate(`document.querySelector("${dialog} [role=switch]").click()`);
  await planned("its one commit and that of the setup");
  isTrue("turned on, the push names the file and what stays", (await has("Look at these first")) && (await has("Stays here: the branch trial and 1 file with changes that are not committed")));
  await shot("4-secret-on");
  mood("ssh", "denied");
  await click("Make the Agent");
  await until("the push that stopped", `${says("Permission denied (publickey)", `${dialog} .failed`)} && ${says("Try again", dialog)}`, 30_000);
  await shot("5-push-failed");
  isTrue("the repository stays, and there is no Agent yet", created() === 2 && existsSync(at("bin/hub/sailor/reef.git")) && agentsNow().length === 1);
  mood("ssh", "");
  await click("Try again");
  await onScreen("reef");
  isTrue("the second try pushes to the same repository, the one branch alone", created() === 2 && hub("reef", "for-each-ref", "--format=%(refname)") === "refs/heads/main" && hub("reef", "rev-list", "--count", "main") === "2");

  await open();
  await click("From GitHub");
  await until("the field", `!!document.querySelector("${dialog} [name=from]")`);
  await evaluate(`document.querySelector("${dialog} [name=from]").focus()`);
  await until("the repositories", `document.querySelectorAll("${dialog} .folder-rows .row").length === 4`);
  isTrue("one that is here says where", await has("here as ~/code/reef"));
  await send("Input.insertText", { text: "light" });
  await until("the one that fits", `document.querySelectorAll("${dialog} .folder-rows .row").length === 1`);
  await key("ArrowDown");
  await planned("Clones sailor/lighthouse, a private repository on GitHub, to ~/code/lighthouse");
  isTrue("kalfa's words are of the files on GitHub", await has("import AGENTS.md at the top of CLAUDE.md"));
  await shot("6-from-github");
  await key("Enter");
  isTrue("Enter goes on to what it is for", await evaluate(`document.activeElement.tagName === "TEXTAREA"`));
  await send("Input.insertText", { text: "Keeps the lamp's timetable." });
  await shot("7-from-github-words");
  mood("ssh", "slow");
  await click("Make the Agent");
  await until("Stop", `[...document.querySelectorAll("${dialog} button")].some((b) => b.innerText === "Stop")`);
  await shot("8-clones");
  await click("Stop", { within: dialog });
  await until("the clone that stopped", `${says("Stopped", `${dialog} .failed`)} && ${says("Try again", dialog)}`);
  isTrue("a clone that is stopped leaves nothing", !existsSync(at("home/code/lighthouse")) && agentsNow().length === 2);
  mood("ssh", "");
  await click("Try again");
  await onScreen("lighthouse");
  isTrue("a clone gets its Agent, and its commit stays here", agentsNow().includes("lighthouse github.com/sailor/lighthouse") && hub("lighthouse", "rev-list", "--count", "main") === "1" && String(git(at("home/code/lighthouse"), "rev-list", "--count", "origin/main..main")).trim() === "1");

  mood("gh", "loggedout");
  await open();
  await type("input[name=folder]", "~/code/shoal");
  await planned("for local/shoal");
  isTrue("without a login it goes on without GitHub, and says how to log in", (await isOn()) === "false" && (await has("gh auth login")) && !(await evaluate(`document.querySelector("${dialog} .act.first").disabled`)));
  await shot("9-no-login");
  isTrue("there is a button to look again", await has("Look for GitHub again"));
  mood("gh", "");
  await evaluate(`window.dispatchEvent(new Event("focus"))`);
  await planned("for github.com/sailor/shoal");
  isTrue("back in the window after the login, GitHub is on", (await isOn()) === "true");
  mood("ssh", "cut");
  await click("Make the Agent");
  await until("the network that went away", says("turn the switch off to go on without GitHub", dialog), 30_000);
  await shot("10-network-gone");
  isTrue("the yes is held, and no Agent is made without its push", (await evaluate(`document.querySelector("${dialog} .act.first").disabled`)) && (await isOn()) === "true" && !agentsNow().join().includes("shoal"));
  mood("gh", "");
  mood("ssh", "");
  await click("Look for GitHub again");
  await planned("Pushes the branch main to it: its one commit");
  await click("Make the Agent");
  await onScreen("shoal");
  isTrue("with the network back, the push comes before the Agent", hub("shoal", "rev-list", "--count", "main") === "1" && agentsNow().includes("shoal github.com/sailor/shoal"));

  isTrue("the ways to stop and to list are 403 on the Unix socket", (await onSocket("DELETE", "/api/agents/making")) === 403 && (await onSocket("GET", "/api/github/repositories")) === 403);
});
