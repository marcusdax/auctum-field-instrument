import { useEffect, useMemo, useState } from "react";
import { Calculator, Download, RotateCcw, Save, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { downloadTextFile } from "@/field/chain";
import type { AudioMemoRecord } from "@/auctum/audioMemo";
import {
  assessmentInputFromSealedPlot,
  deleteSavedRiskAssessment,
  evaluateOfflineEudrRisk,
  OFFLINE_RISK_PRESETS,
  readSavedRiskAssessments,
  saveOfflineRiskAssessment,
  type ConservationPractice,
  type GeometryComplianceKind,
  type OfflineRiskAssessment,
  type OfflineRiskInput,
  type SavedRiskAssessmentRecord,
  type SoilType,
  type TenureStatus,
  type ThreatBand,
} from "@/auctum/offlineRiskCalculator";
import type { SealedAudit } from "@/auctum/originAudit";
import type { SealedPlot } from "@/auctum/plotWalk";

const btn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-xs disabled:opacity-40";
const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-xs text-paper disabled:opacity-40";
const fieldInput = "mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-xs text-ink";

const BAND_TEXT: Record<ThreatBand, string> = {
  Low: "text-verified",
  Elevated: "text-review",
  High: "text-oxblood",
};

const BAND_HEX: Record<ThreatBand, string> = {
  Low: "var(--color-verified)",
  Elevated: "var(--color-review)",
  High: "var(--color-oxblood)",
};

export function OfflineRiskCalculator({
  plots,
  audits,
  memos,
  onAssessmentChange,
}: {
  plots: SealedPlot[];
  audits: SealedAudit[];
  memos: AudioMemoRecord[];
  onAssessmentChange?: (assessment: OfflineRiskAssessment) => void;
}) {
  const [input, setInput] = useState<OfflineRiskInput>(() => OFFLINE_RISK_PRESETS[0]!.input);
  const [selectedSource, setSelectedSource] = useState<string>("preset:dak-lak-basalt");
  const [savedList, setSavedList] = useState<SavedRiskAssessmentRecord[]>(() => readSavedRiskAssessments());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const assessment = useMemo(() => evaluateOfflineEudrRisk(input), [input]);

  useEffect(() => {
    onAssessmentChange?.(assessment);
  }, [assessment, onAssessmentChange]);

  const handleSourceSelect = (value: string) => {
    setSelectedSource(value);
    setStatusMsg(null);
    if (value.startsWith("preset:")) {
      const presetId = value.slice("preset:".length);
      const found = OFFLINE_RISK_PRESETS.find((p) => p.id === presetId);
      if (found) setInput(found.input);
      return;
    }
    if (value.startsWith("plot:")) {
      const plotId = value.slice("plot:".length);
      const plot = plots.find((p) => p.plotId === plotId);
      if (plot) {
        setInput(assessmentInputFromSealedPlot(plot, audits, memos));
      }
    }
  };

  const handleSaveOffline = () => {
    const updated = saveOfflineRiskAssessment(assessment);
    setSavedList(updated);
    setStatusMsg(`Saved offline assessment for ${assessment.label} on this device.`);
  };

  const handleExportJson = () => {
    const stamp = assessment.calculatedAt.slice(0, 10);
    const filename = `${(assessment.plotId ?? "offline-eudr-assessment").toLowerCase()}-${stamp}.json`;
    downloadTextFile(filename, JSON.stringify({ input, assessment }, null, 2), "application/json");
    setStatusMsg(`Exported offline EUDR risk assessment JSON (${filename}).`);
  };

  return (
    <section className="flex h-full flex-col justify-between border border-line bg-paper p-4" aria-label="Offline EUDR risk calculator">
      <div>
        {/* Header & Source Selector */}
        <div className="flex flex-col gap-3 border-b border-line pb-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="eyebrow">100% Client-Side · Zero Signal Required</p>
            <h2 className="wordmark mt-0.5 text-xl">Offline EUDR Soil &amp; Deforestation Risk Calculator</h2>
          </div>
          <label className="block text-xs text-sage md:min-w-64">
            Load sealed plot or corridor preset
            <select
              className={fieldInput}
              value={selectedSource}
              onChange={(e) => handleSourceSelect(e.target.value)}
            >
              <optgroup label="Corridor Baselines">
                {OFFLINE_RISK_PRESETS.map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
              {plots.length > 0 && (
                <optgroup label="Sealed Plots on Device">
                  {plots.map((pl) => (
                    <option key={pl.plotId} value={`plot:${pl.plotId}`}>
                      {pl.plotId} · {pl.farmerRef} {pl.demo ? "(Demo)" : ""}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        </div>

        {/* Real-Time Dual Index Readout */}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="border border-line bg-elevated/50 p-3">
            <div className="flex items-baseline justify-between gap-1">
              <p className="eyebrow">Soil Erosion Index</p>
              <span className={`stat text-xs font-medium ${BAND_TEXT[assessment.soilErosionBand]}`}>
                {assessment.soilErosionBand}
              </span>
            </div>
            <p className="stat mt-1 text-2xl text-ink">
              {assessment.soilErosionIndex}
              <span className="text-xs font-normal text-sage"> / 100</span>
            </p>
            <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1.5 h-1.5 w-full" aria-hidden="true">
              <rect width="100" height="6" fill="var(--color-paper-deep)" />
              <rect width={assessment.soilErosionIndex} height="6" fill={BAND_HEX[assessment.soilErosionBand]} />
            </svg>
            <p className="stat mt-1.5 text-xs text-sage">
              Est. {assessment.estimatedSoilLossTPerHaYr} t/ha/yr topsoil loss
            </p>
          </div>

          <div className="border border-line bg-elevated/50 p-3">
            <div className="flex items-baseline justify-between gap-1">
              <p className="eyebrow">Deforestation Threat</p>
              <span className={`stat text-xs font-medium ${BAND_TEXT[assessment.deforestationBand]}`}>
                {assessment.deforestationBand}
              </span>
            </div>
            <p className="stat mt-1 text-2xl text-ink">
              {assessment.deforestationThreatIndex}
              <span className="text-xs font-normal text-sage"> / 100</span>
            </p>
            <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1.5 h-1.5 w-full" aria-hidden="true">
              <rect width="100" height="6" fill="var(--color-paper-deep)" />
              <rect width={assessment.deforestationThreatIndex} height="6" fill={BAND_HEX[assessment.deforestationBand]} />
            </svg>
            <p className={`stat mt-1.5 text-xs font-medium ${BAND_TEXT[assessment.deforestationBand]}`}>
              EUDR: {assessment.eudrCutOffStatus}
            </p>
          </div>

          <div className="border border-line bg-elevated/50 p-3">
            <div className="flex items-baseline justify-between gap-1">
              <p className="eyebrow">Composite EUDR Threat</p>
              <span className={`stat text-xs font-medium ${BAND_TEXT[assessment.compositeBand]}`}>
                {assessment.compositeBand}
              </span>
            </div>
            <p className="stat mt-1 text-2xl text-ink">
              {assessment.compositeThreatIndex}
              <span className="text-xs font-normal text-sage"> / 100</span>
            </p>
            <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1.5 h-1.5 w-full" aria-hidden="true">
              <rect width="100" height="6" fill="var(--color-paper-deep)" />
              <rect width={assessment.compositeThreatIndex} height="6" fill={BAND_HEX[assessment.compositeBand]} />
            </svg>
            <p className="mt-1.5 text-xs text-sage">{assessment.region} · 65% EUDR / 35% Soil</p>
          </div>
        </div>

        {/* Interactive Parameter Grids */}
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {/* Left: Soil Erosion Terrain Inputs */}
          <div className="border border-line p-3">
            <p className="eyebrow">Soil Erosion &amp; Slope Factors</p>
            <div className="mt-2.5 flex flex-col gap-2.5">
              <label className="block text-xs">
                <span className="flex justify-between">
                  <span>Slope gradient</span>
                  <span className="stat font-medium">{input.slopePct}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={45}
                  step={1}
                  value={input.slopePct}
                  onChange={(e) => setInput((v) => ({ ...v, slopePct: Number(e.target.value) }))}
                  className="mt-1 w-full accent-ink"
                />
              </label>

              <label className="block text-xs">
                <span className="flex justify-between">
                  <span>Annual rainfall intensity</span>
                  <span className="stat font-medium">{input.annualRainfallMm} mm/yr</span>
                </span>
                <input
                  type="range"
                  min={800}
                  max={3600}
                  step={50}
                  value={input.annualRainfallMm}
                  onChange={(e) => setInput((v) => ({ ...v, annualRainfallMm: Number(e.target.value) }))}
                  className="mt-1 w-full accent-ink"
                />
              </label>

              <label className="block text-xs">
                <span className="flex justify-between">
                  <span>Shade &amp; ground canopy cover</span>
                  <span className="stat font-medium">{input.canopyCoverPct}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={95}
                  step={1}
                  value={input.canopyCoverPct}
                  onChange={(e) => setInput((v) => ({ ...v, canopyCoverPct: Number(e.target.value) }))}
                  className="mt-1 w-full accent-ink"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs">
                  Soil substrate
                  <select
                    className={fieldInput}
                    value={input.soilType}
                    onChange={(e) => setInput((v) => ({ ...v, soilType: e.target.value as SoilType }))}
                  >
                    <option value="volcanic_basalt">Volcanic basalt</option>
                    <option value="red_ferralsol">Red ferralsol</option>
                    <option value="clay_slate">Clay-slate slope</option>
                    <option value="sandy_loam">Sandy loam</option>
                  </select>
                </label>
                <label className="block text-xs">
                  Cover practice
                  <select
                    className={fieldInput}
                    value={input.conservationPractice}
                    onChange={(e) => setInput((v) => ({ ...v, conservationPractice: e.target.value as ConservationPractice }))}
                  >
                    <option value="contour_terrace_mulch">Contour terrace + mulch</option>
                    <option value="cover_crop">Cover crop</option>
                    <option value="bare_interrow">Bare inter-row</option>
                  </select>
                </label>
              </div>
            </div>
          </div>

          {/* Right: Deforestation Frontier & EUDR Inputs */}
          <div className="border border-line p-3">
            <p className="eyebrow">Deforestation &amp; EUDR Cutoff Factors</p>
            <div className="mt-2.5 flex flex-col gap-2.5">
              <label className="block text-xs">
                <span className="flex justify-between">
                  <span>Distance to natural forest edge</span>
                  <span className="stat font-medium">{input.forestEdgeDistanceM} m</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={3000}
                  step={20}
                  value={input.forestEdgeDistanceM}
                  onChange={(e) => setInput((v) => ({ ...v, forestEdgeDistanceM: Number(e.target.value) }))}
                  className="mt-1 w-full accent-ink"
                />
              </label>

              <label className="block text-xs">
                <span className="flex justify-between">
                  <span>Post-Dec 2020 tree cover loss</span>
                  <span className="stat font-medium">{input.post2020TreeLossPct.toFixed(1)}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={0.5}
                  value={input.post2020TreeLossPct}
                  onChange={(e) => setInput((v) => ({ ...v, post2020TreeLossPct: Number(e.target.value) }))}
                  className="mt-1 w-full accent-ink"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs">
                  Geometry record
                  <select
                    className={fieldInput}
                    value={input.geometryKind}
                    onChange={(e) => setInput((v) => ({ ...v, geometryKind: e.target.value as GeometryComplianceKind }))}
                  >
                    <option value="closed_polygon">Closed polygon</option>
                    <option value="point_under_4ha">Point (&lt; 4 ha)</option>
                    <option value="point_over_4ha">Point (≥ 4 ha)</option>
                  </select>
                </label>
                <label className="block text-xs">
                  Plot area (ha)
                  <input
                    type="number"
                    min={0.1}
                    max={100}
                    step={0.1}
                    className={fieldInput}
                    value={input.areaHa}
                    onChange={(e) => setInput((v) => ({ ...v, areaHa: Math.max(0.1, Number(e.target.value) || 0.1) }))}
                  />
                </label>
              </div>

              <label className="block text-xs">
                Land tenure documentation
                <select
                  className={fieldInput}
                  value={input.tenureStatus}
                  onChange={(e) => setInput((v) => ({ ...v, tenureStatus: e.target.value as TenureStatus }))}
                >
                  <option value="red_book_verified">Verified land certificate</option>
                  <option value="customary_attestation">Customary attestation</option>
                  <option value="disputed_or_missing">Disputed or missing</option>
                </select>
              </label>

              <div className="flex flex-wrap gap-4 pt-1 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={input.boundaryOverlap}
                    onChange={(e) => setInput((v) => ({ ...v, boundaryOverlap: e.target.checked }))}
                    className="size-4"
                  />
                  <span>Boundary overlap</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={input.burnScarOrClearingFlag}
                    onChange={(e) => setInput((v) => ({ ...v, burnScarOrClearingFlag: e.target.checked }))}
                    className="size-4"
                  />
                  <span>Burn scar / fresh clearing</span>
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Actionable Drivers & Mitigations */}
        <div className="mt-3 border border-line bg-paper-warm/60 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-ink">
            {assessment.compositeBand === "Low" ? (
              <ShieldCheck className="size-4 text-verified" aria-hidden />
            ) : (
              <ShieldAlert className="size-4 text-oxblood" aria-hidden />
            )}
            <span>Recommended Field Remedies · {assessment.label}</span>
          </div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-soft">
            {assessment.mitigations.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* Offline Persistence & Export Footer */}
      <div className="mt-4 border-t border-line pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} onClick={handleSaveOffline}>
              <Save className="size-3.5" aria-hidden />
              <span>Save Offline Assessment</span>
            </button>
            <button type="button" className={btn} onClick={handleExportJson}>
              <Download className="size-3.5" aria-hidden />
              <span>Export Risk JSON</span>
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => handleSourceSelect("preset:dak-lak-basalt")}
            >
              <RotateCcw className="size-3.5" aria-hidden />
              <span>Reset</span>
            </button>
          </div>
          <span className="stat text-xs text-sage">
            <Calculator className="mr-1 inline size-3.5" aria-hidden />
            {savedList.length} saved offline
          </span>
        </div>

        {statusMsg && (
          <p role="status" className="mt-2 text-xs text-verified">
            {statusMsg}
          </p>
        )}

        {savedList.length > 0 && (
          <div className="mt-3 border-t border-line pt-2.5">
            <p className="eyebrow">Recent Offline Assessments</p>
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {savedList.slice(0, 3).map((rec) => (
                <li
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line px-2.5 py-1.5 text-xs"
                >
                  <span className="stat text-ink">
                    {rec.label} · Soil {rec.soilErosionIndex}/100 · Defor {rec.deforestationThreatIndex}/100 ·{" "}
                    <span className={BAND_TEXT[rec.compositeBand]}>{rec.eudrCutOffStatus}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${rec.id}`}
                    onClick={() => setSavedList(deleteSavedRiskAssessment(rec.id))}
                    className="inline-flex min-h-8 items-center gap-1 text-sage hover:text-oxblood"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    <span>Remove</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
