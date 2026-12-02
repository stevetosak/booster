import { ChevronDown, ChevronUp, X } from "lucide-react";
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
    <div className="searchbar">
      <input
        className="field-sm"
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
      <button className="icon-btn" onClick={() => find(true)} title="The one before (Enter)">
        <ChevronUp />
      </button>
      <button className="icon-btn" onClick={() => find(false)} title="The next (Shift+Enter)">
        <ChevronDown />
      </button>
      <span className="hint">{found === false ? "not found" : ""}</span>
      <button className="icon-btn end" onClick={onClose} title="Close (Esc)">
        <X />
      </button>
    </div>
  );
}
