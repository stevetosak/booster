/**
 * An extension starts its server as a worker from its own folder, under an
 * address that only the editor's services know (extension-file:). VS Code's
 * worker host gives such a worker the address that the page serves the script
 * at; the host that runs in the page does not, so this does it there.
 */

import { FileAccess } from "@codingame/monaco-vscode-api/vscode/vs/base/common/network";
import { URI } from "@codingame/monaco-vscode-api/vscode/vs/base/common/uri";

/** The scheme of a file that comes with an extension. */
const scheme = "extension-file:";

/** Lets the extensions in the page start their workers; every other worker starts as before. */
export function serveExtensionWorkers(): void {
  const PageWorker = window.Worker;
  window.Worker = class extends PageWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(served(String(url)), options);
    }
  };
}

function served(url: string): string {
  return url.startsWith(scheme) ? FileAccess.uriToBrowserUri(URI.parse(url)).toString(true) : url;
}
