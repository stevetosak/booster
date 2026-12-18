/**
 * What Search Everywhere lists: the Projects, the current Project's files and
 * symbols, the sessions, the cards, the settings and the window's actions,
 * matched against the query and cut into sections; and what the sessions said,
 * which the core finds. No DOM, no React.
 */

import type { WindowAction } from "./actions";
import { passes } from "./board";
import { columnTitle, movedAt, movedOnADay, nameOf } from "./cards";
import { allParts } from "./joined";
import { dayOf, dayTime } from "./overview";
import type { FoundSymbol } from "./codeRoom";
import type { Card, OutputFound, OutputHit, Session } from "./core";
import type { Command } from "./keys";
import { fileFields, matchItems, type Fields, type Marks, type Mode } from "./match";
import { groupSummary, sessionState, tabTitle, type Group } from "./model";
import type { SettingDef } from "./settingDefs";
import { turnText } from "./transcriptText";

export type Scope = "all" | "projects" | "files" | "symbols" | "sessions" | "cards" | "settings" | "actions" | "output";

export const scopeNames: Record<Scope, string> = {
  all: "All",
  projects: "Projects",
  files: "Files",
  symbols: "Symbols",
  sessions: "Sessions",
  cards: "Cards",
  settings: "Settings",
  actions: "Actions",
  output: "Output",
};

/** The scopes in their order; Files and Symbols only with a Project. */
export function scopesOf(project: boolean): Scope[] {
  return (["all", "projects", "files", "symbols", "sessions", "cards", "settings", "actions", "output"] as Scope[]).filter((s) => project || (s !== "files" && s !== "symbols"));
}

/**
 * How many rows each section shows in All; one scope alone shows up to many.
 * Symbols ask the language servers, which start for them, and Output reads
 * every transcript of the place: only their own scope shows them.
 */
const inAll: Record<Exclude<Scope, "all" | "symbols" | "output">, number> = { projects: 4, files: 8, sessions: 5, cards: 4, settings: 4, actions: 4 };
const many = 200;

interface Base {
  /** Unique in the list. */
  id: string;
  label: string;
  where: string;
  /** The Project it is or is in, for its mark. */
  project?: string;
  labelMarks: Marks;
  whereMarks: Marks;
}

export type Row = Base &
  (
    | { kind: "project"; group: string; state: string }
    | { kind: "file"; path: string }
    | { kind: "symbol"; symbol: FoundSymbol }
    | { kind: "session"; session: string; state: string }
    | { kind: "card"; card: Card }
    | { kind: "setting"; setting: SettingHit }
    | { kind: "action"; command: Command }
    /** A turn of a session's transcript that holds the query; state is the session's. */
    | { kind: "output"; hit: OutputHit; query: string; state: string }
  );

/** A setting with its value now. */
export interface SettingHit {
  def: SettingDef;
  /** The value, as Settings names it. */
  value: string;
  /** A switch's state; undefined for every other control. */
  on?: boolean;
}

export interface Section {
  scope: Exclude<Scope, "all">;
  title: string;
  rows: Row[];
}

export interface Sources {
  groups: Group[];
  sessions: Session[];
  /** Those of the Board and of the archive. */
  cards: readonly Card[];
  settings: readonly SettingHit[];
  actions: WindowAction[];
  /** The current Project's files; null on the Overview and in Folders. */
  files: { project: string; paths: string[] } | null;
  /** The current Project's symbols that its language servers found for the query; null while none were asked. */
  symbols?: { project: string; found: FoundSymbol[] } | null;
  /** The turns that the core found for a query; null while none was asked. */
  output?: { query: string; found: OutputFound } | null;
}

/** How a symbol's kind shows, by the protocol's SymbolKind. */
export type SymbolMark = "function" | "type" | "value" | "other";

export function symbolMark(kind: number): SymbolMark {
  if ([6, 9, 12, 24].includes(kind)) return "function"; // method, constructor, function, operator
  if ([5, 10, 11, 23, 26].includes(kind)) return "type"; // class, enum, interface, struct, type parameter
  if ([7, 8, 13, 14, 22].includes(kind)) return "value"; // property, field, variable, constant, enum member
  return "other";
}

const said: Record<string, string> = { waiting: "waits for you", working: "works", background: "works in the background", starting: "starts", idle: "idle", shell: "a shell", none: "" };

/** The sections for a query in a scope, with no empty section. */
export function sectionsOf(src: Sources, query: string, scope: Scope, now = new Date()): Section[] {
  const limit = (s: Exclude<Scope, "all">) => (scope === "all" && s !== "symbols" && s !== "output" ? inAll[s] : many);
  const wanted = (s: Exclude<Scope, "all">) => scope === "all" || scope === s;
  const out: Section[] = [];
  const add = (s: Exclude<Scope, "all">, title: string, rows: () => Row[]) => {
    if (!wanted(s)) return;
    const r = rows();
    if (r.length > 0) out.push({ scope: s, title, rows: r });
  };
  // Each row matches on its fields; it shows its own where, whose start is the matched description, if any.
  const rows = <T>(items: readonly T[], s: Exclude<Scope, "all">, fields: (item: T) => Fields, row: (item: T) => Row, mode: Mode = "fuzzy") =>
    matchItems(items, query, fields, limit(s), mode).map((m) => ({ ...row(m.item), labelMarks: m.label, whereMarks: m.description }));
  const none: Marks = [];
  const base = { labelMarks: none, whereMarks: none };

  add("projects", "Projects", () =>
    rows(src.groups, "projects", (g) => ({ label: g.name }), (g) => ({ ...base, kind: "project", id: `project:${g.key}`, group: g.key, project: g.project?.name, state: g.state, label: g.name, where: groupSummary(g) })),
  );
  // A checkout's files show once something is typed: with no query they are only a long list.
  const files = src.files;
  if (files && (query.trim() || scope === "files")) {
    add("files", `Files in ${files.project}`, () =>
      rows(files.paths, "files", fileFields, (path) => {
        const f = fileFields(path);
        return { ...base, kind: "file", id: `file:${path}`, path, label: f.label, where: f.description ?? "" };
      }),
    );
  }
  const symbols = src.symbols;
  if (symbols && scope === "symbols") {
    add("symbols", `Symbols in ${symbols.project}`, () =>
      rows(symbols.found, "symbols", (sym) => ({ label: sym.name, description: sym.container || undefined }), (sym) => ({
        ...base, kind: "symbol", id: `symbol:${sym.path}:${sym.at.line}:${sym.at.column}:${sym.name}`, symbol: sym, label: sym.name,
        where: [sym.container, `${sym.path}:${sym.at.line}`].filter(Boolean).join(" · "),
      })),
    );
  }
  const projectOf = (s: { project?: string }) => s.project ?? "Folders";
  add("sessions", "Sessions", () =>
    rows(src.sessions, "sessions", (s) => ({ label: tabTitle(s), description: projectOf(s) }), (s) => ({
      ...base, kind: "session", id: `session:${s.id}`, session: s.id, project: s.project, state: sessionState(s), label: tabTitle(s),
      where: [projectOf(s), said[sessionState(s)]].filter(Boolean).join(", "),
    })),
  );
  add("cards", "Cards", () => {
    /** A card, or a part of one by its own name: the row leads to the card that holds it, and stands only where this one is not found by name. */
    const row = ({ card: c, part }: { card: Card; part?: Card }): Row => ({
      ...base, kind: "card", id: `card:${(part ?? c).id}`, card: c, project: (part ?? c).project, label: nameOf(part ?? c),
      where: [(part ?? c).project, part && `in “${nameOf(c)}”`, c.archived ? "archive" : columnTitle(c.column), movedOnADay(c) ? dayOf(new Date(movedAt(c)), now) : dayTime(movedAt(c), now)].filter(Boolean).join(", "),
    });
    const lately = [...src.cards].sort((a, b) => Date.parse(movedAt(b)) - Date.parse(movedAt(a)));
    const each = lately.flatMap((card) => [{ card }, ...(query.trim() ? allParts(card).map((part) => ({ card, part })) : [])]);
    const found = rows(each, "cards", ({ card, part }: { card: Card; part?: Card }) => ({ label: nameOf(part ?? card), description: (part ?? card).project }), row, "words");
    const whole = new Set(found.map((r) => r.id));
    const named = found.filter((r) => r.kind === "card" && (r.id === `card:${r.card.id}` || !whole.has(`card:${r.card.id}`)));
    // An agent may have named it: the Operator's own words find it too, after those that match by name.
    const ids = new Set(named.map((r) => r.kind === "card" && r.card.id));
    const said = query.trim() ? lately.filter((c) => !ids.has(c.id) && passes(c, { project: "", query }, [])).map((card) => row({ card })) : [];
    return [...named, ...said].slice(0, limit("cards"));
  });
  // The settings show once something is typed, as the files do: they are few, but not what an empty field is for.
  if (query.trim() || scope === "settings") {
    add("settings", "Settings", () =>
      rows(src.settings, "settings", (s) => ({ label: s.def.title, description: s.def.key }), (s) => ({ ...base, kind: "setting", id: `setting:${s.def.key}`, setting: s, label: s.def.title, where: s.def.key }), "words"),
    );
  }
  add("actions", "Actions", () =>
    rows(src.actions, "actions", (a) => ({ label: a.name }), (a) => ({ ...base, kind: "action", id: `action:${a.name}`, command: a.command, label: a.name, where: a.keys }), "words"),
  );
  const output = src.output;
  if (output && scope === "output") {
    add("output", output.found.more ? `Output, the last ${output.found.hits.length} turns` : "Output", () =>
      output.found.hits.flatMap((hit): Row[] => {
        const s = src.sessions.find((s) => s.id === hit.session); // one that ended since has no room to open in
        return s ? [{ ...base, kind: "output", id: `output:${hit.session}:${hit.turn}`, hit, query: output.query, state: sessionState(s), label: tabTitle(s), where: turnText(hit, s.kind) }] : [];
      }),
    );
  }
  return out;
}

/** What a key does with the list: it opens the selected row, or goes to another scope. */
export type ListKey = { open: Row } | { scope: Scope };

/** Enter opens the selected row; Tab goes to the next scope and Shift+Tab to the one before, round at the ends. Null for every other key. */
export function listKey(ev: { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean }, selected: Row | undefined, scopes: readonly Scope[], scope: Scope): ListKey | null {
  if (ev.key === "Enter") return selected ? { open: selected } : null;
  if (ev.key !== "Tab" || ev.ctrlKey || ev.altKey) return null;
  return { scope: scopes[(scopes.indexOf(scope) + (ev.shiftKey ? scopes.length - 1 : 1)) % scopes.length] };
}
