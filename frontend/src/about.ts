/**
 * What the box on a row says of it: what the work is for, and where it stands. A
 * small model wrote both for a session (Brief in core.ts). Where it wrote none,
 * or the session went on since, the words are those of kalfa and of the agent
 * itself. No DOM, no React.
 */

import { oneLine } from "./cards";
import type { Brief, FinishedSession, PastSession, Project, Session, ToolNow, TreeAgent, TreeTask, TreeThread } from "./core";
import { questionIn, sessionState, shownOf, tabTitle } from "./model";
import { lastSection, plural } from "./overview";
import { cameOf } from "./past";
import { ageOf, footOf, isHeld, repositoryName, threadText, toolText, type NoMain, type TreeRow } from "./tree";
import type { CardOf } from "./treeCards";
import { heldOf } from "./waiting";

export interface About {
  task: string;
  status: string;
  /** An agent's state, or that its work is finished, or that no session runs. */
  state: ReturnType<typeof sessionState> | "finished" | "off";
  /** Since when it stands so: "8 h", "5 min ago"; "" for a moment, and where nothing says it. */
  age: string;
}

export function aboutOf({ agent, none, thread, row, past, project, starts }: CardOf, home: string, now: Date): About {
  if (past) return ofPast(past, now);
  if (project) return ofProject(project, !!starts);
  if (thread && (!row || isHeld(thread))) return ofThread(thread, now);
  if (row?.finished) return ofFinished(row.finished, row.node.task, now);
  if (row) return ofSession(row, thread?.summary, home, now);
  return ofAgent(agent!, none!);
}

function ofSession({ session: s, node, moved }: TreeRow, asked: string | undefined, home: string, now: Date): About {
  const task = s.brief?.task || firstOf(node.task?.goal ?? asked) || tabTitle(s);
  const held = heldOf(s);
  if (held?.yours) return { task, status: held.text, state: "waiting", age: "" };
  const [since, state] = [shownOf(s)?.since ?? "", sessionState(s)];
  if (moved && state === "idle") return { task, status: `${moved.to} has its work now`, state, age: moved.since ? ago(moved.since, now) : "" };
  const isOld = state === "working" && !wordsSince(s.brief, now.getTime() - 10 * minute); // much happens in a long turn
  const age = since ? ageOf(since, now) : "";
  return { task, status: (!isOld && wordsSince(s.brief, Date.parse(since))) || ownWords(s, node.task, home), state, age: age === "now" ? "" : age };
}

/** The words on where it stands, unless they were written before a time, in ms: the session went on since. */
const wordsSince = (b: Brief | undefined, since: number) => (b?.status && !(Date.parse(b.at) < since) ? b.status : "");

const minute = 60_000;

/** What the agent asks or does, as its program tells it, and at rest what it did last. */
function ownWords(s: Session, task: TreeTask | undefined, home: string): string {
  const shown = shownOf(s);
  const asks = questionIn(s) ?? (s.tool?.name === "AskUserQuestion" ? s.tool.detail : undefined);
  if (asks) return cut(oneLine(asks));
  const does = s.tool && useOf(s.tool, s.worktree ?? s.dir, home);
  switch (sessionState(s)) {
    case "waiting":
      if (does && shown?.detail === s.tool?.name) return `Asks for your yes to ${does}`;
      return shown?.detail ? `Waits for you: ${shown.detail}` : "Waits for you";
    case "background":
      return `Its turn has ended; ${plural(shown?.background ?? 1, "task runs", "tasks run")} on in the background`;
    case "working":
      return does ? capital(does.replace(/^\w+/, (verb) => `${verb}${verb.endsWith("ch") ? "es" : "s"}`)) : "Works";
    case "idle": {
      if (s.brief) return "Its turn has ended"; // new words are on their way
      const done = task && lastSection(task);
      return done ? `Last done: ${done}` : "Nothing runs in it now";
    }
    default:
      return shown ? "Starts" : "Nothing reported yet";
  }
}

const uses: Record<string, string> = { Bash: "run", Read: "read", Edit: "edit", Write: "write", Grep: "search for", Glob: "look for", WebFetch: "read", WebSearch: "search the web for", Agent: "give work to a subagent:" };

/** The use of a tool, as it ends the words "it wants to": "run make check". */
function useOf(tool: ToolNow, dir: string, home: string): string {
  const { words, code, text } = toolText(tool, dir, home);
  const on = code ?? text;
  return cut(uses[tool.name] && on ? `${uses[tool.name]} ${on}` : ["use", words, on].filter(Boolean).join(" "));
}

function ofFinished(f: FinishedSession, task: TreeTask | undefined, now: Date): About {
  return { task: f.brief?.task || firstOf(task?.goal) || f.finished.task, status: lastWords(f.brief, f.ended) || capital(firstOf(f.finished.text)), state: "finished", age: ago(f.ended, now) };
}

function ofPast(s: PastSession, now: Date): About {
  const status = lastWords(s.brief, s.ended) || firstOf(cameOf(s)) || s.brief?.status || "nothing says what came of it";
  return { task: s.brief?.task || firstOf(s.task?.goal ?? s.thread?.summary) || s.label, status: capital(status), state: s.verdict === "holds" ? "finished" : "off", age: ago(s.ended, now) };
}

/** A session ends some moments after its last turn, and what was written before that turn does not know what came of the work. */
const lastWords = (b: Brief | undefined, ended: string) => wordsSince(b, Date.parse(ended) - minute);

const ofThread = (t: TreeThread, now: Date): About => ({ task: firstOf(t.summary), status: capital(threadText(t, now)), state: isHeld(t) ? "waiting" : "off", age: "" });

function ofAgent(agent: TreeAgent, none: NoMain): About {
  const { named, more } = footOf(agent.repositories, false);
  const names = named.map((r) => (r.key === agent.store ? "its own repository" : repositoryName(r)));
  if (more > 0) names.push(`${more} more`);
  const last = names.pop();
  const keeps = names.length > 0 ? `${names.join(", ")} and ${last}` : (last ?? "no repository yet");
  return { task: `${agent.name} keeps ${keeps}`, status: capital([none.says, none.click].filter(Boolean).join("; ")), state: "off", age: "" };
}

const ofProject = (p: Project, starts: boolean): About => ({
  task: `${p.name} is a Project that no Agent keeps`,
  status: starts ? "No session runs; a click starts one" : "Its sessions work without an Agent",
  state: "off",
  age: "",
});

function ago(iso: string, now: Date): string {
  const age = ageOf(iso, now);
  return age === "now" ? "just now" : age && `${age} ago`;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The first sentence of a text. A dot before a small letter ends none ("e.g. a map"). */
export function firstOf(text = ""): string {
  const line = oneLine(text);
  return cut((/^.+?[.!?](?=\s+[^\s\p{Ll}])/u.exec(line)?.[0] ?? line).replace(/\.$/, ""));
}

/** How many characters of a sentence the box has room for: three lines. */
const room = 90;

/** As many words as there is room for. */
const cut = (text: string) => (text.length <= room ? text : `${text.slice(0, room).replace(/\W+\w*$/, "")}…`);
