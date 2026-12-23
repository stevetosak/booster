/**
 * The settings that the page itself follows, typed, with the schema's
 * defaults for what the settings do not name. The core checked every value
 * against the same schema, so a value of the wrong type is a fault of the
 * build and gives the default. No DOM, no React.
 */

import schema from "../../internal/settings/schema.json";
import type { AgentKind } from "./core";
import { readSchema, valueOf, type SettingDef } from "./settingDefs";

/** The settings the Settings place draws, from the schema the core checks with. */
export const settingDefs: readonly SettingDef[] = readSchema(schema);

const transparency = "window.transparency";

/** The settings that do something in a window with its own glass, or in one without: nothing can show through that one. */
export function settingsFor(glass: boolean): readonly SettingDef[] {
  return glass ? settingDefs : settingDefs.filter((d) => d.key !== transparency);
}

export interface PageSettings {
  /** The theme's id. */
  theme: string;
  /** How much of what lies behind the window shows through it, from 0 to 1. */
  through: number;
  /** What New session's menu has first. */
  sessionKind: AgentKind;
  /** Files and Changes open with Written order on. */
  writtenOrder: boolean;
  /** A file saves after an idle time and when the editor loses the keys. */
  autosave: boolean;
  /** How long a language server runs after a checkout's last tab of its language closes, in ms. */
  serverIdle: number;
  terminalFontSize: number;
  scrollback: number;
}

function read<T>(settings: Readonly<Record<string, unknown>>, key: string, is: (v: unknown) => v is T): T {
  const def = settingDefs.find((d) => d.key === key);
  if (!def) throw new Error(`the schema has no setting ${key}`);
  const v = valueOf(def, settings);
  if (is(v)) return v;
  if (is(def.default)) return def.default;
  throw new Error(`the schema's default of ${key} is not of its type`);
}

const isString = (v: unknown): v is string => typeof v === "string";
const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isKind = (v: unknown): v is AgentKind => v === "claude" || v === "pi";

export function pageSettings(settings: Readonly<Record<string, unknown>>): PageSettings {
  return {
    theme: read(settings, "theme", isString),
    through: read(settings, transparency, isNumber) / 100,
    sessionKind: read(settings, "sessions.kind", isKind),
    writtenOrder: read(settings, "files.writtenOrder", isBoolean),
    autosave: read(settings, "editor.autosave", isBoolean),
    serverIdle: read(settings, "languageServers.idleMinutes", isNumber) * 60_000,
    terminalFontSize: read(settings, "terminal.fontSize", isNumber),
    scrollback: read(settings, "terminal.scrollback", isNumber),
  };
}
