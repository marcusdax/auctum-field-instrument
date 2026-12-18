import { ArrowDown, ArrowRight, ChevronRight, Compass } from "lucide-react";
import { t, type SupportedLang } from "@/auctum/i18n";
import type { WizardTargetMode } from "@/components/auctum/OnboardingWizardOverlay";

export interface FieldAssistantWizardProps {
  currentLang: SupportedLang;
  currentMode: WizardTargetMode;
  onNavigate: (mode: WizardTargetMode) => void;
  onOpenWizard: (startStep?: number) => void;
}

const STEP_CARDS = [
  {
    stepIndex: 0,
    mode: "plot" as const,
    stepKey: "step1Short",
    titleKey: "startWalk",
    descKey: "startWalkDesc",
    arrowKey: "flowPlotToIntake",
  },
  {
    stepIndex: 1,
    mode: "intake" as const,
    stepKey: "step2Short",
    titleKey: "intakeQc",
    descKey: "intakeQcDesc",
    arrowKey: "flowIntakeToEudr",
  },
  {
    stepIndex: 2,
    mode: "audit" as const,
    stepKey: "step3Short",
    titleKey: "originAudit",
    descKey: "originAuditDesc",
    arrowKey: "flowEudrToPay",
  },
  {
    stepIndex: 3,
    mode: "pay" as const,
    stepKey: "step4Short",
    titleKey: "paymentAttest",
    descKey: "paymentAttestDesc",
    arrowKey: null,
  },
];

export function FieldAssistantWizard({
  currentLang,
  currentMode,
  onNavigate,
  onOpenWizard,
}: FieldAssistantWizardProps) {
  return (
    <aside
      aria-label="Step-by-step field assistant"
      className="no-print burlap-sack burlap-seam border-b px-4 py-4"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3.5">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="eyebrow text-ink">{t(currentLang, "stepGuideTitle")}</p>
            <p className="mt-0.5 text-sm font-medium text-ink-soft">
              {t(currentLang, "stepGuideSubtitle")}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenWizard(0)}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap border border-ink bg-ink px-4 text-xs font-semibold text-paper transition-colors hover:bg-ink-soft"
          >
            <Compass className="size-4 shrink-0" aria-hidden />
            <span>{t(currentLang, "openWizardBtn")}</span>
            <ArrowRight className="size-3.5 shrink-0 arrow-glide-x" aria-hidden />
          </button>
        </div>

        {/* 4 Sequential Steps Connected with Animated Guidance Arrows */}
        <div className="flex flex-col gap-1.5 lg:flex-row lg:items-stretch lg:gap-0">
          {STEP_CARDS.map((card, idx) => {
            const isLast = idx === STEP_CARDS.length - 1;
            const isCurrentMode = currentMode === card.mode;
            return (
              <div key={card.mode} className="contents">
                <div
                  className={`flex flex-1 flex-col justify-between border bg-paper p-3 transition-colors ${
                    isCurrentMode
                      ? "border-2 border-ink bg-elevated/70"
                      : "border-line-strong hover:border-ink"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(card.mode)}
                    className="group flex flex-1 flex-col justify-between text-left focus-visible:outline-none"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="stat font-semibold text-verified">
                          {t(currentLang, card.stepKey)}
                        </span>
                        <span className="stat text-sage group-hover:text-ink transition-colors">
                          {t(currentLang, "tapToStart")}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-ink group-hover:text-oxblood transition-colors">
                        {t(currentLang, card.titleKey)}
                      </p>
                      <p className="mt-1 text-xs leading-snug text-ink-soft">
                        {t(currentLang, card.descKey)}
                      </p>
                    </div>
                  </button>

                  <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenWizard(card.stepIndex)}
                      className="min-h-8 font-medium text-teal underline-offset-2 hover:underline whitespace-nowrap"
                    >
                      {t(currentLang, "openWizardBtn")}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate(card.mode)}
                      aria-label={t(currentLang, card.titleKey)}
                      className="inline-flex min-h-8 items-center gap-1 font-semibold text-ink hover:text-verified whitespace-nowrap"
                    >
                      <ArrowRight className="size-3.5 arrow-glide-x" aria-hidden />
                    </button>
                  </div>
                </div>

                {/* Animated Directional Guidance Arrow connecting sequential stages */}
                {!isLast && card.arrowKey && (
                  <>
                    {/* Desktop horizontal animated arrow connector */}
                    <div
                      className="hidden lg:flex flex-col items-center justify-center px-1.5 select-none"
                      aria-hidden="true"
                    >
                      <span className="stat text-[10px] font-medium text-sage whitespace-nowrap mb-1">
                        {t(currentLang, card.arrowKey)}
                      </span>
                      <div className="flex items-center">
                        <svg width="26" height="14" viewBox="0 0 26 14" className="overflow-visible">
                          <line
                            x1="0"
                            y1="7"
                            x2="18"
                            y2="7"
                            stroke="var(--color-verified)"
                            strokeWidth="2"
                            strokeLinecap="round"
                            className="flow-dash-line"
                          />
                        </svg>
                        <div className="-ml-1.5 flex items-center text-verified">
                          <ChevronRight className="size-3.5 chevron-wave-1" />
                          <ChevronRight className="-ml-2 size-3.5 chevron-wave-2" />
                        </div>
                      </div>
                    </div>

                    {/* Mobile vertical animated arrow connector */}
                    <div
                      className="flex lg:hidden items-center justify-center gap-1.5 py-0.5 select-none"
                      aria-hidden="true"
                    >
                      <ArrowDown className="size-3.5 text-verified arrow-glide-y" />
                      <span className="stat text-[11px] font-medium text-verified">
                        {t(currentLang, card.arrowKey)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
