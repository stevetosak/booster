/**
 * The files that the Settings place opens: settings.json and the Operator's
 * theme files. They open in a code room of their own, whose one checkout is
 * the core's config folder, so a save, a hand edit and a conflict go as they
 * do in the code room. No DOM, no React, no editor.
 */

import settingsSchema from "../../internal/settings/schema.json";
import themeSchema from "../../internal/theme/schema.json";
import type { CheckoutFiles, Place } from "./codeRoom";
import { CoreError, type Core } from "./core";

/** The settings file, by its path in the config folder. */
export const settingsFile = "settings.json";

/** The config folder as a checkout: the core finds the folder itself. */
export const configPlace: Place = { project: "booster", dir: "booster-config" };

/** A theme file's path, by the theme's id or by its file's name. */
export function themePath(name: string): string {
  return `themes/${name.endsWith(".json") ? name : `${name}.json`}`;
}

type ConfigCore = Pick<Core, "readConfigFile" | "saveConfigFile">;

const none = (what: string) => Promise.reject(new Error(`the config folder has no ${what}`));

/** The config folder's files, as a code room reads and saves them. */
export function configFiles(core: ConfigCore): CheckoutFiles {
  return {
    listFiles: () => Promise.resolve([]),
    readFile: (_project, _dir, path) => core.readConfigFile(path),
    saveFile: (_project, _dir, path, text, base) => core.saveConfigFile(path, text, base),
    outsideFile: () => none("files outside it"),
    baseText: () => none("changes"),
  };
}

/** Makes an empty settings file when there is none yet, so that it can be opened. */
export async function makeSettingsFile(core: ConfigCore): Promise<void> {
  try {
    await core.readConfigFile(settingsFile);
  } catch (e) {
    if (!(e instanceof CoreError && e.status === 404)) throw e;
    await core.saveConfigFile(settingsFile, "{\n}\n", "");
  }
}

/**
 * The path of a file's text in the editor. The schemas match on its name, so
 * it is one that no checkout's file has: a settings.json of a Project keeps
 * its own checks.
 */
export function modelPath(path: string): string {
  return path === settingsFile ? "/booster.settings.json" : `/${path.replace(/\.json$/, ".booster-theme.json")}`;
}

/** A schema that the editor's JSON features check the files that fileMatch names against. */
export interface JsonSchema {
  fileMatch: string[];
  schema: unknown;
}

/** The schemas of the config folder's files: the core's own, with the themes there are now offered where a theme is named. */
export function configSchemas(themes: readonly string[]): JsonSchema[] {
  return [
    { fileMatch: ["booster.settings.json"], schema: offering(settingsSchema, "theme", themes) },
    { fileMatch: ["*.booster-theme.json"], schema: offering(themeSchema, "from", themes) },
  ];
}

/** A schema whose property key offers values in the completion. */
function offering(schema: { properties: object }, key: string, values: readonly string[]): unknown {
  const properties = schema.properties as Record<string, object>;
  return { ...schema, properties: { ...properties, [key]: { ...properties[key], examples: values } } };
}
