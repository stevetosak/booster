/** The work of the Operator's other machines, and Continue here: what the list says of each, and what became of a click. No DOM, no React. */

import type { CodeElsewhere, Elsewhere, WorkClick, WorkElsewhere, WorkRefusal } from "./core";
import { firstStep, plural, taskName } from "./overview";
import { ageOf } from "./tree";

/** Names a work: two Projects can have a Task of one name. */
export const workKey = (w: Pick<WorkElsewhere, "project" | "id">): string => `${w.project} ${w.id}`;

/** What is on the other machines, as one text: it changes when work goes there or comes from there. */
export const worksThere = ({ works }: Pick<Elsewhere, "works">): string => works.map(workKey).sort().join("\n");

export const workName = (w: Pick<WorkElsewhere, "id" | "goal">): string => taskName(w);

/** A row of the list. */
export interface WorkRow {
  key: string;
  work: WorkElsewhere;
  /** The parts of an orchestrator that are on another machine too: they stand below it, and go on with it. */
  parts: WorkElsewhere[];
  /** It stands below its orchestrator. */
  isPart: boolean;
}

/** The works in the order of the list, each orchestrator with its parts right below it. */
export function workRows(works: readonly WorkElsewhere[]): WorkRow[] {
  const leads = new Set(works.filter((w) => w.role === "orchestrator").map((w) => w.id));
  const isPart = (w: WorkElsewhere) => w.partOf !== undefined && w.partOf !== w.id && leads.has(w.partOf);
  const row = (work: WorkElsewhere, parts: WorkElsewhere[]): WorkRow => ({ key: workKey(work), work, parts, isPart: isPart(work) });
  return works
    .filter((w) => !isPart(w))
    .flatMap((w) => {
      const parts = w.role === "orchestrator" ? works.filter((p) => isPart(p) && p.partOf === w.id) : [];
      return [row(w, parts), ...parts.map((p) => row(p, []))];
    });
}

/** The machine that the works are on; "" where they are on several. */
export function machineOf(works: readonly WorkElsewhere[]): string {
  const names = new Set(works.map((w) => w.from.machine));
  return names.size === 1 ? [...names][0] : "";
}

/** The reasons that lie with this machine and not with the work. */
const ofThisMachine = ["sync-blocked", "old-kalfa"];

/** Why no work at all can come here now: a reason that all of them have, since this machine takes nothing in. It stands once above the list. */
export function whyNone(works: readonly WorkElsewhere[]): WorkRefusal | null {
  const first = works[0]?.refused;
  return first && ofThisMachine.includes(first.reason) && works.every((w) => w.refused?.reason === first.reason) ? first : null;
}

export const clickOn = (state: Elsewhere, key: string): WorkClick | undefined => state.clicks.find((c) => workKey(c.work) === key);

export const goesOn = (c: WorkClick | undefined): boolean => !!c && !c.came && !c.refused;

/** One line beside the dot: what the Operator has to know before the click. */
export interface Fact {
  kind: "no" | "busy" | "heard" | "code" | "here" | "stays" | "part";
  text: string;
  /** The name of a part, before the text. */
  name?: string;
  /** Whether a session was in work on a part there. */
  works?: boolean;
}

/** What the button does. */
export type Way = "go" | "asks" | "off" | "goes";

export interface Offer {
  name: string;
  /** Under the name: the next step, or what stands in its place. */
  next: string;
  way: Way;
  /** What the button says. */
  yes: string;
  facts: Fact[];
}

const isUnread = (c: CodeElsewhere | undefined) => c?.state === "held" || c?.state === "unknown";

/** "3 commits and 4 changed files"; "" for neither. */
function codeText(list: readonly Pick<CodeElsewhere, "commits" | "edits" | "files">[]): string {
  const commits = list.reduce((n, c) => n + c.commits, 0);
  const edited = list.filter((c) => c.edits);
  const files = edited.reduce((n, c) => n + (c.files ?? 0), 0);
  const known = edited.every((c) => c.files !== undefined);
  return [commits > 0 && plural(commits, "commit", "commits"), edited.length > 0 && (known ? plural(files, "changed file", "changed files") : "changed files")].filter(Boolean).join(" and ");
}

const isOne = (text: string) => text.startsWith("1 ") && !text.includes(" and ");

/** What comes of the code of these works, or why none does; null where none has a branch. */
function codeFact(works: readonly WorkElsewhere[], isRefused: boolean): Fact | null {
  const codes = works.flatMap((w) => w.code ?? []);
  if (codes.length === 0) return null;
  const come = codes.filter((c) => c.state === "comes");
  const text = codeText(come);
  if (text) return { kind: "code", text: `${text} ${isOne(text) ? "comes" : "come"}` };
  const away = codes.find(isUnread);
  if (away) return { kind: "code", text: isRefused || !away.why ? "Its code does not come" : `Its code does not come: ${away.why}` };
  return { kind: "code", text: come.length > 0 ? "Its branch comes, as origin has it" : "No unfinished code is known there" };
}

/** What stays on the other machine: "2 files that git does not track stay on macbook"; "" for nothing. */
function staysText(list: readonly Pick<CodeElsewhere, "untracked" | "leftOut">[], machine: string): string {
  const [untracked, leftOut] = [list.reduce((n, c) => n + c.untracked, 0), list.reduce((n, c) => n + c.leftOut, 0)];
  const parts = [untracked > 0 && `${plural(untracked, "file", "files")} that git does not track`, leftOut > 0 && `${untracked > 0 ? leftOut : plural(leftOut, "file", "files")} that kalfa left out`].filter(Boolean);
  return parts.length === 0 ? "" : `${parts.join(" and ")} ${untracked + leftOut === 1 ? "stays" : "stay"} on ${machine}`;
}

/** "macbook was heard of 4 min ago"; "" where that is not known. */
function heardText({ machine, said, synced }: WorkElsewhere["from"], now: Date): string {
  const age = ageOf(said ?? synced ?? "", now);
  return age && `${machine} was heard of ${age === "now" ? "just now" : `${age} ago`}`;
}

function sessionFact({ from }: WorkElsewhere, now: Date): Fact | null {
  const heard = heardText(from, now);
  const says = (...sentences: string[]) => sentences.filter(Boolean).map((s) => `${s}.`).join(" ");
  if (from.inWork) return { kind: "busy", text: says(heard, "A session was in work on it then", "What it did after that does not come along") };
  const text = says(heard, from.inWork === false ? "No session was in work on it then" : "");
  return text ? { kind: "heard", text } : null;
}

function partFact(part: WorkElsewhere, said: boolean, now: Date, home: string): Fact {
  const name = workName(part);
  if (part.refused && said) return { kind: "part", name, text: reasonOf(part.refused, home) };
  const age = ageOf(part.from.said ?? part.from.synced ?? "", now);
  const then = age === "now" ? " just now" : age && ` ${age} ago`;
  return { kind: "part", name, works: !!part.from.inWork, text: part.from.inWork ? `in work there${then}` : part.from.inWork === false ? "no session then" : "" };
}

/** Why a click is refused, in kalfa's words, as a sentence of its own: they begin small, as after "kalfa:". A name stays as it is, and the home is ~. */
export function reasonOf({ message }: WorkRefusal, home: string): string {
  const says = message.split(`${home}/`).join("~/");
  return /^(?!kalfa|booster)[a-z]+ /.test(says) ? says[0].toUpperCase() + says.slice(1) : says;
}

/** Why no work can come over at all, as one line above the list. */
export const shutWords = (none: WorkRefusal, home: string): string => (none.reason === "old-kalfa" ? "kalfa here is too old, so no work can come over" : reasonOf(none, home));

/** How long the reason of a refused click stands beside the work, in ms: later it says little of now. */
const reasonFor = 10 * 60_000;

/**
 * What stands beside the dot for the chosen work. none is why no work can come
 * now, which stands above the list and not here again. A click that was refused
 * leaves its reason here and the button on, since the same click tries again;
 * and where the code came before the refusal, the list has none any more.
 */
export function offerOf({ work, parts }: Pick<WorkRow, "work" | "parts">, { click, none, now, home }: { click?: WorkClick; none: WorkRefusal | null; now: Date; home: string }): Offer {
  const all = [work, ...parts];
  const no = click && now.getTime() - Date.parse(click.at) < reasonFor ? click.refused : undefined;
  const way: Way = goesOn(click) ? "goes" : none ? "off" : work.refused?.reason === "asks" ? "asks" : work.refused && !no ? "off" : "go";
  const why = way === "goes" || none ? undefined : (work.refused ?? no);
  const came = click?.refused && click.work.code?.state === "comes" && work.code?.state !== "comes" ? codeText([click.work.code]) : "";
  const code: Fact | null = came ? { kind: "here", text: `${came} ${isOne(came) ? "is" : "are"} here already` } : codeFact(all, !!why);
  const stays = why ? "" : staysText(all.flatMap((w) => (w.code?.state === "comes" ? w.code : [])), work.from.machine);
  const session = sessionFact(work, now);
  const facts: (Fact | null)[] = [
    why ? { kind: "no", text: reasonOf(why, home) } : null,
    ...(why || (parts.length > 0 && !work.from.inWork) ? [] : [session]),
    ...parts.map((p) => partFact(p, !none, now, home)),
    code,
    why ? session : null,
    stays ? { kind: "stays", text: stays } : null,
  ];
  return {
    name: workName(work),
    next: way === "asks" ? "Your session here had this work before" : way === "goes" ? "It comes here now, also when you close this" : parts.length > 0 ? (parts.length === 1 ? "Its part goes on here too" : `Its ${parts.length} parts go on here too`) : work.next ? `Next: ${firstStep(work.next)}` : "",
    way,
    yes: way === "asks" ? "Go to it" : parts.length > 0 ? `Continue all ${all.length} here` : "Continue here",
    facts: facts.filter((f) => f !== null),
  };
}

/** What the island says once a click came to its end. */
export interface EndWords {
  title: string;
  text: string;
}

export function cameWords({ work, came }: WorkClick): EndWords {
  const machine = came?.from ?? work.from?.machine ?? "";
  const [text, stays] = came?.code ? [codeText([came.code]), staysText([came.code], machine)] : ["", ""];
  const says = [text && `${text} came`, stays, came?.how === "went-on" && "Your session of before has it"].filter(Boolean).map((s) => `${s}.`);
  return { title: `${workName(work)} ${came?.how === "here" ? "is here already" : "goes on here"}`, text: says.join(" ") };
}

export const refusedWords = ({ work, refused }: WorkClick, home: string): EndWords => ({ title: `${workName(work)} did not come here`, text: refused ? reasonOf(refused, home) : "" });

/** Names a click: the same work can have several, one after the other. */
export const clickKey = (c: WorkClick): string => `${workKey(c.work)} ${c.at}`;

/** The first click that ended and that the window did not tell of yet. */
export const newEnd = (clicks: readonly WorkClick[], told: ReadonlySet<string>): WorkClick | undefined => clicks.find((c) => !goesOn(c) && !told.has(clickKey(c)));
