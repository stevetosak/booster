import { useState } from "react";

export type SetupLook = "index" | "split";

const looks: readonly { look: SetupLook; name: string }[] = [
  { look: "index", name: "A, with an index" },
  { look: "split", name: "B, split sections" },
];

let chosen: SetupLook = import.meta.env.VITE_SETUP_LOOK === "split" ? "split" : "index";

export function useSetupLook(): [SetupLook, (look: SetupLook) => void] {
  const [look, setLook] = useState(chosen);
  return [look, (next) => setLook((chosen = next))];
}

export function SetupCompare({ look, onLook }: { look: SetupLook; onLook(look: SetupLook): void }) {
  return (
    <div className="setup-compare" role="group" aria-label="Compare the two versions of this page">
      {looks.map((l) => (
        <button key={l.look} type="button" className="btn sm" aria-pressed={l.look === look} onClick={() => onLook(l.look)}>
          {l.name}
        </button>
      ))}
    </div>
  );
}
