const said: Record<string, string> = {
  waiting: "waits for you",
  working: "works",
  background: "works in the background",
  starting: "starts",
  idle: "idle",
  shell: "a shell",
  none: "no agent",
  off: "no session runs",
};

/** An agent's state in the shape of the state, the same in the tree, on the rail, the room's bar, the Overview and the status bar. Bare, it has no tip, for what says the state beside it. */
export function StateMark({ state, bare }: { state: string; bare?: boolean }) {
  const text = said[state] ?? state;
  return bare ? <span className={`state ${state}`} role="img" aria-label={text} /> : <span className={`state ${state}`} title={text} />;
}
