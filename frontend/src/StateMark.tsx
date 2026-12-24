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

/** A state in words, for what stands beside its mark. */
export const stateText = (state: string) => said[state] ?? state;

/** An agent's state in the shape of the state, the same in the tree, on the rail, the island and the Overview. Bare, it has no tip, for what says the state beside it. */
export function StateMark({ state, bare }: { state: string; bare?: boolean }) {
  const text = stateText(state);
  return bare ? <span className={`state ${state}`} role="img" aria-label={text} /> : <span className={`state ${state}`} title={text} />;
}
