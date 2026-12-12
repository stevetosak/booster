/**
 * The editor's files for VS Code's text model resolver, which Monaco asks for
 * the file of a definition or a usage. The resolver owns each model it
 * serves and destroys it with its last reference, so every tab holds a
 * reference to its own model for as long as it is open. A file that no tab
 * holds is read through the core; its model goes with the references of the
 * navigation that asked for it.
 */

import type { IReference } from "@codingame/monaco-vscode-api/vscode/vs/base/common/lifecycle";
import { getService, ITextModelService } from "@codingame/monaco-vscode-api/services";
import * as monaco from "monaco-editor";
import { fileScheme } from "./schemes";

/** Reads a file's text by its absolute path. */
export type ReadText = (path: string) => Promise<string>;

export class FileTexts {
  /** The registration of each scheme served. */
  private readonly served = new Map<string, monaco.IDisposable>();

  private constructor(
    private readonly resolver: ITextModelService,
    private readonly read: ReadText,
  ) {}

  /** Serves a scheme, at the start the checkouts' files, to the resolver. */
  static async start(read: ReadText, scheme = fileScheme): Promise<FileTexts> {
    const f = new FileTexts(await getService(ITextModelService), read);
    f.serve(scheme);
    return f;
  }

  /** Serves a scheme of files by their absolute paths, once. */
  serve(scheme: string): void {
    if (this.served.has(scheme)) return;
    this.served.set(scheme, this.resolver.registerTextModelContentProvider(scheme, { provideTextContent: (uri) => this.provide(monaco.Uri.from(uri)) }));
  }

  /** A reference that keeps a tab's model; disposing it destroys the model. */
  hold(uri: monaco.Uri): Promise<IReference<unknown>> {
    return this.resolver.createModelReference(uri);
  }

  dispose(): void {
    for (const r of this.served.values()) r.dispose();
    this.served.clear();
  }

  private async provide(uri: monaco.Uri): Promise<monaco.editor.ITextModel> {
    const had = monaco.editor.getModel(uri);
    if (had) return had;
    const text = await this.read(uri.path);
    // A tab may have opened the file while it was read.
    return monaco.editor.getModel(uri) ?? monaco.editor.createModel(text, undefined, uri);
  }
}
