import type { ReactNode } from "react";

interface Props {
  on: boolean;
  disabled?: boolean;
  onSwitch(on: boolean): void;
  /** What a screen reader says of it, where the words beside it say less. */
  label?: string;
  children: ReactNode;
}

/** A switch with its words, which switch it too. */
export function Switch({ on, disabled, onSwitch, label, children }: Props) {
  return (
    <label className="switch-line">
      <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onSwitch(!on)} />
      <span>{children}</span>
    </label>
  );
}
