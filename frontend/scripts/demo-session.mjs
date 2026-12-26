/** Starts a session of the demonstration: demo.mjs those that are there at first, and a stand-in agent (demo-agent.mjs) a worker of its own. */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { closedFor, talkOf, taskOf } from "./demo-world.mjs";

export const codeOf = (folder, project) => join(folder, "home/code", project);
export const checkoutOf = (folder, { agent, branch }) => (branch ? join(codeOf(folder, `${agent}.worktrees`), branch.replace("/", "-")) : codeOf(folder, agent));

/** Starts it as the session that env names would, gives its stand-in the talk that it shows, and answers with its id. */
export function startSession(folder, session, env) {
  const agent = session.role ? ["-agent", session.agent, "-role", session.role] : [];
  const said = execFileSync(join(folder, "bin/booster"), ["new", "-kind", "claude", "-dir", checkoutOf(folder, session), ...agent], { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  const id = said.trim().split(/\s/).at(-1);
  mkdirSync(join(folder, "talks"), { recursive: true });
  writeFileSync(join(folder, "talks", id), JSON.stringify({ title: session.title, state: session.state, does: session.does, tools: session.tools, later: session.later, lines: talkOf(session) }));
  return id;
}

/** Changes what kalfa says of an Agent's Tasks from now on. */
export function changeTasks(folder, agent, change) {
  const file = join(folder, "kalfa", agent, "planner-task-list.json");
  const answer = JSON.parse(readFileSync(file, "utf8"));
  change(answer.tasks);
  writeFileSync(file, JSON.stringify(answer));
}

/** Starts a worker as `kalfa agents worker` does: with a checkout of its own, and with a Task that kalfa names from then on. An orchestrator has no branch, and its Task names its session. */
export function startWorker(folder, worker, parent, env = process.env) {
  const names = (id) => changeTasks(folder, worker.agent, (tasks) => tasks.push(taskOf({ ...worker, id, parent }, (id) => ({ host: "booster", id }))));
  if (worker.branch) {
    execFileSync("git", ["worktree", "add", "-q", "-b", worker.branch, checkoutOf(folder, worker)], { cwd: codeOf(folder, worker.agent), stdio: "ignore" });
    names();
  }
  const id = startSession(folder, worker, env);
  if (!worker.branch) names(id);
  return id;
}

/** Closes the Task of the worker in that checkout, as `kalfa planner task close` does. */
export function closeTask(folder, checkout) {
  const [, agent, id] = /([^/]+)\.worktrees\/([^/]+)$/.exec(checkout) ?? [];
  if (agent) changeTasks(folder, agent, (tasks) => Object.assign(tasks.find((t) => t.id === id) ?? {}, closedFor(0)));
}
