import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

export const primary = (is: boolean) => (is ? "btn primary" : "btn");

const copiedFor = 2_000;

export function CommandLine({ label, command, first = false, onCopy }: { label: string; command: string; first?: boolean; onCopy(text: string): Promise<void> }) {
  const [says, setSays] = useState("");
  useEffect(() => {
    if (!says) return;
    const timer = setTimeout(() => setSays(""), copiedFor);
    return () => clearTimeout(timer);
  }, [says]);
  return (
    <div className="setup-command">
      <code>{command}</code>
      <button
        type="button"
        className={`${primary(first)} sm`}
        aria-label={label}
        onClick={() =>
          onCopy(command).then(
            () => setSays("Copied"),
            () => setSays("Not copied"),
          )
        }
      >
        {says === "Copied" ? <Check /> : <Copy />}
        <span role="status">{says || "Copy"}</span>
      </button>
    </div>
  );
}
