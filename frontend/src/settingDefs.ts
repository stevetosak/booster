/**
 * The settings as the Settings place draws them, read from the settings'
 * JSON Schema: each top-level property with a title and an x-group is a
 * setting, in the schema's order. A plugin adds a setting by adding to the
 * schema. No DOM, no React.
 */

/** How a setting is changed. */
export type Control = "switch" | "choice" | "number" | "slider" | "text" | "theme" | "layout";

export interface Choice {
  value: string;
  label: string;
}

export interface SettingDef {
  key: string;
  title: string;
  description: string;
  group: string;
  control: Control;
  /** A choice's values, with the names Settings shows. */
  choices: Choice[];
  /** Old values that a settings file may still have, each with the choice it means now. */
  retired: Readonly<Record<string, string>>;
  /** A number must be whole. */
  integer: boolean;
  min?: number;
  max?: number;
  /** A number's unit, such as px or min. */
  unit?: string;
  /** The value when the settings do not name it; undefined for none (the layout's are the window's). */
  default?: unknown;
}

interface Property {
  title?: unknown;
  description?: unknown;
  type?: unknown;
  enum?: unknown;
  enumItemLabels?: unknown;
  minimum?: unknown;
  maximum?: unknown;
  default?: unknown;
  "x-group"?: unknown;
  "x-control"?: unknown;
  "x-unit"?: unknown;
  "x-retired"?: unknown;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

/** The settings of a schema, in its order; a property without a title or a group is not one. */
export function readSchema(schema: unknown): SettingDef[] {
  const props = (schema as { properties?: Record<string, Property> } | null)?.properties;
  if (!props || typeof props !== "object") return [];
  const out: SettingDef[] = [];
  for (const [key, p] of Object.entries(props)) {
    const title = str(p.title);
    const group = str(p["x-group"]);
    if (!title || !group) continue;
    const values = Array.isArray(p.enum) ? p.enum.filter((v): v is string => typeof v === "string") : [];
    const labels = Array.isArray(p.enumItemLabels) ? p.enumItemLabels : [];
    const retired = (p["x-retired"] ?? {}) as Record<string, string>;
    out.push({
      key,
      title,
      description: str(p.description) ?? "",
      group,
      control: controlOf(p, values.length > 0),
      choices: values.map((value, i) => ({ value, label: str(labels[i]) ?? value })).filter((c) => !(c.value in retired)),
      retired,
      integer: p.type === "integer",
      min: num(p.minimum),
      max: num(p.maximum),
      unit: str(p["x-unit"]),
      default: p.default,
    });
  }
  return out;
}

function controlOf(p: Property, hasChoices: boolean): Control {
  const named = str(p["x-control"]);
  if (named === "theme" || named === "layout" || named === "slider") return named;
  if (hasChoices) return "choice";
  if (p.type === "boolean") return "switch";
  if (p.type === "integer" || p.type === "number") return "number";
  return "text";
}

/** The groups, in the order of their first setting. */
export function groupsOf(defs: readonly SettingDef[]): string[] {
  return [...new Set(defs.map((d) => d.group))];
}

/** A setting's value in use: the settings', an old value as the one it means now, or its default. */
export function valueOf(def: SettingDef, settings: Readonly<Record<string, unknown>>): unknown {
  if (!isSet(def, settings)) return def.default;
  const value = settings[def.key];
  return typeof value === "string" ? (def.retired[value] ?? value) : value;
}

/** Whether the settings name a setting, and not its default alone. */
export function isSet(def: SettingDef, settings: Readonly<Record<string, unknown>>): boolean {
  return Object.prototype.hasOwnProperty.call(settings, def.key);
}

/** A value as Settings names it: On, a choice's name, a number with its unit; "" for the layout, which has no one value. */
export function valueText(def: SettingDef, value: unknown): string {
  switch (def.control) {
    case "switch":
      return value === true ? "On" : "Off";
    case "choice":
      return def.choices.find((c) => c.value === value)?.label ?? String(value ?? "");
    case "number":
    case "slider":
      return [typeof value === "number" ? value.toLocaleString("en-US") : "", def.unit].filter(Boolean).join(" ");
    case "text":
    case "theme":
      return String(value ?? "");
    case "layout":
      return "";
  }
}

/** The text a setting is found by: its name, its group, its key and what it does. */
export function searchText(def: SettingDef): string {
  return `${def.title} ${def.group} ${def.key} ${def.description}`;
}

/** Whether a setting matches a search: every word of it, in any order, case ignored. */
export function matches(def: SettingDef, query: string): boolean {
  const text = searchText(def).toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => text.includes(w));
}

/** A number for a setting, or why it is not one. */
export function parseNumber(def: SettingDef, text: string): { value: number } | { fault: string } {
  const t = text.trim();
  const n = Number(t);
  if (!t || !Number.isFinite(n)) return { fault: def.integer ? "a whole number" : "a number" };
  if (def.integer && !Number.isInteger(n)) return { fault: "a whole number" };
  if (def.min !== undefined && n < def.min) return { fault: `at least ${def.min}` };
  if (def.max !== undefined && n > def.max) return { fault: `at most ${def.max}` };
  return { value: n };
}

/** A value for a text setting, which takes any but an empty one. */
export function parseText(text: string): { value: string } | { fault: string } {
  const value = text.trim();
  return value ? { value } : { fault: "not empty" };
}

/** A number one step from the last one, within its bounds. */
export function stepNumber(def: SettingDef, value: number, step: 1 | -1): number {
  return Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, value + step));
}

/** Where a group's heading is in the scrolled list. */
export interface GroupTop {
  group: string;
  top: number;
}

/**
 * The group that the list shows, for its navigation: the first at the start of
 * the list; the one before while its heading is on the screen, since the last
 * groups cannot reach the top; else the first whose heading is; else the one
 * whose settings fill the screen.
 */
export function groupOnScreen(before: string, tops: readonly GroupTop[], from: number, height: number): string {
  if (tops.length > 0 && tops[0].top >= from) return tops[0].group;
  const visible = tops.filter((t) => t.top >= from && t.top < from + height).map((t) => t.group);
  if (visible.includes(before)) return before;
  const above = tops.filter((t) => t.top < from);
  return visible[0] ?? above[above.length - 1]?.group ?? before;
}
