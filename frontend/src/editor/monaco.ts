/**
 * Monaco with the chosen VS Code services (see docs/stack.md, the editor):
 * TextMate grammars, VS Code themes and the language registry, and for the
 * language servers VS Code's extension API in the page, its text model
 * resolver and its editor service. The services start once, before the first
 * editor, with booster's theme as the colour theme.
 */

import "@codingame/monaco-vscode-theme-defaults-default-extension";
import "@codingame/monaco-vscode-css-default-extension";
import "@codingame/monaco-vscode-docker-default-extension";
import "@codingame/monaco-vscode-go-default-extension";
import "@codingame/monaco-vscode-html-default-extension";
import "@codingame/monaco-vscode-ini-default-extension";
import "@codingame/monaco-vscode-javascript-default-extension";
import "@codingame/monaco-vscode-json-default-extension";
// JSON's completion, hover and checks from a schema, for the Settings place's files.
import "@codingame/monaco-vscode-json-language-features-default-extension";
import "@codingame/monaco-vscode-make-default-extension";
import "@codingame/monaco-vscode-markdown-basics-default-extension";
import "@codingame/monaco-vscode-python-default-extension";
import "@codingame/monaco-vscode-rust-default-extension";
import "@codingame/monaco-vscode-shellscript-default-extension";
import "@codingame/monaco-vscode-sql-default-extension";
import "@codingame/monaco-vscode-typescript-basics-default-extension";
import "@codingame/monaco-vscode-xml-default-extension";
import "@codingame/monaco-vscode-yaml-default-extension";
import "vscode/localExtensionHost";
import { getService, initialize, IWorkbenchThemeService } from "@codingame/monaco-vscode-api";
import { registerExtension, type RegisterLocalExtensionResult } from "@codingame/monaco-vscode-api/extensions";
import getConfigurationServiceOverride, { initUserConfiguration, updateUserConfiguration } from "@codingame/monaco-vscode-configuration-service-override";
import getEditorServiceOverride, { type OpenEditor } from "@codingame/monaco-vscode-editor-service-override";
import getExtensionServiceOverride from "@codingame/monaco-vscode-extensions-service-override";
import getModelServiceOverride from "@codingame/monaco-vscode-model-service-override";
import getLanguagesServiceOverride from "@codingame/monaco-vscode-languages-service-override";
import getTextmateServiceOverride from "@codingame/monaco-vscode-textmate-service-override";
import getThemeServiceOverride from "@codingame/monaco-vscode-theme-service-override";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker.js?worker";
import TextMateWorker from "@codingame/monaco-vscode-textmate-service-override/worker?worker";
import type { JsonSchema } from "../configFiles";
import { serveExtensionWorkers } from "./extensionWorker";
import { findUsagesId } from "./navigation";
import { onTheme, pageTheme, themeName, type Theme } from "./theme";

const workers: Record<string, new () => Worker> = {
  editorWorkerService: EditorWorker,
  TextMateWorker,
};

let started: Promise<void> | null = null;

/**
 * Opens a file that a definition or a usage leads to, when no editor shows
 * it; the code room sets it. It returns the editor that shows the file, or
 * undefined when the file opens later, in a tab of its own.
 */
let opener: OpenEditor = async () => undefined;

export function setOpener(open: OpenEditor): void {
  opener = open;
}

/** The user configuration: written whole at each change, since the service takes a whole file. */
const config: Record<string, unknown> = {};

/** Each theme the editor had is an extension of its own; the one in use, to remove when the next one is in. */
let themeExt: RegisterLocalExtensionResult | null = null;
let themes = 0;

/** Registers a theme under a new id, which the editor takes once the configuration names it. */
function registerTheme(theme: Theme): { id: string; ext: RegisterLocalExtensionResult } {
  const id = `${themeName}-${++themes}`;
  const ext = registerExtension(
    {
      name: id,
      publisher: "booster",
      version: "1.0.0",
      engines: { vscode: "*" },
      contributes: { themes: [{ id, label: theme.name, uiTheme: "vs-dark", path: "./theme.json" }] },
    },
    undefined,
    { system: true },
  ) as RegisterLocalExtensionResult;
  ext.registerFileUrl("theme.json", `data:application/json,${encodeURIComponent(JSON.stringify(theme))}`, "application/json");
  return { id, ext };
}

/** The changes of theme, one after the other. */
let changes: Promise<void> = Promise.resolve();

/** The editor takes a new theme, once its services run. */
function setTheme(theme: Theme): Promise<void> {
  const change = changes.then(() => changeTheme(theme));
  changes = change.catch(() => {}); // a theme that fails does not stop the next one
  return change;
}

async function changeTheme(theme: Theme): Promise<void> {
  await started;
  const { id, ext } = registerTheme(theme);
  await ext.whenReady();
  config["workbench.colorTheme"] = id;
  await updateUserConfiguration(JSON.stringify(config));
  // The service reads the configuration some time later, and it answers the end
  // of a theme in use with its own default, which it writes to the
  // configuration: so the theme before goes only once the new one is in use.
  const service = await getService(IWorkbenchThemeService);
  const next = (await service.getColorThemes()).find((t) => t.settingsId === id);
  if (!next) throw new Error("the editor does not find it");
  await service.setColorTheme(next.id, undefined);
  const old = themeExt;
  themeExt = ext;
  await old?.dispose();
}

/** The schemas of the JSON features, in place of the ones before. */
export async function setJsonSchemas(schemas: JsonSchema[]): Promise<void> {
  config["json.schemas"] = schemas;
  if (!started) return; // the start writes them
  await started;
  await updateUserConfiguration(JSON.stringify(config));
}

/** Starts the editor's services with the page's look, from its tokens; every caller waits for the same start. */
export function startEditor(): Promise<void> {
  if (!started) {
    started = start();
    onTheme(setTheme);
  }
  return started;
}

/** A CSS length in px; rem counts the page's root font size. */
function px(length: string): number {
  const n = parseFloat(length);
  if (length.endsWith("rem")) return n * parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(n) ? n : 14;
}

async function start(): Promise<void> {
  const style = getComputedStyle(document.documentElement);
  const fontFamily = style.getPropertyValue("--font-code").trim();
  const fontSize = px(style.getPropertyValue("--text-code").trim());
  window.MonacoEnvironment = {
    getWorker(_id: string, label: string) {
      const W = workers[label];
      if (!W) throw new Error(`no worker for ${label}`);
      return new W();
    },
  };
  serveExtensionWorkers();
  // A theme comes as an extension's file, as VS Code's own themes do.
  const { id, ext } = registerTheme(pageTheme());
  themeExt = ext;
  // The editor measures its font; one that is not loaded yet gives it wrong widths.
  const family = fontFamily.split(",")[0].trim();
  await document.fonts.load(`${fontSize}px ${family}`).catch(() => []);
  Object.assign(config, {
    "workbench.colorTheme": id,
    "editor.fontFamily": fontFamily,
    "editor.fontSize": fontSize,
    "editor.fontLigatures": false,
    "editor.minimap.enabled": false,
    "editor.renderLineHighlight": "line",
    // Its colours are VS Code's own, gold among them: amber stays the waiting agent's.
    "editor.bracketPairColorization.enabled": false,
    "editor.cursorBlinking": "solid",
    "editor.scrollbar.verticalScrollbarSize": 10,
    "editor.scrollbar.horizontalScrollbarSize": 10,
    "editor.padding.top": 6,
    // Go to Definition on the definition itself shows its usages, as in JetBrains.
    "editor.gotoLocation.alternativeDefinitionCommand": findUsagesId,
    // The schemas come inline; the editor fetches none from the net.
    "json.schemaDownload.enable": false,
  });
  await initUserConfiguration(JSON.stringify(config));
  await initialize(
    {
      ...getConfigurationServiceOverride(),
      ...getThemeServiceOverride(),
      ...getTextmateServiceOverride(),
      ...getLanguagesServiceOverride(),
      ...getModelServiceOverride(),
      ...getEditorServiceOverride((ref, options, side) => opener(ref, options, side)),
      // The language clients run in the page, in its own extension host.
      ...getExtensionServiceOverride({ enableWorkerExtensionHost: false }),
    },
    undefined,
    // Each language client names its checkout as its workspace folder; the
    // page's workspace is none of them.
    { workspaceProvider: { trusted: true, workspace: undefined, open: async () => false } },
  );
}
