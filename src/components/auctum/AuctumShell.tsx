import { useState } from "react";
import { IntakeQcScreen } from "@/components/auctum/IntakeQcScreen";
import { OriginAuditScreen } from "@/components/auctum/OriginAuditScreen";
import { PlotWalkScreen } from "@/components/auctum/PlotWalkScreen";

const MODES = [
  { id: "plot", label: "Plot Walk" },
  { id: "intake", label: "Intake QC" },
  { id: "audit", label: "Audit" },
] as const;
type Mode = (typeof MODES)[number]["id"];

export function AuctumShell() {
  const [mode, setMode] = useState<Mode>(() => MODES.find((m) => `#${m.id}` === window.location.hash)?.id ?? "plot");
  const choose = (m: Mode) => {
    setMode(m);
    window.history.replaceState(null, "", `#${m}`);
  };
  return (
    <div className="min-h-screen bg-paper text-ink">
      <nav className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-paper px-4 py-2">
        <span className="wordmark mr-auto text-xl">
          AUCTUM<span className="hidden sm:inline"> Field</span>
        </span>
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => choose(m.id)}
            aria-current={mode === m.id ? "page" : undefined}
            className={`min-h-11 border px-2.5 text-sm ${mode === m.id ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
          >
            {m.label}
          </button>
        ))}
      </nav>
      {mode === "plot" ? <PlotWalkScreen /> : mode === "intake" ? <IntakeQcScreen /> : <OriginAuditScreen />}
    </div>
  );
}
