import { ArrowRight, CheckCircle2, Play, RotateCcw, X } from "lucide-react";
import { DEMO_TOUR_STEPS, useDemoTour } from "@/auctum/demoTour";

type NavMode = "plot" | "vault" | "atlas" | "memos" | "manual";

export function DemoWalkthroughBanner({
  currentMode,
  onNavigate,
}: {
  currentMode: string;
  onNavigate: (mode: NavMode) => void;
}) {
  const tour = useDemoTour();

  if (!tour.active) return null;

  const step = DEMO_TOUR_STEPS[tour.stepIndex] ?? DEMO_TOUR_STEPS[0];
  const completedCount = [
    tour.seeded,
    tour.tilesCached,
    tour.bulkVerified,
    tour.geojsonExported,
    tour.memosReviewed,
  ].filter(Boolean).length;

  const isStepDone = (idx: number) => {
    if (idx === 0) return tour.seeded;
    if (idx === 1) return tour.tilesCached;
    if (idx === 2) return tour.bulkVerified;
    if (idx === 3) return tour.geojsonExported;
    return tour.memosReviewed;
  };

  return (
    <section
      aria-label="Interactive demo walkthrough"
      className="no-print border-b border-ink/25 bg-paper-warm px-4 py-3"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="eyebrow text-ink">Guided Walkthrough · Step {step.number} of {DEMO_TOUR_STEPS.length}</span>
            <span aria-hidden>·</span>
            <span className="stat text-sage">{completedCount}/5 milestones verified</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {!tour.seeded && (
              <button
                type="button"
                disabled={tour.busy}
                onClick={() => void tour.startDemo()}
                className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap border border-ink bg-ink px-2.5 text-xs text-paper disabled:opacity-40"
              >
                <Play className="size-3.5" aria-hidden />
                <span>{tour.busy ? "Seeding…" : "Load Demo Dataset"}</span>
              </button>
            )}
            {tour.seeded && (
              <button
                type="button"
                disabled={tour.busy}
                onClick={() => void tour.clearDemo()}
                className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap border border-line-strong bg-paper px-2.5 text-xs text-ink disabled:opacity-40"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                <span>Clear Demo Data</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => tour.closeTour()}
              aria-label="Close walkthrough bar"
              className="inline-flex size-9 items-center justify-center border border-line-strong bg-paper text-ink"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        {/* Step selector strip */}
        <div className="flex gap-1 overflow-x-auto">
          {DEMO_TOUR_STEPS.map((s, idx) => {
            const done = isStepDone(idx);
            const active = idx === tour.stepIndex;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  tour.setStep(idx);
                  if (currentMode !== s.mode) onNavigate(s.mode);
                }}
                className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap border px-2.5 text-xs ${
                  active
                    ? "border-ink bg-ink text-paper"
                    : done
                      ? "border-verified/60 bg-elevated text-verified"
                      : "border-line-strong bg-paper text-ink"
                }`}
              >
                {done && <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />}
                <span className="stat">{s.number}.</span>
                <span>{s.title.split(" ").slice(0, 3).join(" ")}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div className="text-xs">
            <p className="font-medium text-ink">{step.title}</p>
            <p className="mt-0.5 text-ink-soft">{step.instruction}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {currentMode !== step.mode && (
              <button
                type="button"
                onClick={() => onNavigate(step.mode)}
                className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-xs text-paper"
              >
                <span>{step.actionLabel}</span>
                <ArrowRight className="size-3.5" aria-hidden />
              </button>
            )}
            {tour.stepIndex < DEMO_TOUR_STEPS.length - 1 && (
              <button
                type="button"
                onClick={() => {
                  const nextIdx = tour.stepIndex + 1;
                  const next = DEMO_TOUR_STEPS[nextIdx];
                  tour.setStep(nextIdx);
                  if (next && currentMode !== next.mode) onNavigate(next.mode);
                }}
                className="inline-flex min-h-10 items-center gap-1 whitespace-nowrap border border-line-strong bg-paper px-3 text-xs"
              >
                <span>Next step</span>
                <ArrowRight className="size-3.5" aria-hidden />
              </button>
            )}
          </div>
        </div>

        {tour.error && <p className="text-xs text-oxblood">{tour.error}</p>}
      </div>
    </section>
  );
}
