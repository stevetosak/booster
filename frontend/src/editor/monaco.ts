/**
 * Monaco with the chosen VS Code services (see docs/stack.md, the editor):
 * TextMate grammars, VS Code themes and the language registry. The services
 * start once, before the first editor.
 */

import "@codingame/monaco-vscode-theme-defaults-default-extension";
import "@codingame/monaco-vscode-go-default-extension";
import "@codingame/monaco-vscode-typescript-basics-default-extension";
import { initialize } from "@codingame/monaco-vscode-api";
import getConfigurationServiceOverride, { initUserConfiguration } from "@codingame/monaco-vscode-configuration-service-override";
import getLanguagesServiceOverride from "@codingame/monaco-vscode-languages-service-override";
import getTextmateServiceOverride from "@codingame/monaco-vscode-textmate-service-override";
import getThemeServiceOverride from "@codingame/monaco-vscode-theme-service-override";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker.js?worker";
import TextMateWorker from "@codingame/monaco-vscode-textmate-service-override/worker?worker";

const workers: Record<string, new () => Worker> = {
  editorWorkerService: EditorWorker,
  TextMateWorker,
};

let started: Promise<void> | null = null;

/** Starts the editor's services; every caller waits for the same start. */
export function startEditor(): Promise<void> {
  started ??= start();
  return started;
}

async function start(): Promise<void> {
  window.MonacoEnvironment = {
    getWorker(_id: string, label: string) {
      const W = workers[label];
      if (!W) throw new Error(`no worker for ${label}`);
      return new W();
    },
  };
  await initUserConfiguration(
    JSON.stringify({
      "workbench.colorTheme": "Default Dark Modern",
      "editor.fontFamily": "JetBrains Mono Variable, monospace",
      "editor.fontSize": 13,
    }),
  );
  await initialize({
    ...getConfigurationServiceOverride(),
    ...getThemeServiceOverride(),
    ...getTextmateServiceOverride(),
    ...getLanguagesServiceOverride(),
  });
}
