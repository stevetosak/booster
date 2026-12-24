import { CircleAlert } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";
import type { CodeRoom } from "./codeRoom";
import type { ServerState } from "./editor/servers";
import { keepFocus } from "./input";

interface Props {
  code: Pick<CodeRoom, "subscribeCursor" | "cursor">;
  /** Puts a server's install command on the clipboard. */
  onCopy(text: string): void;
  /** What the line begins with: the file's place. */
  children?: ReactNode;
}

/** The line under the editor: the cursor's place, the file's language and its language server; it renders alone at each move. */
export function CodeFoot({ code, onCopy, children }: Props) {
  const cursor = useSyncExternalStore(code.subscribeCursor, code.cursor, code.cursor);
  if (!cursor && !children) return null;
  return (
    <footer className="code-foot" onMouseDown={keepFocus}>
      {children}
      {cursor && (
        <>
          <span>
            {cursor.line}:{cursor.column}
          </span>
          <span>{cursor.language}</span>
          {cursor.server && <Server state={cursor.server} onCopy={onCopy} />}
        </>
      )}
    </footer>
  );
}

/** The language server of the file on the screen: its name while it runs; else why it does not, and how to mend that. */
function Server({ state, onCopy }: { state: ServerState; onCopy(text: string): void }) {
  switch (state.kind) {
    case "running":
      return <span title={`${state.name}, the language server, runs for this checkout`}>{state.name}</span>;
    case "missing":
      return (
        <button className="off" type="button" title={`Copies the command that installs it: ${state.install}`} onClick={() => onCopy(state.install)}>
          <CircleAlert />
          {state.name} is not installed
        </button>
      );
    case "ended":
      return (
        <span className="off" title={`${state.why}\nThe next file of its language that opens starts it again.`}>
          <CircleAlert />
          {state.name} ended
        </span>
      );
  }
}
