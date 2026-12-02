import { useEffect, useState } from "react";

/** The time now, read again every period ms, for what counts time on the screen. */
export function useNow(period: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), period);
    return () => clearInterval(t);
  }, [period]);
  return now;
}
