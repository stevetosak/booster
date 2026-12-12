/** A used share as a short bar; the text beside it says the number. */
export function Meter({ percent }: { percent: number }) {
  return (
    <span className="use-meter" aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(percent, 100))}%` }} />
    </span>
  );
}
