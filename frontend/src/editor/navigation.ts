/**
 * The code room's navigation keys, as in JetBrains, in every editor of the
 * room (the one alone and the right side of a review): one goes to the
 * declaration, and on the declaration itself shows the usages; one shows the
 * usages; one shows the documentation. They come from the table of the system
 * (keys.ts) and are registered as this module loads, before the editor's key
 * service reads them at its first key.
 */

import { KeyCode, KeyMod } from "@codingame/monaco-vscode-api/vscode/vs/base/common/keyCodes";
import type { ICodeEditor } from "@codingame/monaco-vscode-api/vscode/vs/editor/browser/editorBrowser";
import { EditorContextKeys } from "@codingame/monaco-vscode-api/vscode/vs/editor/common/editorContextKeys";
import { SymbolNavigationAction } from "@codingame/monaco-vscode-api/vscode/vs/editor/contrib/gotoSymbol/browser/goToCommands";
import { registerAction2 } from "@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions";
import { KeybindingsRegistry, KeybindingWeight } from "@codingame/monaco-vscode-api/vscode/vs/platform/keybinding/common/keybindingsRegistry";
import { chordOf, keyOf, type KeyName } from "../keys";
import { system } from "../system";

/** The command that shows the usages of the symbol at the cursor. */
export const findUsagesId = "booster.findUsages";

/** booster's keys win over VS Code's own, as an extension's do: the one for the declaration is VS Code's side bar. */
const weight = KeybindingWeight.ExternalExtension;

/**
 * The editor's number for a key of the table. Its CtrlCmd is Ctrl, on macOS Cmd,
 * where Ctrl is its WinCtrl.
 */
function binding(name: KeyName): number {
  const { code, ctrlKey, shiftKey, altKey, metaKey } = chordOf(keyOf(name));
  const ctrl = system === "macos" ? KeyMod.WinCtrl : KeyMod.CtrlCmd;
  return (metaKey ? KeyMod.CtrlCmd : 0) | (ctrlKey ? ctrl : 0) | (shiftKey ? KeyMod.Shift : 0) | (altKey ? KeyMod.Alt : 0) | KeyCode[code as keyof typeof KeyCode];
}

/** Finds the usages of the symbol at an editor's cursor; the code room sets it. */
let findUsages: (editor: ICodeEditor) => void = () => {};

export function setUsageFinder(find: (editor: ICodeEditor) => void): void {
  findUsages = find;
}

/**
 * Find Usages. Go to Definition runs its alternative command when the cursor
 * is on the definition already, and it runs only a symbol navigation action:
 * so this is one, though its search is the code room's own.
 */
class FindUsages extends SymbolNavigationAction {
  constructor() {
    super(
      { openToSide: false, openInPeek: false, muteMessage: true },
      {
        id: findUsagesId,
        title: { value: "Find Usages", original: "Find Usages" },
        f1: true,
        keybinding: { primary: binding("usages"), weight, when: EditorContextKeys.editorTextFocus },
      },
    );
  }

  override runEditorCommand(_accessor: unknown, editor: ICodeEditor): Promise<void> {
    findUsages(editor);
    return Promise.resolve();
  }

  // The base class's own search goes unused.
  protected _getLocationModel() {
    return Promise.resolve(undefined);
  }
  protected _getNoResultFoundMessage() {
    return "";
  }
  protected _getAlternativeCommand() {
    return undefined;
  }
  protected _getGoToPreference() {
    return "goto" as const;
  }
}

registerAction2(FindUsages);

for (const [id, key] of [
  ["editor.action.revealDefinition", "definition"],
  ["editor.action.showHover", "documentation"],
] as const) {
  KeybindingsRegistry.registerKeybindingRule({ id, primary: binding(key), weight, when: EditorContextKeys.editorTextFocus });
}
