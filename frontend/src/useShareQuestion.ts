import { useCallback, useEffect, useRef } from "react";
import type { Share } from "./core";
import { askedFirst } from "./share";

/**
 * Asks the Operator before a call brings text to their other machines (see
 * askedFirst). show puts the question on the screen, and shown says that it is
 * there: one that goes with no answer, as with Esc, is a no.
 */
export function useShareQuestion(show: (share: Share) => void, shown: boolean) {
  const waits = useRef<((yes: boolean) => void) | null>(null);
  const answer = useCallback((yes: boolean) => {
    waits.current?.(yes);
    waits.current = null;
  }, []);
  useEffect(() => {
    if (!shown) answer(false);
  }, [shown, answer]);
  const asked = useCallback(
    <T>(call: (yes?: string) => Promise<T>) =>
      askedFirst(call, (share) => {
        answer(false); // one question at a time
        return new Promise<boolean>((resolve) => {
          waits.current = resolve;
          show(share);
        });
      }),
    [answer, show],
  );
  return { asked, answer };
}
