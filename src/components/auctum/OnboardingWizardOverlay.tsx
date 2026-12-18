import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Compass,
  FileCheck2,
  MapPin,
  ShieldCheck,
  X,
} from "lucide-react";
import { LANGUAGE_LABELS, t, type SupportedLang } from "@/auctum/i18n";

export type WizardTargetMode =
  | "home"
  | "plot"
  | "intake"
  | "audit"
  | "pay"
  | "container"
  | "vault"
  | "memos"
  | "atlas"
  | "research"
  | "manual";

export interface OnboardingWizardOverlayProps {
  open: boolean;
  initialStep?: number;
  currentLang: SupportedLang;
  onSelectLang: (lang: SupportedLang) => void;
  onClose: () => void;
  onNavigate: (mode: WizardTargetMode) => void;
}

interface WizardStepSpec {
  index: number;
  shortKey: string;
  titleKey: string;
  leadKey: string;
  checks: [string, string, string];
  arrowLabelKey?: string;
  ctaKey: string;
  targetMode: WizardTargetMode;
  icon: typeof MapPin;
}

const WIZARD_STEPS: WizardStepSpec[] = [
  {
    index: 0,
    shortKey: "wizardS1Short",
    titleKey: "wizardS1Title",
    leadKey: "wizardS1Lead",
    checks: ["wizardS1Check1", "wizardS1Check2", "wizardS1Check3"],
    arrowLabelKey: "wizardS1ArrowLabel",
    ctaKey: "wizardS1Cta",
    targetMode: "plot",
    icon: MapPin,
  },
  {
    index: 1,
    shortKey: "wizardS2Short",
    titleKey: "wizardS2Title",
    leadKey: "wizardS2Lead",
    checks: ["wizardS2Check1", "wizardS2Check2", "wizardS2Check3"],
    arrowLabelKey: "wizardS2ArrowLabel",
    ctaKey: "wizardS2Cta",
    targetMode: "plot",
    icon: Compass,
  },
  {
    index: 2,
    shortKey: "wizardS3Short",
    titleKey: "wizardS3Title",
    leadKey: "wizardS3Lead",
    checks: ["wizardS3Check1", "wizardS3Check2", "wizardS3Check3"],
    arrowLabelKey: "wizardS3ArrowLabel",
    ctaKey: "wizardS3Cta",
    targetMode: "audit",
    icon: ShieldCheck,
  },
  {
    index: 3,
    shortKey: "wizardS4Short",
    titleKey: "wizardS4Title",
    leadKey: "wizardS4Lead",
    checks: ["wizardS4Check1", "wizardS4Check2", "wizardS4Check3"],
    ctaKey: "wizardS4Cta",
    targetMode: "vault",
    icon: FileCheck2,
  },
];

function AnimatedGuidanceArrowHorizontal({
  label,
  active,
  completed,
}: {
  label: string;
  active: boolean;
  completed: boolean;
}) {
  const strokeColor = active || completed ? "var(--color-verified)" : "var(--color-sage)";
  return (
    <div
      className="hidden lg:flex flex-col items-center justify-center px-1 select-none"
      aria-hidden="true"
    >
      <span
        className={`stat text-[10px] font-medium whitespace-nowrap mb-1 ${
          active ? "text-verified" : completed ? "text-ink-soft" : "text-sage"
        }`}
      >
        {label}
      </span>
      <div className="flex items-center">
        <svg width="46" height="18" viewBox="0 0 46 18" className="overflow-visible">
          <line
            x1="0"
            y1="9"
            x2="34"
            y2="9"
            stroke={strokeColor}
            strokeWidth={active ? "2.5" : "2"}
            strokeLinecap="round"
            className="flow-dash-line"
          />
          <g className={active ? "arrow-glide-x" : ""}>
            <path
              d="M28 3 L37 9 L28 15"
              fill="none"
              stroke={strokeColor}
              strokeWidth={active ? "2.5" : "2"}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </svg>
        <div className="-ml-2 flex items-center text-verified">
          <ChevronRight
            className={`size-3.5 ${active ? "chevron-wave-1 text-verified" : "text-sage/60"}`}
          />
          <ChevronRight
            className={`-ml-2 size-3.5 ${active ? "chevron-wave-2 text-verified" : "text-sage/40"}`}
          />
        </div>
      </div>
    </div>
  );
}

function AnimatedGuidanceArrowVertical({
  label,
  active,
}: {
  label: string;
  active: boolean;
}) {
  const strokeColor = active ? "var(--color-verified)" : "var(--color-sage)";
  return (
    <div className="flex lg:hidden items-center justify-center gap-2 py-0.5 select-none" aria-hidden="true">
      <svg width="20" height="26" viewBox="0 0 20 26" className="overflow-visible">
        <line
          x1="10"
          y1="0"
          x2="10"
          y2="18"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          className="flow-dash-line"
        />
        <g className={active ? "arrow-glide-y" : ""}>
          <path
            d="M4 13 L10 21 L16 13"
            fill="none"
            stroke={strokeColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
      <span className={`stat text-[11px] font-medium ${active ? "text-verified" : "text-sage"}`}>
        {label}
      </span>
    </div>
  );
}

export function OnboardingWizardOverlay({
  open,
  initialStep = 0,
  currentLang,
  onSelectLang,
  onClose,
  onNavigate,
}: OnboardingWizardOverlayProps) {
  const [stepIndex, setStepIndex] = useState(initialStep);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (open) {
      setStepIndex(Math.min(Math.max(initialStep, 0), WIZARD_STEPS.length - 1));
    }
  }, [open, initialStep]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const currentStep = WIZARD_STEPS[stepIndex] ?? WIZARD_STEPS[0];
  const nextStep = WIZARD_STEPS[stepIndex + 1];
  const CurrentIcon = currentStep.icon;
  const isRtl = currentLang === "ar";

  const toggleCheck = (key: string) => {
    setCheckedItems((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-wizard-title"
      dir={isRtl ? "rtl" : "ltr"}
    >
      <div className="wizard-enter burlap-sack flex max-h-[94vh] w-full max-w-5xl flex-col border-2 border-ink text-ink shadow-2xl">
        {/* Burlap Stitched Top Bar */}
        <header className="burlap-seam flex flex-col gap-3 border-b bg-paper/90 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="min-w-0">
            <p className="eyebrow text-oxblood">{t(currentLang, "wizardOverlayEyebrow")}</p>
            <h2
              id="onboarding-wizard-title"
              className="wordmark mt-0.5 text-xl sm:text-2xl text-ink"
            >
              {t(currentLang, "wizardOverlayTitle")}
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-ink-soft">
              {t(currentLang, "wizardOverlaySubtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="sr-only" htmlFor="wizard-lang-select">
              {t(currentLang, "languageLabel")}
            </label>
            <select
              id="wizard-lang-select"
              value={currentLang}
              onChange={(e) => onSelectLang(e.target.value as SupportedLang)}
              className="min-h-11 border border-line-strong bg-paper px-2.5 text-xs font-medium text-ink"
            >
              {(Object.keys(LANGUAGE_LABELS) as SupportedLang[]).map((code) => {
                const meta = LANGUAGE_LABELS[code];
                return (
                  <option key={code} value={code}>
                    {meta.flag} {meta.native} ({meta.originRegion})
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              onClick={onClose}
              aria-label={t(currentLang, "wizardClose")}
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap border border-line-strong bg-paper px-3 text-xs font-semibold text-ink hover:border-ink"
            >
              <X className="size-4" aria-hidden />
              <span>{t(currentLang, "wizardClose")}</span>
            </button>
          </div>
        </header>

        {/* Scrollable Burlap Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* Interactive Pipeline Map with Animated Directional Guidance Arrows */}
          <div
            className="border border-line-strong bg-paper/85 p-3 sm:p-4"
            aria-label="Plot mapping to EUDR compliance flow"
          >
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between">
              {WIZARD_STEPS.map((step, idx) => {
                const StepIcon = step.icon;
                const isActive = idx === stepIndex;
                const isPast = idx < stepIndex;
                const isLast = idx === WIZARD_STEPS.length - 1;

                return (
                  <div key={step.shortKey} className="contents">
                    <button
                      type="button"
                      onClick={() => setStepIndex(idx)}
                      className={`flex min-h-14 flex-1 items-center gap-2.5 border px-3 py-2 text-left transition-all ${
                        isActive
                          ? "border-2 border-verified bg-elevated shadow-sm"
                          : isPast
                            ? "border-verified/60 bg-paper text-ink"
                            : "border-line-strong bg-paper/90 text-ink-soft hover:border-ink"
                      }`}
                    >
                      <span
                        className={`flex size-8 shrink-0 items-center justify-center border text-xs font-bold stat ${
                          isActive
                            ? "border-verified bg-verified text-paper"
                            : isPast
                              ? "border-verified bg-elevated text-verified"
                              : "border-line-strong bg-paper-warm text-ink"
                        }`}
                      >
                        {isPast ? <Check className="size-4" aria-hidden /> : idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-ink truncate">
                          {t(currentLang, step.shortKey)}
                        </p>
                        <p className="stat text-[11px] text-sage truncate">
                          {step.arrowLabelKey ? t(currentLang, step.arrowLabelKey) : t(currentLang, "wizardS4ArrowLabel")}
                        </p>
                      </div>
                      <StepIcon
                        className={`size-4 shrink-0 ${
                          isActive || isPast ? "text-verified" : "text-sage"
                        }`}
                        aria-hidden
                      />
                    </button>

                    {!isLast && step.arrowLabelKey && (
                      <>
                        <AnimatedGuidanceArrowHorizontal
                          label={t(currentLang, step.arrowLabelKey)}
                          active={idx === stepIndex}
                          completed={idx < stepIndex}
                        />
                        <AnimatedGuidanceArrowVertical
                          label={t(currentLang, step.arrowLabelKey)}
                          active={idx === stepIndex}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Step Plain-Language Hand-Holding Panel */}
          <div className="mt-4 grid gap-4 lg:grid-cols-[1.35fr_0.9fr]">
            <section className="border border-line-strong bg-paper p-4 sm:p-5">
              <div className="flex items-center gap-2 text-xs text-verified font-semibold">
                <CurrentIcon className="size-4 shrink-0" aria-hidden />
                <span className="stat uppercase tracking-wider">
                  {t(currentLang, "wizardStepCount")} {stepIndex + 1} {t(currentLang, "wizardOf")} {WIZARD_STEPS.length}
                </span>
              </div>

              <h3 className="wordmark mt-2 text-2xl text-ink">
                {t(currentLang, currentStep.titleKey)}
              </h3>

              <p className="mt-2.5 text-sm leading-relaxed text-ink-soft">
                {t(currentLang, currentStep.leadKey)}
              </p>

              <div className="mt-4 space-y-2 border-t border-line pt-4">
                {currentStep.checks.map((checkKey, idx) => {
                  const stateKey = `${currentStep.index}-${idx}`;
                  const checked = Boolean(checkedItems[stateKey]);
                  return (
                    <button
                      key={checkKey}
                      type="button"
                      onClick={() => toggleCheck(stateKey)}
                      aria-pressed={checked}
                      className={`flex min-h-12 w-full items-start gap-3 border p-3 text-left transition-colors ${
                        checked
                          ? "border-verified bg-elevated/80 text-ink"
                          : "border-line bg-paper-warm/45 text-ink hover:border-line-strong"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex size-5 shrink-0 items-center justify-center border text-xs font-bold stat ${
                          checked
                            ? "border-verified bg-verified text-paper"
                            : "border-line-strong bg-paper text-ink"
                        }`}
                      >
                        {checked ? <Check className="size-3.5" aria-hidden /> : idx + 1}
                      </span>
                      <span className="text-sm font-medium leading-snug">
                        {t(currentLang, checkKey)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate(currentStep.targetMode);
                  }}
                  className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap border border-ink bg-ink px-5 text-sm font-semibold text-paper hover:bg-ink-soft"
                >
                  <span>{t(currentLang, currentStep.ctaKey)}</span>
                  <ArrowRight className="size-4" aria-hidden />
                </button>
              </div>
            </section>

            {/* Right Column: Live Cause & Effect Visual Connection Card */}
            <aside className="burlap-canvas flex flex-col justify-between border border-line-strong p-4 sm:p-5">
              <div>
                <p className="eyebrow text-ink">
                  {t(currentLang, "flowToNext")}
                </p>

                <div className="mt-3 border border-line-strong bg-paper p-3.5">
                  <div className="flex items-center gap-2">
                    <span className="flex size-7 shrink-0 items-center justify-center bg-ink text-xs font-bold text-paper stat">
                      {stepIndex + 1}
                    </span>
                    <p className="text-sm font-semibold text-ink">
                      {t(currentLang, currentStep.shortKey)}
                    </p>
                  </div>
                </div>

                {/* Animated Directional Connector showing causality */}
                <div className="my-2 flex flex-col items-center justify-center py-2" aria-hidden="true">
                  <div className="flex items-center gap-2 text-verified">
                    <div className="flex flex-col items-center">
                      <ArrowDown className="size-4 chevron-down-1" />
                      <ArrowDown className="-mt-2 size-4 chevron-down-2" />
                      <ArrowDown className="-mt-2 size-4 chevron-down-3" />
                    </div>
                    <span className="stat text-xs font-semibold">
                      {currentStep.arrowLabelKey
                        ? t(currentLang, currentStep.arrowLabelKey)
                        : t(currentLang, "wizardS4ArrowLabel")}
                    </span>
                  </div>
                </div>

                {nextStep ? (
                  <button
                    type="button"
                    onClick={() => setStepIndex(nextStep.index)}
                    className="flex min-h-14 w-full items-center justify-between gap-2 border-2 border-verified bg-elevated p-3.5 text-left transition-colors hover:bg-paper"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex size-7 shrink-0 items-center justify-center bg-verified text-xs font-bold text-paper stat">
                        {nextStep.index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink truncate">
                          {t(currentLang, nextStep.shortKey)}
                        </p>
                        <p className="text-xs text-verified truncate">
                          {t(currentLang, "wizardNext")}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="size-4 shrink-0 text-verified arrow-glide-x" aria-hidden />
                  </button>
                ) : (
                  <div className="border-2 border-verified bg-elevated p-3.5">
                    <div className="flex items-center gap-2 text-verified">
                      <CheckCircle2 className="size-5 shrink-0" aria-hidden />
                      <span className="text-sm font-semibold">EUDR Export Ready</span>
                    </div>
                    <p className="mt-1 text-xs text-ink-soft">
                      {t(currentLang, "vaultSubtitle")}
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-line pt-3 text-xs text-ink-soft">
                <p className="stat text-ink">{t(currentLang, "syncOffline")}</p>
                <p className="mt-0.5">{t(currentLang, "tagline")}</p>
              </div>
            </aside>
          </div>
        </div>

        {/* Bottom Wizard Controls (Thumb-Friendly) */}
        <footer className="burlap-seam flex items-center justify-between gap-3 border-t bg-paper/95 px-4 py-3 sm:px-6">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap border border-line-strong bg-paper px-4 text-sm font-medium text-ink hover:border-ink disabled:opacity-40"
          >
            <ArrowLeft className="size-4" aria-hidden />
            <span>{t(currentLang, "wizardBack")}</span>
          </button>

          <span className="stat text-xs text-sage whitespace-nowrap">
            {stepIndex + 1} / {WIZARD_STEPS.length}
          </span>

          {stepIndex < WIZARD_STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(WIZARD_STEPS.length - 1, i + 1))}
              className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap border border-ink bg-ink px-5 text-sm font-semibold text-paper hover:bg-ink-soft"
            >
              <span>{t(currentLang, "wizardNext")}</span>
              <ArrowRight className="size-4 arrow-glide-x" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate("plot");
              }}
              className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap border border-verified bg-verified px-5 text-sm font-semibold text-paper"
            >
              <CheckCircle2 className="size-4" aria-hidden />
              <span>{t(currentLang, "wizardFinish")}</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
