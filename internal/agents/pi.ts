// booster's pi extension: it reports this session's state to booster's core.
// booster writes this file and loads it with --extension; edits are lost.
import http from "node:http";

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
  last = last.then(() => post(r));
}

function post(r: Report): Promise<void> {
  return new Promise((resolve) => {
    const req = http.request(
      { socketPath, method: "POST", path: `/api/sessions/${session}/agent`, headers: { "Content-Type": "application/json" }, timeout: 1000 },
      (res) => {
        res.resume();
        res.on("close", resolve);
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve());
    req.end(JSON.stringify(r));
  });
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
  pi.on("session_shutdown", () => stopListening?.());
}
