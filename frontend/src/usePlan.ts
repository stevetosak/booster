import { useEffect, useRef, useState } from "react";
import { typingPause } from "./FolderField";

export interface Planned<T> {
  plan?: T;
  error?: string;
  current: boolean;
}

export function usePlan<T>(of: string | null, read: (signal: AbortSignal) => Promise<T>): Planned<T> {
  const [got, setGot] = useState<{ of: string; plan?: T; error?: string } | null>(null);
  const ask = useRef(read);
  ask.current = read;
  const first = useRef(true);
  useEffect(() => {
    if (of === null) return;
    const stop = new AbortController();
    const timer = setTimeout(
      () => {
        first.current = false;
        ask.current(stop.signal).then(
          (plan) => !stop.signal.aborted && setGot({ of, plan }),
          (e: unknown) => !stop.signal.aborted && setGot({ of, error: messageOf(e) }),
        );
      },
      first.current ? 0 : typingPause,
    );
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [of]);
  return { plan: got?.plan, error: got?.error, current: of !== null && got?.of === of };
}

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
