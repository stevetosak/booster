import { useLayoutEffect, useRef } from "react";
import { placeOf, sheetsOf, type WindowFrame } from "./frame";
import { useLook } from "./useLook";

/**
 * The ground of the window: the desktop's picture where the desktop has it, the
 * theme's tint and lights over it, a fine grain, and the bright rim. The
 * picture is a layer of its own, so a window that moves shifts it and draws
 * nothing again.
 */
export function Glass({ frame, light }: { frame: WindowFrame; light: boolean }) {
  const look = useLook(frame);
  const desk = useRef<HTMLDivElement>(null);
  const monitors = look.monitors ?? [];
  const { picture, plain } = look;

  useLayoutEffect(() => {
    const lay = () => {
      const { x, y } = placeOf(frame.at, look.monitors ?? [], { width: window.innerWidth, height: window.innerHeight });
      desk.current?.style.setProperty("transform", `translate(${-x}px, ${-y}px)`);
    };
    lay();
    window.addEventListener("resize", lay);
    const stop = frame.onMove(lay);
    return () => {
      stop();
      window.removeEventListener("resize", lay);
    };
  }, [frame, look.monitors]);

  return (
    <div className="glass" aria-hidden="true" style={plain && { backgroundColor: light ? plain.light : plain.dark }}>
      {picture && (
        <div className="desk" ref={desk}>
          {sheetsOf(monitors, picture).map((s) => (
            <i
              key={`${s.x} ${s.y}`}
              style={{
                left: s.x, top: s.y, width: s.width, height: s.height,
                backgroundImage: `url("${light ? picture.light : picture.dark}")`, backgroundSize: s.size, backgroundPosition: s.position, backgroundRepeat: s.repeat,
              }}
            />
          ))}
        </div>
      )}
      <i className="tone" />
      <i className="grain" />
      <i className="rim" />
    </div>
  );
}
