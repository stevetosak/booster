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
  prompt?: string;
  text?: string;
}

// What outlives this load of the extension: /new and /reload load it anew.
const kept = globalThis as { boosterLast?: Promise<void>; boosterAside?: string };

function report(r: Report): void {
  send("agent", r);
}

function send(kind: "agent" | "work" | "draft", body: object): void {
  // The reports go out one after the other, so the core gets them in order. A
  // report that fails is lost: pi must not wait for booster.
  kept.boosterLast = (kept.boosterLast ?? Promise.resolve()).then(() => post(kind, body));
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

// The core types no prompt while unsent text stands in the editor, so it must
// know whether one does. With a prompt that cannot wait it sends asideKey
// first: the text leaves the editor, and the Enter of the prompt brings it
// back, also in the conversation that the prompt began.
const asideKey = "\x1b_booster:aside\x1b\\";

// watchEditor follows the editor of a conversation. What it returns tells the
// core when text came into it or left it; without that word the core goes by
// the keys.
function watchEditor(ui: any): (() => void) | undefined {
  if (!ui?.onTerminalInput || !ui.getEditorText) return undefined; // an older pi
  let told: boolean | undefined;
  const tell = () => {
    const draft = ui.getEditorText() !== "";
    if (draft !== told) send("draft", { draft });
    told = draft;
  };
  const giveBack = () => {
    if (!kept.boosterAside || ui.getEditorText() !== "") return;
    ui.setEditorText(kept.boosterAside);
    kept.boosterAside = undefined;
  };
  ui.onTerminalInput((data: string) => {
    if (data === asideKey) {
      kept.boosterAside = ui.getEditorText();
      ui.setEditorText("");
      tell();
      return { consume: true };
    }
    // The editor has the key by then.
    setImmediate(() => {
      try {
        if (data === "\r") giveBack();
        tell();
      } catch {
        // The key ended this conversation, and the next one has its own watch.
      }
    });
    return undefined;
  });
  giveBack();
  tell();
  return tell;
}

// lastText is what the agent wrote last in a run: its question stands there.
function lastText(messages: any): string {
  const last = Array.isArray(messages) ? messages.findLast((m) => m?.role === "assistant") : undefined;
  const parts = Array.isArray(last?.content) ? last.content : [];
  return parts.map((p: any) => (p?.type === "text" ? p.text : "")).join("\n\n").trim();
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
  let tellDraft: (() => void) | undefined;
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
    tellDraft = watchEditor(ctx?.ui);
  });
  // What was typed last, for the run that it begins; a message that joins a run
  // begins none.
  let prompt: string | undefined;
  pi.on("input", (event: any) => {
    const text = event?.source === "interactive" && !event.streamingBehavior ? event.text : undefined;
    prompt = typeof text === "string" && text.length > 4000 ? `${text.slice(0, 2000)} … ${text.slice(-2000)}` : text;
  });
  pi.on("agent_start", () => {
    if (shown) report({ event: "prompted", prompt });
    prompt = undefined;
  });
  // agent_end is not the end: pi may retry, compact or go on with a queued
  // message. It is the one that has the messages.
  let text = "";
  pi.on("agent_end", (event: any) => {
    text = lastText(event?.messages);
  });
  pi.on("agent_settled", (event: any, ctx: any) => {
    if (!shown) return;
    tellDraft?.(); // pi puts back the messages that an Esc kept from it
    if (ctx?.isIdle?.() !== false) report({ event: "finished", text: event?.aborted || !text ? undefined : text });
  });
  pi.on("tool_result", (event: any, ctx: any) => {
    if (!shown || event?.isError || (event?.toolName !== "write" && event?.toolName !== "edit")) return;
    const path = event.input?.path;
    if (typeof path === "string" && path !== "") send("work", { files: [absolute(path, ctx?.cwd ?? process.cwd())] });
  });
  pi.on("session_shutdown", () => stopListening?.());
}
