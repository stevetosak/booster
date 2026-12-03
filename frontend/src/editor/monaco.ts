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
import { initialize } from "@codingame/monaco-vscode-api";
import { registerExtension, type RegisterLocalExtensionResult } from "@codingame/monaco-vscode-api/extensions";
import getConfigurationServiceOverride, { initUserConfiguration } from "@codingame/monaco-vscode-configuration-service-override";
import getEditorServiceOverride, { type OpenEditor } from "@codingame/monaco-vscode-editor-service-override";
import getExtensionServiceOverride from "@codingame/monaco-vscode-extensions-service-override";
import getModelServiceOverride from "@codingame/monaco-vscode-model-service-override";
import getLanguagesServiceOverride from "@codingame/monaco-vscode-languages-service-override";
import getTextmateServiceOverride from "@codingame/monaco-vscode-textmate-service-override";
import getThemeServiceOverride from "@codingame/monaco-vscode-theme-service-override";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker.js?worker";
import TextMateWorker from "@codingame/monaco-vscode-textmate-service-override/worker?worker";
import { findUsagesId } from "./navigation";
import { themeName, type Theme } from "./theme";

const workers: Record<string, new () => Worker> = {
  editorWorkerService: EditorWorker,
  TextMateWorker,
};

export interface EditorLook {
  theme: Theme;
  fontFamily: string;
  fontSize: number;
}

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

/** Starts the editor's services; every caller waits for the same start, with the first caller's look. */
export function startEditor(look: EditorLook): Promise<void> {
  started ??= start(look);
  return started;
}

async function start({ theme, fontFamily, fontSize }: EditorLook): Promise<void> {
  window.MonacoEnvironment = {
    getWorker(_id: string, label: string) {
      const W = workers[label];
      if (!W) throw new Error(`no worker for ${label}`);
      return new W();
    },
  };
  // A theme comes as an extension's file, as VS Code's own themes do.
  const ext = registerExtension(
    {
      name: "booster-theme",
      publisher: "booster",
      version: "1.0.0",
      engines: { vscode: "*" },
      contributes: { themes: [{ id: themeName, label: themeName, uiTheme: "vs-dark", path: "./booster.json" }] },
    },
    undefined,
    { system: true },
  ) as RegisterLocalExtensionResult;
  ext.registerFileUrl("booster.json", `data:application/json,${encodeURIComponent(JSON.stringify(theme))}`, "application/json");
  // The editor measures its font; one that is not loaded yet gives it wrong widths.
  const family = fontFamily.split(",")[0].trim();
  await document.fonts.load(`${fontSize}px ${family}`).catch(() => []);
  await initUserConfiguration(
    JSON.stringify({
      "workbench.colorTheme": themeName,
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
    }),
  );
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
