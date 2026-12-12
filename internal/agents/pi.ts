// booster's pi extension: it reports this session's state, and the files it
// writes, to booster's core.
// booster writes this file and loads it with --extension; edits are lost.
import http from "node:http";
import { homedir } from "node:os";
import { resolve } from "node:path";

const socketPath = process.env.BOOSTER_SOCKET;
const session = process.env.BOOSTER_SESSION_ID;

interface Report {
  event: "started" | "renewed" | "prompted" | "asked" | "answered" | "finished";
  agent?: string;
  detail?: string;
}

// The reports go out one after the other, so the core gets them in order. A
// report that fails is lost: pi must not wait for booster.
let last: Promise<void> = Promise.resolve();

function report(r: Report): void {
  send("agent", r);
}

function send(kind: "agent" | "work", body: object): void {
  last = last.then(() => post(kind, body));
}

function post(kind: string, body: object): Promise<void> {
  return new Promise((done) => {
    const req = http.request(
      { socketPath, method: "POST", path: `/api/sessions/${session}/${kind}`, headers: { "Content-Type": "application/json" }, timeout: 1000 },
      (res) => {
        res.resume();
        res.on("close", done);
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => done());
    req.end(JSON.stringify(body));
  });
}

// absolute is the file that pi's write and edit mean by a path: one that
// starts with "@" is the path after it, and "~" is the home folder.
function absolute(path: string, cwd: string): string {
  const plain = path.replace(/^@/, "");
  return resolve(cwd, plain === "~" || plain.startsWith("~/") ? homedir() + plain.slice(1) : plain);
}

export default function (pi: any) {
  if (!socketPath || !session) return;
  // A session without a terminal (print mode, a subagent's own runtime) is not
  // the one the Operator sees.
  let shown = false;
  // The core reads what pi waits for from its program status (OSC 7501), not
  // from ui_prompt_start: that one also comes for a panel that stays open, and
  // then not for a real prompt. rpiv-ask-user-question's question is not in the
  // status, but it says so here. pi keeps the bus across a reload.
  let stopListening: (() => void) | undefined;
  const listen = () => {
    stopListening?.();
    stopListening = pi.events?.on("rpiv:ask-user:blocked", (data: any) => {
      report(data?.active ? { event: "asked", detail: "question" } : { event: "answered" });
    });
  };

  pi.on("session_start", (event: any, ctx: any) => {
    shown = ctx?.mode === "tui";
    if (!shown) return;
    listen();
    // A reload replaces this extension in the middle of a run.
    const running = event?.reason === "reload" && ctx.isIdle?.() === false;
    report({ event: running ? "renewed" : "started", agent: ctx.sessionManager?.getSessionId?.() });
    if (running) report({ event: "prompted" });
  });
  pi.on("agent_start", () => {
    if (shown) report({ event: "prompted" });
  });
  // agent_end is not the end: pi may retry, compact or go on with a queued
  // message.
  pi.on("agent_settled", (_event: any, ctx: any) => {
    if (shown && ctx?.isIdle?.() !== false) report({ event: "finished" });
  });
  pi.on("tool_result", (event: any, ctx: any) => {
    if (!shown || event?.isError || (event?.toolName !== "write" && event?.toolName !== "edit")) return;
    const path = event.input?.path;
    if (typeof path === "string" && path !== "") send("work", { files: [absolute(path, ctx?.cwd ?? process.cwd())] });
  });
  pi.on("session_shutdown", () => stopListening?.());
}
