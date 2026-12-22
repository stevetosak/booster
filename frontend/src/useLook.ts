import { useSyncExternalStore } from "react";
import type { FrameLook, WindowFrame } from "./frame";

/** The window's frame as it is now; a move of the window draws nothing again. */
export function useLook(frame: WindowFrame): FrameLook {
  const now = () => frame.look;
  return useSyncExternalStore(frame.onLook, now, now);
}
