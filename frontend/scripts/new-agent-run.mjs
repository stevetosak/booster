import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { openPageWithKalfa } from "./scratch-kalfa.mjs";
import { wait } from "./scratch.mjs";

const [scratch, kalfa] = process.argv.slice(2).map((p) => resolve(p));
if (!scratch || !kalfa) throw new Error("usage, after make build: node frontend/scripts/new-agent-run.mjs <empty folder with a short path> <kalfa.mjs>");
const { at, git, base, send, evaluate, shot, until, click, key, says, isTrue, agentsNow, onSocket, run } = await openPageWithKalfa(scratch, kalfa, "agent", ({ at, git }) => {
  const claude = readFileSync(at("bin/claude"), "utf8").split("\n");
  claude.splice(2, 0, `printf '%s\\n' "$@" >> '${at("prompts")}'`);
  writeFileSync(at("bin/claude"), claude.join("\n"));
  for (const name of ["harbour", "reef"]) {
    mkdirSync(at("home/code", name));
    git(at("home/code", name), "init", "-q");
    writeFileSync(at("home/code", name, "log.md"), "one\n");
    writeFileSync(at("home/code", name, ".gitignore"), "tmp/\n");
    git(at("home/code", name), "add", ".");
    git(at("home/code", name), "commit", "-q", "-m", "first");
  }
  appendFileSync(at("home/code/reef/log.md"), "two\n");
  appendFileSync(at("home/code/reef/.gitignore"), "mine/\n");
  writeFileSync(at("home/code/reef/.git/hooks/pre-commit"), "#!/bin/sh\necho 'harbour master: no identity for this folder' >&2\nexit 1\n");
  chmodSync(at("home/code/reef/.git/hooks/pre-commit"), 0o755);
});
const dialog = ".new-agent";
const type = async (selector, text) => {
  await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(`${dialog} ${selector}`)}); e.focus(); e.select(); })()`);
  await send("Input.insertText", { text });
};
const planned = (text) => until(`the plan says ${text}`, `${says(text, dialog)} && document.querySelector("${dialog} [role=status]").ariaBusy === "false" && !document.querySelector("${dialog} .stale")`);
const last = (dir) => String(git(at("home/code", dir), "show", "--format=%an: %s", "--name-only", "HEAD")).trim().split("\n").filter(Boolean).join(" ");
const sessions = async () => (await fetch(`${base}/api/sessions`)).json();
const mainOf = async (agent) => (await sessions()).find((s) => s.kalfaAgent === agent && s.kalfaRole === "main");

await run(async () => {
  await fetch(`${base}/api/projects`, { method: "POST", body: JSON.stringify({ dir: at("home/code/harbour") }) });
  await send("Page.reload");
  await until("the window", `!!document.querySelector(".atree")`);
  await until("the Project harbour", says("harbour", ".atree"));
  await click("New Agent");
  await until("the dialog", `!!document.querySelector("${dialog}")`);
  await until("the folders", `document.querySelectorAll("${dialog} .folder-rows .row").length === 2`);
  isTrue("the field starts in the folder of the Projects and has the keys", await evaluate(`document.activeElement.name === "folder" && document.activeElement.value === "~/code/"`));
  await shot("1-first");

  await type("input[name=folder]", "~/code/pier");
  await planned("Makes the folder ~/code/pier");
  await key("Enter");
  isTrue("Enter goes on to what it is for", await evaluate(`document.activeElement.tagName === "TEXTAREA"`));
  await send("Input.insertText", { text: "Keeps the log of my sailing trips, for me and my crew.\nA small web page is enough." });
  await planned("on this machine only");
  await shot("2-new-folder");
  const beside = () => evaluate(`(() => { const [fields, plan] = [...document.querySelector("${dialog}-body").children].map((e) => e.getBoundingClientRect()); return plan.left >= fields.right ? "beside" : plan.top >= fields.bottom ? "below" : "over"; })()`);
  isTrue("the steps stand beside the fields", (await beside()) === "beside");
  isTrue("nothing is written before the yes", !existsSync(at("home/code/pier")) && agentsNow().length === 0);
  for (const theme of ["tosak-dusk", "tosak-contrast"]) {
    await fetch(`${base}/api/settings/theme`, { method: "PUT", body: JSON.stringify(theme) });
    await wait(400);
    await shot(`2-new-folder-${theme}`);
  }
  await fetch(`${base}/api/settings/theme`, { method: "DELETE" });
  await send("Emulation.setDeviceMetricsOverride", { width: 640, height: 700, deviceScaleFactor: 1, mobile: false });
  await wait(300);
  await shot("2-new-folder-narrow");
  isTrue("in a narrow window the steps stand below the fields", (await beside()) === "below");
  await send("Emulation.clearDeviceMetricsOverride");
  for (const [name, answer] of [["Not Good", "A name starts with a letter"], ["pier", "Adds the Agent pier"]]) {
    await type("input[name=name]", name);
    await until(`the answer to the name ${name}`, `${says(answer, dialog)} && document.querySelector("${dialog} .primary").disabled === ${name !== "pier"}`);
  }

  const before = Date.now();
  await click("Make the Agent");
  await until("the main session on the screen", `!!document.querySelector('[aria-label="The Agent pier"] .gh.here')`, 30_000);
  isTrue(`a new folder is an Agent with its main session on the screen, ${Date.now() - before} ms after the yes`, (await mainOf("pier"))?.dir === at("home/code/pier"));
  isTrue(`its first commit has the setup alone, by the identity of the folder: ${last("pier")}`, last("pier") === "Sailor: Set up kalfa .gitignore kalfa.yaml");
  await wait(500);
  isTrue("the first prompt is what the Agent is for", existsSync(at("prompts")) && readFileSync(at("prompts"), "utf8").includes("Keeps the log of my sailing trips, for me and my crew.\nA small web page is enough.\n\nThe repository is new"));
  isTrue("the dialog is closed and kalfa has the Agent", (await evaluate(`!document.querySelector("${dialog}")`)) && agentsNow().join() === "pier local/pier");
  await shot("3-main-session");

  await key("Shift", "ShiftLeft");
  await key("Shift", "ShiftLeft");
  await until("Search Everywhere", `document.activeElement.tagName === "INPUT"`);
  await send("Input.insertText", { text: "New Agent" });
  await until("the command", `document.querySelector('[role=dialog] .row[aria-current="true"]')?.innerText.trim().startsWith("New Agent")`);
  await key("Enter");
  await until("the dialog from Search Everywhere", `!!document.querySelector("${dialog}")`);
  await type("input[name=folder]", "~/code/harbour/inside");
  await planned("is inside the repository ~/code/harbour");
  await shot("4-refused");
  await type("input[name=folder]", "~/code/reef");
  await planned("Commits kalfa.yaml on the branch main, and nothing else");
  await type("textarea", "Keeps the map of the reef.");
  await shot("5-existing");
  await click("Make the Agent");
  await until("the step that stopped", `${says("harbour master: no identity for this folder", `${dialog} .failed`)} && ${says("Try again", dialog)}`, 30_000);
  await shot("6-stopped");
  isTrue("a commit that a check stops leaves no Project and no Agent", agentsNow().length === 1 && !(await (await fetch(`${base}/api/projects`)).json()).projects.some((p) => p.name === "reef"));
  unlinkSync(at("home/code/reef/.git/hooks/pre-commit"));
  await click("Try again");
  await until("reef on the screen", `!!document.querySelector('[aria-label="The Agent reef"] .gh.here')`, 30_000);
  isTrue(`the second try goes on from there: ${last("reef")}`, last("reef") === "Sailor: Set up kalfa kalfa.yaml" && !!(await mainOf("reef")));
  isTrue("the work of the person is as it was, and not committed", String(git(at("home/code/reef"), "status", "--porcelain")) === " M .gitignore\n M log.md\n");
  isTrue("its first prompt came with the second try", readFileSync(at("prompts"), "utf8").includes("Keeps the map of the reef.\n\nRead the repository first."));

  await click("New Agent");
  await until("the dialog", `!!document.querySelector("${dialog}")`);
  await type("input[name=folder]", "~/code/pier");
  await planned("It has the Agent pier");
  await shot("7-has-one");
  await click("Show pier");
  await until("pier on the screen", `!!document.querySelector('[aria-label="The Agent pier"] .gh.here') && !document.querySelector("${dialog}")`);
  isTrue("a repository that has an Agent leads to it, with no second session", (await sessions()).filter((s) => s.kalfaAgent === "pier").length === 1);
  isTrue("POST /api/agents is 403 on the Unix socket", (await onSocket("POST", "/api/agents", { dir: at("home/code/shoal"), shown: [] })) === 403 && !existsSync(at("home/code/shoal")));
});
