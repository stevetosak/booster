import { useEffect, useRef } from "react";
import type { WindowFrame } from "./frame";
import { Pane } from "./pane";
import { useLook } from "./useLook";

/**
 * The ground of the window: what lies behind it, blurred, with the theme's tint
 * and lights over it, a fine grain, and the bright rim.
 */
export function Glass({ frame, light }: { frame: WindowFrame; light: boolean }) {
  const { plain } = useLook(frame);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const pane = new Pane(canvas.current!, frame, light);
    return () => pane.end();
  }, [frame, light]);
  return (
    <div className="glass" aria-hidden="true" style={plain && { backgroundColor: light ? plain.light : plain.dark }}>
      <canvas className="behind" ref={canvas} width={1} height={1} />
      <i className="tone" />
      <i className="grain" />
      <i className="rim" />
    </div>
  );
}
