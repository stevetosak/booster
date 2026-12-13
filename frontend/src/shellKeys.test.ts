import { describe, expect, it } from "vitest";
import { routeShellKey, terminalInput, withheld, type KeyOwner, type ShellKey } from "./shellKeys";

/** An owner that has the keys or not, and keeps what it took. */
function owner(has: boolean): KeyOwner & { took: ShellKey[] } {
  const took: ShellKey[] = [];
  return { took, take: (k) => has && took.push(k) > 0 };
}

describe("routeShellKey", () => {
  it("gives the key to the first owner that has the keys", () => {
    const [editor, terminal] = [owner(true), owner(true)];
    const field: ShellKey[] = [];
    routeShellKey("undo", [editor, terminal], (k) => field.push(k));
    expect([editor.took, terminal.took, field]).toEqual([["undo"], [], []]);
  });

  it("goes on to the next owner when one does not have the keys", () => {
    const [editor, terminal] = [owner(false), owner(true)];
    const field: ShellKey[] = [];
    routeShellKey("redo", [editor, terminal], (k) => field.push(k));
    expect([editor.took, terminal.took, field]).toEqual([[], ["redo"], []]);
  });

  it("leaves the key to the text field when no owner has the keys", () => {
    const field: ShellKey[] = [];
    routeShellKey("undo", [owner(false), owner(false)], (k) => field.push(k));
    expect(field).toEqual(["undo"]);
  });
});

describe("terminalInput", () => {
  it("sends SUB to a shell for undo and redo alike", () => {
    expect([terminalInput("shell", "undo"), terminalInput("shell", "redo")]).toEqual(["\x1a", "\x1a"]);
  });

  it("sends an agent nothing, since no shell can bring it back from a suspend", () => {
    expect([terminalInput("claude", "undo"), terminalInput("pi", "redo")]).toEqual([null, null]);
  });

  it("sends nothing on macOS, where an undo is the menu bar's and no key of a terminal", () => {
    expect([terminalInput("shell", "undo", "macos"), terminalInput("claude", "undo", "macos")]).toEqual([null, null]);
  });
});

describe("withheld", () => {
  const ctrlZ = { ctrlKey: true, altKey: false, metaKey: false, keyCode: 90 };

  it("keeps Ctrl+Z from an agent and gives it to a shell", () => {
    expect([withheld("claude", ctrlZ), withheld("pi", ctrlZ), withheld("shell", ctrlZ)]).toEqual([true, true, false]);
  });

  it("gives an agent every other key", () => {
    expect([withheld("claude", { ...ctrlZ, keyCode: 67 }), withheld("claude", { ...ctrlZ, ctrlKey: false }), withheld("claude", { ...ctrlZ, ctrlKey: false, metaKey: true })]).toEqual([false, false, false]);
  });
});
