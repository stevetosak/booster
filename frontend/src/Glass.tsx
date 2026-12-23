import type { WindowFrame } from "./frame";
import { useLook } from "./useLook";

/**
 * The ground of the window: the theme's lights, a fine grain and the bright rim
 * over the glass. The window draws the glass itself below the page
 * (internal/window/glass_gtk3.c); where it has none, the ground is the theme's.
 */
export function Glass({ frame }: { frame: WindowFrame }) {
  const { glass } = useLook(frame);
  return (
    <div className={glass ? "glass" : "glass plain"} aria-hidden="true">
      <i className="lights" />
      <i className="grain" />
      <i className="rim" />
    </div>
  );
}
