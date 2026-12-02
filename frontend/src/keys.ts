/** The window's own keys. Every other key belongs to the program. */

export type Command =
  | { do: "switch" | "new" | "close" | "board" | "search" | "nextWaiting" | "copy" | "paste" | "rename" | "note" | "rail" }
  | { do: "tab"; index: number }
  | { do: "step"; step: 1 | -1 };

export type Key = Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

const withCtrlShift: Record<string, Command> = {
  KeyP: { do: "switch" },
  KeyT: { do: "new" },
  KeyW: { do: "close" },
  KeyB: { do: "board" },
  KeyF: { do: "search" },
  KeyJ: { do: "nextWaiting" },
  KeyC: { do: "copy" },
  KeyV: { do: "paste" },
  KeyR: { do: "rename" },
  KeyN: { do: "note" },
  Digit1: { do: "rail" },
  Tab: { do: "step", step: -1 },
};

/**
 * The command of a key, or null. The physical key counts, not its character,
 * so that the keys are the same with a Cyrillic layout.
 */
export function commandOf(k: Key): Command | null {
  if (k.metaKey) return null;
  if (k.ctrlKey && k.shiftKey && !k.altKey) return withCtrlShift[k.code] ?? null;
  if (k.ctrlKey && !k.shiftKey && !k.altKey && k.code === "Tab") return { do: "step", step: 1 };
  const digit = /^Digit([1-9])$/.exec(k.code);
  if (digit && k.altKey && !k.ctrlKey && !k.shiftKey) return { do: "tab", index: Number(digit[1]) - 1 };
  return null;
}
