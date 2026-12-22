import { useEffect, useState } from "react";
import type { Core, KalfaState } from "./core";

export function useKalfa(core: Pick<Core, "kalfa">): KalfaState | null {
  const [state, setState] = useState<KalfaState | null>(null);
  useEffect(() => {
    let on = true;
    core.kalfa().then(
      (s) => on && setState(s),
      (e: unknown) => console.warn("kalfa:", e),
    );
    return () => {
      on = false;
    };
  }, [core]);
  return state;
}
