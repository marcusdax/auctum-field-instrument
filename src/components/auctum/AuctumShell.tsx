import { PlotWalkScreen } from "@/components/auctum/PlotWalkScreen";

export function AuctumShell() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <nav className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-paper px-4 py-2">
        <span className="wordmark mr-auto text-xl">AUCTUM Field</span>
        <span className="min-h-11 content-center border border-ink bg-ink px-3 text-sm text-paper" aria-current="page">
          Plot Walk
        </span>
      </nav>
      <PlotWalkScreen />
    </div>
  );
}
