import { BellOff, RotateCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Limits, NoticeFault } from "./core";
import { keepFocus } from "./input";
import { limitTexts, untilReset } from "./limits";

interface Props {
  /** The buttons of the views at the left and in the bottom panel. */
  children: ReactNode;
  /** The Claude account's usage limits, once an agent reported them. */
  limits?: Limits;
  /** What keeps the desktop notifications away. */
  notices?: NoticeFault;
  /** Opens the system's settings that let them through. */
  onNoticeSettings(url: string): void;
  /** How many sessions wait for the restart that was asked for. */
  restarts: number;
  onRestarts(): void;
}

/** The foot of the left side: the views' buttons, then what lasts and is worth a look: a fault of the notifications, sessions that wait for a restart, and how much of the account is used. */
export function Dock({ children, limits, notices, onNoticeSettings, restarts, onRestarts }: Props) {
  return (
    <footer className="dock" onMouseDown={keepFocus}>
      {children}
      <span className="fill" />
      {notices && (
        <button className="glass-key" type="button" title={`No notifications: ${notices.why}\nA click opens the settings.`} onClick={() => onNoticeSettings(notices.settings)}>
          <BellOff />
          <span className="visually-hidden">No notifications</span>
        </button>
      )}
      {restarts > 0 && (
        <button className="glass-key" type="button" title={`${restarts} to restart: the sessions that still wait for it, and why`} onClick={onRestarts}>
          <RotateCw />
          <span className="badge">{restarts}</span>
          <span className="visually-hidden">to restart</span>
        </button>
      )}
      <Rings limits={limits} />
    </footer>
  );
}

/** The account's 5-hour limit as the outer ring and its 7-day limit as the inner one. A limit leaves at its reset, with no news from the core. */
function Rings({ limits }: { limits?: Limits }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const ms = untilReset(limits, new Date());
    if (ms === null) return;
    const t = setTimeout(() => redraw((n) => n + 1), Math.min(ms + 1000, maxTimeout));
    return () => clearTimeout(t);
  });
  const known = limitTexts(limits, new Date());
  if (known.length === 0) return null;
  const tip = `The Claude account's limits\n${known.map((l) => l.tip).join("\n")}`;
  return (
    <span className="rings" role="img" aria-label={tip} title={tip}>
      <svg viewBox="0 0 28 28">
        {([["5h", 12, "hours"], ["7d", 7.5, "days"]] as const).map(([name, r, kind]) => (
          <g key={name} className={kind}>
            <circle cx="14" cy="14" r={r} />
            {known.map((l) => l.name === name && <circle key={l.name} className="use" cx="14" cy="14" r={r} pathLength="100" strokeDasharray={`${Math.min(l.percent, 100)} 100`} />)}
          </g>
        ))}
      </svg>
    </span>
  );
}

/** The longest wait a timer takes; a longer one would fire at once. */
const maxTimeout = 2 ** 31 - 1;
