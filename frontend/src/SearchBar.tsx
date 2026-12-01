import { useEffect, useRef, useState } from "react";
import { takeKey } from "./input";
import type { AttachedTerminal } from "./terminal";

/** Searches the scrollback of a terminal. */
export function SearchBar({ terminal, onClose }: { terminal: AttachedTerminal; onClose(): void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<boolean | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    return () => terminal.search.clearDecorations();
  }, [terminal]);
  const find = (back: boolean) => {
    if (query) setFound(back ? terminal.search.findPrevious(query) : terminal.search.findNext(query));
  };
  return (
    <div className="bar">
      <input
        ref={input}
        placeholder="Search the scrollback"
        value={query}
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value);
          setFound(null);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== "Escape") return;
          takeKey(e);
          if (e.key === "Enter") find(!e.shiftKey);
          else onClose();
        }}
      />
      <button onClick={() => find(true)} title="Enter">
        ↑
      </button>
      <button onClick={() => find(false)} title="Shift+Enter">
        ↓
      </button>
      <span className="hint">{found === false ? "not found" : ""}</span>
      <button className="x" onClick={onClose} title="Esc">
        ×
      </button>
    </div>
  );
}
