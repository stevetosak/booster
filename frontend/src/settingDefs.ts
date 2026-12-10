/**
 * The settings as the Settings place draws them, read from the settings'
 * JSON Schema: each top-level property with a title and an x-group is a
 * setting, in the schema's order. A plugin adds a setting by adding to the
 * schema. No DOM, no React.
 */

/** How a setting is changed. */
export type Control = "switch" | "choice" | "number" | "text" | "theme" | "layout";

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
    out.push({
      key,
      title,
      description: str(p.description) ?? "",
      group,
      control: controlOf(p, values.length > 0),
      choices: values.map((value, i) => ({ value, label: str(labels[i]) ?? value })),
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
  if (named === "theme" || named === "layout") return named;
  if (hasChoices) return "choice";
  if (p.type === "boolean") return "switch";
  if (p.type === "integer" || p.type === "number") return "number";
  return "text";
}

/** The groups, in the order of their first setting. */
export function groupsOf(defs: readonly SettingDef[]): string[] {
  return [...new Set(defs.map((d) => d.group))];
}

/** A setting's value in use: the settings', or its default. */
export function valueOf(def: SettingDef, settings: Readonly<Record<string, unknown>>): unknown {
  return Object.prototype.hasOwnProperty.call(settings, def.key) ? settings[def.key] : def.default;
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
