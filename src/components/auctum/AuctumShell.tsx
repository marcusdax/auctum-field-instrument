import { useState } from "react";
import { ContainerScreen } from "@/components/auctum/ContainerScreen";
import { IntakeQcScreen } from "@/components/auctum/IntakeQcScreen";
import { OriginAuditScreen } from "@/components/auctum/OriginAuditScreen";
import { PaymentAttestScreen } from "@/components/auctum/PaymentAttestScreen";
import { PlotWalkScreen } from "@/components/auctum/PlotWalkScreen";

const MODES = [
  { id: "plot", label: "Plots", screen: PlotWalkScreen },
  { id: "intake", label: "Intake", screen: IntakeQcScreen },
  { id: "audit", label: "Audit", screen: OriginAuditScreen },
  { id: "pay", label: "Payments", screen: PaymentAttestScreen },
  { id: "container", label: "Container", screen: ContainerScreen },
] as const;
type Mode = (typeof MODES)[number]["id"];

export function AuctumShell() {
  const [mode, setMode] = useState<Mode>(() => MODES.find((m) => `#${m.id}` === window.location.hash)?.id ?? "plot");
  const choose = (m: Mode) => {
    setMode(m);
    window.history.replaceState(null, "", `#${m}`);
  };
  const Screen = MODES.find((m) => m.id === mode)!.screen;
  return (
    <div className="min-h-screen bg-paper text-ink">
      <nav className="sticky top-0 z-20 border-b border-line bg-paper">
        <div className="px-4 pt-2">
          <span className="wordmark text-xl">AUCTUM Field</span>
        </div>
        <div className="flex gap-1 overflow-x-auto px-4 py-2" role="tablist" aria-label="Field modes">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => choose(m.id)}
              className={`min-h-11 shrink-0 border px-3 text-sm ${mode === m.id ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </nav>
      <Screen />
    </div>
  );
}
