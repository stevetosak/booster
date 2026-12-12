// Writes real-data.local.js, the Operator's own Board for board-overview.html: node real-data.mjs
// It asks the running core and kalfa, and git ignores what it writes, since this repository is public.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";

const json = (command, args, cwd) => JSON.parse(execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));

const fromCore = (path) =>
  new Promise((resolve, reject) => {
    const socketPath = join(process.env.XDG_RUNTIME_DIR, "booster", "core.sock");
    request({ socketPath, path }, (res) => {
      let body = "";
      res.on("data", (part) => (body += part)).on("end", () => (res.statusCode === 200 ? resolve(JSON.parse(body)) : reject(new Error(`${path}: ${res.statusCode}`))));
    }).on("error", reject).end();
  });

const board = json("booster", ["board", "-json"]);
const agentsTree = await fromCore("/api/agents");

// The core's answer has the open Plans only; kalfa names the finished ones too.
for (const project of board.projects) {
  if (project.tasks.length + project.plans.length === 0) continue;
  const { plans } = json("kalfa", ["plan", "list", "--all", "--json"], project.dir);
  project.plans.push(...plans.filter((p) => p.status === "done").map(({ path, title, status, progress }) => ({ path, title, status, progress })));
}

const projectOf = (dir) => board.projects.find((p) => dir === p.dir || dir.startsWith(`${p.dir}/`) || dir.startsWith(`${p.dir}.worktrees/`))?.name;
const sessions = json("booster", ["list", "-json"])
  .filter((s) => s.kind !== "shell")
  .map(({ id, kind, dir, title, name, status }) => ({ id, kind, dir, title: name ?? title, status, project: projectOf(dir) }));
const notes = (await fromCore("/api/notes").catch(() => [])).filter((n) => !n.sent && !n.done);

const real = {
  now: new Date().toISOString(), home: homedir(), board, agentsTree, notes,
  feed: { projects: board.projects.map(({ name, dir }) => ({ name, dir })), sessions },
  fault: { project: board.projects[0].name, text: "docs/plan-dns.md: the page has no status, so the Plan is left out" },
  current: "booster",
};
writeFileSync(join(import.meta.dirname, "real-data.local.js"), `window.BoardReal = ${JSON.stringify(real)};\n`);
console.log(`${board.projects.length} Projects, ${sessions.length} agent sessions`);
