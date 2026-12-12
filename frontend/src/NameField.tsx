import { useEffect, useRef, useState } from "react";
import type { Session } from "./core";
import { takeKey } from "./input";
import { tabTitle } from "./model";

/**
 * A session's name as a field, with the name that shows. Enter or a click
 * beside it keeps the name, Esc keeps the old one; an empty name shows the
 * program's own title. A command that takes the field off the screen ends the
 * rename and keeps the old name.
 */
export function NameField({ session, onEnd }: { session: Session; onEnd(name: string | null): void }) {
  const [shown] = useState(() => tabTitle(session));
  const [name, setName] = useState(shown);
  const field = useRef<HTMLInputElement>(null);
  const ended = useRef(false);
  const end = (kept: string | null) => {
    if (ended.current) return;
    ended.current = true;
    onEnd(kept === shown ? null : kept);
  };
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  // A click beside the field: the views and the bars keep the focus where it is, so no blur tells.
  useEffect(() => {
    const beside = (ev: MouseEvent) => ev.target !== field.current && end(name);
    window.addEventListener("mousedown", beside, true);
    return () => window.removeEventListener("mousedown", beside, true);
  });
  return (
    <input
      ref={field}
      className="name-field"
      value={name}
      maxLength={80}
      spellCheck={false}
      aria-label="Name of the session"
      placeholder={tabTitle({ ...session, name: undefined })}
      onChange={(ev) => setName(ev.target.value)}
      onKeyDown={(ev) => {
        if (ev.key === "Enter" || ev.key === "Escape") {
          takeKey(ev);
          end(ev.key === "Enter" ? name : null);
        } else if (!ev.ctrlKey && !ev.altKey) ev.stopPropagation(); // the tree's own keys: the arrows, Home and End
      }}
      // Another window that takes the focus leaves the rename open.
      onBlur={() => document.hasFocus() && end(name)}
      onMouseDown={(ev) => ev.stopPropagation()}
      onContextMenu={(ev) => ev.stopPropagation()}
    />
  );
}
