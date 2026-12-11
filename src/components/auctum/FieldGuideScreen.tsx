import { useState } from "react";
import { ArrowRight, BookOpen, CheckCircle2, Printer, ShieldAlert } from "lucide-react";
import consentImg from "@/assets/images/guide_consent_1797011745033.jpg";
import plotWalkImg from "@/assets/images/guide_plot_walk_1797011745512.jpg";
import intakeQcImg from "@/assets/images/guide_intake_qc_1797011744512.jpg";
import originAuditImg from "@/assets/images/guide_origin_audit_1797011746584.jpg";
import containerSealImg from "@/assets/images/guide_container_seal_1797011746318.jpg";

type TargetMode = "plot" | "intake" | "audit" | "pay" | "container" | "vault" | "memos" | "atlas";

type GuideStep = {
  number: string;
  id: string;
  title: string;
  station: string;
  targetMode: TargetMode;
  targetLabel: string;
  image: string;
  imageAlt: string;
  objective: string;
  checklist: string[];
  passGate: string;
  holdTrigger: string;
};

const GUIDE_STEPS: GuideStep[] = [
  {
    number: "01",
    id: "consent",
    title: "Read Consent Script & Assign Pseudonymous Codes",
    station: "Plots · Before GPS Walk",
    targetMode: "plot",
    targetLabel: "Open Plots (Consent)",
    image: consentImg,
    imageAlt: "Field collector reading printed Vietnamese/English FPIC consent script with coffee farmer before boundary survey.",
    objective:
      "Obtain Free, Prior, and Informed Consent (FPIC) in Vietnamese or English before capturing any coordinates, and isolate personal identity on the collector's paper register.",
    checklist: [
      "Read the spoken FPIC consent script aloud with the farmer so purpose, 31 Dec 2020 EUDR disclosure, and withdrawal rights are understood.",
      "Assign the farmer's pseudonymous register code (e.g. DL-0142) and your collector code (e.g. COL-07). Never type names or phone numbers into AUCTUM Field.",
      "Record consent method (spoken, signed, or thumbprint), language, and timestamp before opening GPS tracking.",
      "Use Practice Walk mode if demonstrating the instrument at a station or training day—practice seals are locked out of Firestore.",
    ],
    passGate: "Consent record hashed first in the 3-record SHA-256 plot chain with valid register codes.",
    holdTrigger: "Missing consent or any space/phone-like pattern in farmerRef blocks sealing immediately.",
  },
  {
    number: "02",
    id: "walk",
    title: "Walk Plot Perimeter & Enforce the 4 ha EUDR Polygon Rule",
    station: "Plots · GPS Boundary Survey",
    targetMode: "plot",
    targetLabel: "Start Plot Walk",
    image: plotWalkImg,
    imageAlt: "Coffee field collector holding rugged phone along coffee plot corner stakes displaying closed GPS polygon track.",
    objective:
      "Capture geodesic coordinates compliant with EUDR Article 9: full closed polygons for all plots ≥ 4.00 hectares, and single-point median readings (5 fixes) only for plots strictly below 4 ha.",
    checklist: [
      "Stand clear of dense tree canopy so GPS accuracy settles at ≤ 10 m; readings worse than 10 m are automatically rejected.",
      "Walk perimeter corners spaced at least 3 m apart. Use Undo last corner if you step off-line.",
      "Return within 15 m of corner #1 before finishing so the polygon closes without self-intersections.",
      "Verify declared vs. geodesic measured area before pressing Seal & Save—raw GeoJSON stays encrypted on the phone.",
    ],
    passGate: "Closed polygon (closure ≤ 15 m, no self-intersection) or 5+ median fixes for <4 ha, sealed with Merkle root.",
    holdTrigger: "Point geometry on a plot ≥ 4.00 ha triggers LARGE_PLOT_POINT and elevates Atlas EUDR risk.",
  },
  {
    number: "03",
    id: "intake",
    title: "Weigh Bagged Parchment, Pull 350 g Sample & Log Intake QC",
    station: "Intake · Station Buying Scale",
    targetMode: "intake",
    targetLabel: "Open Intake QC",
    image: intakeQcImg,
    imageAlt: "Coffee station intake bench with scale, digital moisture meter, 350 gram defect sorting tray, and sealed sample tag.",
    objective:
      "Link weighed delivery lots directly to verified origin plot IDs while checking parchment moisture, defect counts, foreign matter, and farm-gate $3.00/lb floor price compliance.",
    checklist: [
      "Link every accepted delivery lot to one or more sealed plot IDs from the local vault.",
      "Draw a representative 350 g sample into the sorting tray; inspect for mold, primary/secondary defects, and clean processing.",
      "Probe green/parchment moisture with a calibrated meter (10.5%–12.5% target) and record whole-gram net weight.",
      "Seal the intake packet on-device so later mixing or tampering breaks the chain link.",
    ],
    passGate: "Lot weight, moisture reading, linked plot IDs, and QC pass stamp chained into the Intake store.",
    holdTrigger: "Excess moisture or unlinked unmapped plots block EUDR clean status on downstream export summaries.",
  },
  {
    number: "04",
    id: "audit",
    title: "Run Origin Audit Checklist & Capture AI-Tagged Audio Memos",
    station: "Audit & Memos · Farm Inspection",
    targetMode: "memos",
    targetLabel: "Open Audio Memos",
    image: originAuditImg,
    imageAlt: "Coffee auditor examining field ledger, tree age boundary notes, and recording field voice memo.",
    objective:
      "Verify no deforestation after 31 December 2020, legal land tenure, zero child/forced labour, agrochemical safety, and fair payment pass-through receipts.",
    checklist: [
      "Walk edges looking for post-2020 clearing scars or young border plantings; mark EUDR, Fair Payment, and Post-Harvest checklists.",
      "Attach sha256-hashed failure photos when any critical or photoOnFail question is marked 'no' (without capturing farmer PII).",
      "In Memos, record a voice observation (Vietnamese or English) describing land history or storage conditions and click Transcribe & Tag with AI.",
      "Verify extracted EUDR / Crop / Quality / Labour tags and resolve any compliance flags before buyer release.",
    ],
    passGate: "All checklist items answered, required failure photos hashed, and voice memo tags audited.",
    holdTrigger: "Failing 'no_clearing_after_2020' triggers immediate stop-buy hold and High Risk in Atlas.",
  },
  {
    number: "05",
    id: "container",
    title: "Seal Export Container, Verify Vault Bulk & Flush to Firestore",
    station: "Container · Vault · Atlas",
    targetMode: "vault",
    targetLabel: "Open Evidence Vault",
    image: containerSealImg,
    imageAlt: "Stuffed shipping container doors with high-security bolt seal, QR lot manifest, and field tablet syncing to cloud.",
    objective:
      "Stuff verified lots into numbered export containers, verify Merkle seals across all sealed plots simultaneously, export the EUDR Compliance PDF, and flush packets to Firestore.",
    checklist: [
      "Record container seal number, QR lot manifest, and tamper-evident door photos in Container.",
      "Open Vault and click Verify all to verify SHA-256 chain links, geometry digests, and boundary overlaps across every plot at once.",
      "Download the offline A4 EUDR Compliance Summary PDF for EU importer Due Diligence Statements (DDS).",
      "Sign in with Google in Atlas and click Flush to Firestore—watch the header sync indicator pulse while packets upload.",
    ],
    passGate: "100% batch Merkle verification intact, zero overlap warnings, EUDR PDF archived, and Firestore queue empty.",
    holdTrigger: "Tampered record, boundary overlap, or unverified plot blocks export container clearance.",
  },
];

function IllustratedImage({ src, alt, stepNum }: { src: string; alt: string; stepNum: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex aspect-[16/10] w-full flex-col items-center justify-center border border-line bg-elevated p-4 text-center">
        <BookOpen className="size-8 text-sage" aria-hidden />
        <p className="eyebrow mt-2">Illustration Step {stepNum}</p>
        <p className="mt-1 max-w-sm text-xs text-sage">{alt}</p>
      </div>
    );
  }

  return (
    <div className="aspect-[16/10] w-full overflow-hidden border border-line bg-paper-warm">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
}

export function FieldGuideScreen({ onNavigate }: { onNavigate?: (mode: TargetMode) => void }) {
  const [activeStepId, setActiveStepId] = useState<string>("all");

  const visibleSteps =
    activeStepId === "all" ? GUIDE_STEPS : GUIDE_STEPS.filter((s) => s.id === activeStepId);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4">
      <header className="flex flex-col gap-3 border-b border-line pb-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow">Illustrated Field Manual · SOP 2026-12</p>
          <h1 className="wordmark text-3xl">Step-by-step operator field guide</h1>
          <p className="mt-1 max-w-3xl text-sm text-sage">
            Complete illustrated Standard Operating Procedure from FPIC consent and GPS perimeter walks through AI
            voice memo auditing, cryptographic vault verification, and Firestore synchronization.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-sm"
        >
          <Printer className="size-4" aria-hidden />
          <span>Print field manual</span>
        </button>
      </header>

      {/* Step Filter Bar */}
      <nav className="no-print flex flex-wrap gap-1.5" aria-label="Filter manual steps">
        <button
          type="button"
          onClick={() => setActiveStepId("all")}
          className={`min-h-11 border px-3 text-xs ${activeStepId === "all" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
        >
          All 5 SOP steps
        </button>
        {GUIDE_STEPS.map((step) => (
          <button
            key={step.id}
            type="button"
            onClick={() => setActiveStepId(step.id)}
            className={`min-h-11 border px-3 text-xs ${activeStepId === step.id ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
          >
            {step.number}. {step.id === "consent" ? "FPIC Consent" : step.id === "walk" ? "Plot Walk" : step.id === "intake" ? "Intake QC" : step.id === "audit" ? "Audit & Memos" : "Vault & Sync"}
          </button>
        ))}
      </nav>

      {/* Illustrated Step Cards */}
      <div className="flex flex-col gap-6">
        {visibleSteps.map((step) => (
          <article key={step.id} className="print-avoid-break border border-line bg-paper p-4 md:p-5">
            <div className="grid gap-5 md:grid-cols-12">
              <div className="md:col-span-5">
                <IllustratedImage src={step.image} alt={step.imageAlt} stepNum={step.number} />
                <p className="mt-2 stat text-xs text-sage">
                  Figure {step.number} · {step.station}
                </p>
              </div>

              <div className="flex flex-col justify-between gap-3 md:col-span-7">
                <div>
                  <p className="eyebrow">Step {step.number} · {step.station}</p>
                  <h2 className="wordmark mt-1 text-2xl">{step.title}</h2>
                  <p className="mt-2 text-sm text-ink-soft">{step.objective}</p>

                  <ol className="mt-3 flex flex-col gap-2">
                    {step.checklist.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-sm">
                        <span className="stat mt-0.5 inline-flex size-5 shrink-0 items-center justify-center border border-line-strong bg-elevated text-[11px] font-medium">
                          {idx + 1}
                        </span>
                        <span className="text-ink">{item}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-2">
                  <div className="border border-verified/40 bg-elevated/60 p-2.5 text-xs">
                    <p className="inline-flex items-center gap-1 font-medium text-verified">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
                      <span>Pass gate</span>
                    </p>
                    <p className="mt-1 text-ink-soft">{step.passGate}</p>
                  </div>
                  <div className="border border-oxblood/40 bg-paper-warm/70 p-2.5 text-xs">
                    <p className="inline-flex items-center gap-1 font-medium text-oxblood">
                      <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                      <span>Hold / block trigger</span>
                    </p>
                    <p className="mt-1 text-ink-soft">{step.holdTrigger}</p>
                  </div>
                </div>

                {onNavigate && (
                  <div className="no-print pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigate(step.targetMode)}
                      className="inline-flex min-h-11 items-center gap-1.5 border border-ink bg-ink px-3 text-sm text-paper"
                    >
                      <span>{step.targetLabel}</span>
                      <ArrowRight className="size-4" aria-hidden />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* Offline Cryptographic & EUDR Reference Matrix */}
      <section className="print-avoid-break border border-line bg-paper p-4">
        <p className="eyebrow">Instrument tolerances &amp; EUDR cutoff rules</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-sage">
                <th className="py-2 pr-3 font-medium">Rule / Gate</th>
                <th className="py-2 pr-3 font-medium">Field Requirement</th>
                <th className="py-2 font-medium">Enforcement Point</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line/60">
                <td className="py-2 pr-3 font-medium">Deforestation cutoff</td>
                <td className="stat py-2 pr-3">31 December 2020 (Reg. EU 2023/1115)</td>
                <td className="py-2">Origin Audit + Atlas Risk Desk</td>
              </tr>
              <tr className="border-b border-line/60">
                <td className="py-2 pr-3 font-medium">Polygon area threshold</td>
                <td className="stat py-2 pr-3">Mandatory closed polygon ≥ 4.00 ha</td>
                <td className="py-2">Plot Walk + EUDR PDF Summary</td>
              </tr>
              <tr className="border-b border-line/60">
                <td className="py-2 pr-3 font-medium">GPS precision &amp; closure</td>
                <td className="stat py-2 pr-3">≤ 10 m fix accuracy · ≤ 15 m closure gap</td>
                <td className="py-2">On-device Plot Walk guard</td>
              </tr>
              <tr className="border-b border-line/60">
                <td className="py-2 pr-3 font-medium">Privacy &amp; key custody</td>
                <td className="stat py-2 pr-3">AES-GCM device vault · zero PII in Firestore</td>
                <td className="py-2">Device Vault + Firestore Security Rules</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 font-medium">Payment floor</td>
                <td className="stat py-2 pr-3">$3.00 / lb green bean farm-gate baseline</td>
                <td className="py-2">Origin Audit + Payment Attestation</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
