import { lazy, Suspense, useState } from "react";
import { PlotWalkScreen } from "@/components/auctum/PlotWalkScreen";

// The inherited roof-survey instrument stays reachable until PLAN slice 2 removes it.
const LegacyFieldApp = lazy(() => import("@/components/field/FieldApp").then((m) => ({ default: m.FieldApp })));

type Tab = "plot" | "legacy";

export function AuctumShell() {
  const [tab, setTab] = useState<Tab>("plot");
  return (
    <div className="min-h-screen bg-paper text-ink">
      <nav className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-paper px-4 py-2">
        <span className="wordmark mr-auto text-xl">AUCTUM Field</span>
        <TabButton active={tab === "plot"} onClick={() => setTab("plot")}>
          Plot Walk
        </TabButton>
        <TabButton active={tab === "legacy"} onClick={() => setTab("legacy")}>
          Legacy instrument
        </TabButton>
      </nav>
      {tab === "plot" ? (
        <PlotWalkScreen />
      ) : (
        <Suspense fallback={<p className="p-4 text-sm text-sage">Loading the legacy instrument…</p>}>
          <LegacyFieldApp />
        </Suspense>
      )}
    </div>
  );
}

function TabButton(props: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-current={props.active ? "page" : undefined}
      className={`min-h-11 border px-3 text-sm ${props.active ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
    >
      {props.children}
    </button>
  );
}
