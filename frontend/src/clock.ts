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

/** The time now, read again only when the day changes, for what names the days. */
export function useToday(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const t = setTimeout(() => setNow(new Date()), midnight.getTime() - Date.now() + 1000);
    return () => clearTimeout(t);
  }, [now]);
  return now;
}
