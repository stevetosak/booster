const said: Record<string, string> = {
  waiting: "waits for you",
  working: "works",
  starting: "starts",
  idle: "idle",
  shell: "a shell",
  none: "no agent",
};

/** An agent's state in the shape of the state, the same on the rail, the tabs, the Board and the status bar. */
export function StateMark({ state }: { state: string }) {
  return <span className={`state ${state}`} title={said[state] ?? state} />;
}
