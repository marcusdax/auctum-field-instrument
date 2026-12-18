import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckSquare,
  CloudUpload,
  Download,
  FileJson,
  FileText,
  FolderArchive,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
} from "lucide-react";
import { downloadBlobFile, downloadTextFile } from "@/field/chain";
import { useAudioMemos } from "@/auctum/audioMemo";
import { verifyPlotsBulk, type BulkVerifySummary, type PlotVerifyItem } from "@/auctum/bulkVerify";
import { useDemoTour } from "@/auctum/demoTour";
import { buildEudrSummaryReport, intakePlotIds } from "@/auctum/eudrSummaryReport";
import { buildGeoJsonPackage, buildGeoJsonZipArchive } from "@/auctum/geojsonExport";
import { loadReportFonts } from "@/auctum/reportFonts";
import { verifySealedPlot, type SealedPlot } from "@/auctum/plotWalk";
import { usePlotWalk } from "@/auctum/plotStore";
import { useIntake } from "@/auctum/intakeStore";
import { useAudit } from "@/auctum/auditStore";
import { useContainers, usePayments } from "@/auctum/shippingStores";
import { useSyncStatus } from "@/auctum/syncStatus";

const btn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";

type VaultModeTarget = "plot" | "intake" | "audit" | "pay" | "container" | "atlas" | "memos" | "manual";

export function VaultScreen({ onNavigate }: { onNavigate?: (mode: VaultModeTarget) => void }) {
  const plots = usePlotWalk();
  const intakes = useIntake();
  const audits = useAudit();
  const payments = usePayments();
  const containers = useContainers();
  const memos = useAudioMemos();
  const sync = useSyncStatus();
  const tour = useDemoTour();

  useEffect(() => {
    void plots.hydrate();
    void intakes.hydrate();
    void audits.hydrate();
    void payments.hydrate();
    void containers.hydrate();
    void memos.hydrate();
  }, [plots.hydrate, intakes.hydrate, audits.hydrate, payments.hydrate, containers.hydrate, memos.hydrate]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [verifyingBulk, setVerifyingBulk] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkVerifySummary | null>(null);
  const [singleVerdicts, setSingleVerdicts] = useState<Record<string, PlotVerifyItem>>({});
  const [pdfBusy, setPdfBusy] = useState(false);
  const [geojsonBusy, setGeojsonBusy] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [vaultMsg, setVaultMsg] = useState<string | null>(null);

  // Keep selection valid if sealed plots change.
  const validSelected = useMemo(() => {
    const existing = new Set(plots.sealed.map((p) => p.plotId));
    return new Set([...selectedIds].filter((id) => existing.has(id)));
  }, [plots.sealed, selectedIds]);

  const selectedPlots = useMemo(
    () => plots.sealed.filter((p) => validSelected.has(p.plotId)),
    [plots.sealed, validSelected],
  );

  // Target set for PDF report: explicit selection, or all sealed plots when none selected.
  const reportTargetPlots = selectedPlots.length > 0 ? selectedPlots : plots.sealed;

  const stats = useMemo(() => {
    const real = plots.sealed.filter((p) => !p.demo);
    const totalHa = plots.sealed.reduce((sum, p) => sum + (p.measuredAreaHa ?? p.plot.declaredAreaHa ?? 0), 0);
    const eudrClean = plots.sealed.filter((p) => !p.demo && p.warnings.length === 0).length;
    return { total: plots.sealed.length, real: real.length, totalHa, eudrClean };
  }, [plots.sealed]);

  const togglePlot = (plotId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(plotId)) next.delete(plotId);
      else next.add(plotId);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(plots.sealed.map((p) => p.plotId)));
  const selectRealOnly = () => setSelectedIds(new Set(plots.sealed.filter((p) => !p.demo).map((p) => p.plotId)));
  const clearSelection = () => setSelectedIds(new Set());

  const runBulkVerify = async (targets: SealedPlot[]) => {
    if (targets.length === 0) return;
    setVaultError(null);
    setVaultMsg(null);
    setVerifyingBulk(true);
    try {
      const summary = await verifyPlotsBulk(targets);
      setBulkResult(summary);
      setSingleVerdicts((prev) => {
        const next = { ...prev };
        for (const item of summary.items) next[item.plotId] = item;
        return next;
      });
      tour.markBulkVerified();
    } catch (err) {
      setVaultError(`Bulk verification failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setVerifyingBulk(false);
    }
  };

  const handleExportGeoJson = async (asZip: boolean) => {
    if (reportTargetPlots.length === 0) return;
    setVaultError(null);
    setVaultMsg(null);
    setGeojsonBusy(true);
    try {
      const pkg = await buildGeoJsonPackage({
        plots: reportTargetPlots,
        intakes: intakes.sealed,
        audits: audits.sealed,
        memos: memos.memos,
        syncedPlotIds: sync.syncedPlotIds,
        exportedAt: new Date().toISOString(),
      });
      const archive = await buildGeoJsonZipArchive(pkg);
      if (asZip) {
        downloadBlobFile(archive.zipFilename, new Blob([archive.zipBytes as unknown as BlobPart], { type: "application/zip" }));
        setVaultMsg(
          `Downloaded GeoJSON ZIP package (${pkg.metadata.plotCount} plots, ${pkg.metadata.totalAreaHa.toFixed(2)} ha) with compliance CSV & manifest.`,
        );
      } else {
        downloadTextFile(archive.geojsonFilename, archive.geojsonText, "application/geo+json");
        setVaultMsg(
          `Exported standardized GeoJSON package for ${pkg.metadata.plotCount} plots (${pkg.metadata.compliantCount} EUDR compliant, ${pkg.metadata.totalAreaHa.toFixed(2)} ha).`,
        );
      }
      tour.markGeojsonExported();
    } catch (err) {
      setVaultError(`GeoJSON batch export failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGeojsonBusy(false);
    }
  };

  const handleDownloadEudrPdf = async () => {
    if (reportTargetPlots.length === 0) return;
    setVaultError(null);
    setVaultMsg(null);
    setPdfBusy(true);
    try {
      const verification = await verifyPlotsBulk(reportTargetPlots);
      setBulkResult(verification);
      setSingleVerdicts((prev) => {
        const next = { ...prev };
        for (const item of verification.items) next[item.plotId] = item;
        return next;
      });
      const fonts = await loadReportFonts();
      const nowIso = new Date().toISOString();
      const pdf = buildEudrSummaryReport(
        {
          plots: reportTargetPlots,
          intakes: intakes.sealed,
          audits: audits.sealed,
          containers: containers.sealed,
          verification,
          generatedAt: nowIso,
        },
        fonts,
      );
      const dateStamp = nowIso.slice(0, 10);
      downloadBlobFile(
        `auctum-eudr-compliance-${dateStamp}.pdf`,
        new Blob([pdf], { type: "application/pdf" }),
      );
      setVaultMsg(`Generated EUDR Compliance Summary PDF for ${reportTargetPlots.length} plot${reportTargetPlots.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setVaultError(`Could not generate EUDR PDF: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPdfBusy(false);
    }
  };

  if (plots.status === "loading") {
    return <p className="mx-auto max-w-5xl p-4 text-sm text-sage">Unlocking encrypted evidence vault…</p>;
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4">
      <header className="flex flex-col gap-3 border-b border-line pb-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow">Evidence Vault · On-device encrypted storage</p>
          <h1 className="wordmark text-3xl">Verify sealed plots &amp; export EUDR packages</h1>
          <p className="mt-1 max-w-3xl text-sm text-sage">
            Inspect sealed coffee plot records stored on this phone, run simultaneous cryptographic verification across multiple
            plots, and export standardized EUDR GeoJSON packages or A4 compliance PDFs.
          </p>
          {plots.storage && <p className="mt-1 stat text-xs text-sage">Key custody: {plots.storage}</p>}
        </div>
        <button
          type="button"
          className={tour.seeded ? btn : btnPrimary}
          disabled={tour.busy}
          onClick={() => {
            if (!tour.seeded) void tour.startDemo();
            else tour.setStep(tour.stepIndex);
          }}
        >
          <Play className="size-4" aria-hidden />
          <span>{tour.busy ? "Loading Demo…" : tour.seeded ? "Show Guided Demo" : "Load 6-Plot Demo"}</span>
        </button>
      </header>

      {/* Vault KPI Strip */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Vault totals">
        <div className="border border-line bg-paper p-3">
          <p className="eyebrow">Sealed plots</p>
          <p className="stat mt-1 text-2xl">{stats.total}</p>
          <p className="mt-0.5 text-xs text-sage">{stats.real} production · {stats.total - stats.real} practice</p>
        </div>
        <div className="border border-line bg-paper p-3">
          <p className="eyebrow">Mapped area</p>
          <p className="stat mt-1 text-2xl">{stats.totalHa.toFixed(2)} ha</p>
          <p className="mt-0.5 text-xs text-sage">Geodesic + declared</p>
        </div>
        <div className="border border-line bg-paper p-3">
          <p className="eyebrow">EUDR clean</p>
          <p className="stat mt-1 text-2xl">{stats.eudrClean}</p>
          <p className="mt-0.5 text-xs text-sage">No blocking checks or notes</p>
        </div>
        <div className="border border-line bg-paper p-3">
          <p className="eyebrow">Linked custody</p>
          <p className="stat mt-1 text-2xl">{intakes.sealed.length + audits.sealed.length + containers.sealed.length}</p>
          <p className="mt-0.5 text-xs text-sage">{intakes.sealed.length} lots · {audits.sealed.length} audits · {containers.sealed.length} containers</p>
        </div>
      </section>

      {vaultError && (
        <p role="alert" className="border border-oxblood bg-paper-warm p-3 text-sm text-oxblood">
          {vaultError}
        </p>
      )}
      {vaultMsg && (
        <p role="status" className="border border-verified bg-elevated p-3 text-sm text-verified">
          {vaultMsg}
        </p>
      )}

      {/* Bulk Verification & EUDR Report Toolbar */}
      <section className="border border-line bg-paper p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="eyebrow">Batch verification &amp; EUDR export</p>
            <p className="mt-1 text-xs text-sage">
              {selectedPlots.length > 0
                ? `${selectedPlots.length} of ${plots.sealed.length} plots selected for batch actions.`
                : plots.sealed.length > 0
                  ? `Select plots below, or verify and export all ${plots.sealed.length} sealed plots.`
                  : "Seal at least one plot in Plot Walk to enable batch verification and PDF export."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btn}
              disabled={plots.sealed.length === 0}
              onClick={selectAll}
            >
              Select all ({plots.sealed.length})
            </button>
            <button
              type="button"
              className={btn}
              disabled={stats.real === 0}
              onClick={selectRealOnly}
            >
              Production only ({stats.real})
            </button>
            <button
              type="button"
              className={btn}
              disabled={selectedPlots.length === 0}
              onClick={clearSelection}
            >
              Clear
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
          <button
            type="button"
            className={btnPrimary}
            disabled={plots.sealed.length === 0 || verifyingBulk}
            onClick={() => void runBulkVerify(selectedPlots.length > 0 ? selectedPlots : plots.sealed)}
          >
            <ShieldCheck className="size-4" aria-hidden />
            {verifyingBulk
              ? "Verifying chains…"
              : selectedPlots.length > 0
                ? `Verify selected (${selectedPlots.length})`
                : `Verify all (${plots.sealed.length})`}
          </button>
          <button
            type="button"
            className={btn}
            disabled={plots.sealed.length === 0 || geojsonBusy}
            onClick={() => void handleExportGeoJson(false)}
          >
            <FileJson className="size-4" aria-hidden />
            {geojsonBusy
              ? "Packaging GeoJSON…"
              : selectedPlots.length > 0
                ? `Export GeoJSON Package (${selectedPlots.length})`
                : `Export GeoJSON Package (${plots.sealed.length})`}
          </button>
          <button
            type="button"
            className={btn}
            disabled={plots.sealed.length === 0 || geojsonBusy}
            onClick={() => void handleExportGeoJson(true)}
          >
            <FolderArchive className="size-4" aria-hidden />
            {geojsonBusy ? "Zipping…" : "Download ZIP Package"}
          </button>
          <button
            type="button"
            className={btn}
            disabled={plots.sealed.length === 0 || pdfBusy}
            onClick={() => void handleDownloadEudrPdf()}
          >
            <FileText className="size-4" aria-hidden />
            {pdfBusy
              ? "Building EUDR PDF…"
              : selectedPlots.length > 0
                ? `Download EUDR PDF (${selectedPlots.length})`
                : `Download EUDR Summary PDF (${plots.sealed.length})`}
          </button>
          <button
            type="button"
            className={btn}
            disabled={stats.real === 0 || sync.flushing || !sync.online}
            onClick={async () => {
              setVaultError(null);
              setVaultMsg(null);
              try {
                if (!sync.authUser) {
                  await sync.signIn();
                }
                const targets = selectedPlots.length > 0 ? selectedPlots : plots.sealed;
                const res = await sync.flushPlots(targets);
                if (res.uploaded > 0 || res.alreadySynced > 0) {
                  setVaultMsg(`Firestore sync complete: ${res.uploaded} uploaded, ${res.alreadySynced} already synced.`);
                } else if (sync.flushError) {
                  setVaultError(sync.flushError);
                } else {
                  setVaultMsg("All selected production plots are already synchronized to Firestore.");
                }
              } catch (err) {
                setVaultError(`Firestore flush failed: ${err instanceof Error ? err.message : String(err)}`);
              }
            }}
          >
            <CloudUpload className="size-4" aria-hidden />
            {sync.flushing
              ? `Flushing ${sync.flushingCount}…`
              : sync.authUser
                ? "Flush to Firestore"
                : "Sign in & Sync to Firestore"}
          </button>
        </div>

        {/* Bulk Verification Verdict */}
        {bulkResult && (
          <div
            role="status"
            className={`mt-4 border p-3 ${
              bulkResult.allIntact ? "border-verified bg-elevated vault-verify-success" : "border-oxblood bg-paper-warm vault-tamper-shake"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={`inline-flex items-center gap-1.5 text-sm font-medium ${bulkResult.allIntact ? "text-verified" : "text-oxblood"}`}>
                {bulkResult.allIntact ? <ShieldCheck className="size-4" aria-hidden /> : <ShieldAlert className="size-4" aria-hidden />}
                <span>
                  {bulkResult.passed}/{bulkResult.total} plots cryptographically intact
                  {bulkResult.failed > 0 ? ` · ${bulkResult.failed} failed` : ""}
                  {bulkResult.overlapPairs.length > 0 ? ` · ${bulkResult.overlapPairs.length} boundary overlap${bulkResult.overlapPairs.length === 1 ? "" : "s"}` : ""}
                </span>
              </p>
              <span className="stat text-xs text-sage">
                Checked in {bulkResult.durationMs} ms · {new Date(bulkResult.checkedAt).toLocaleTimeString()}
              </span>
            </div>
            <p className="mt-1 stat break-all text-xs text-sage">
              Batch Merkle root: {bulkResult.batchMerkleRoot}
            </p>
            {bulkResult.overlapPairs.length > 0 && (
              <p className="mt-1 text-xs text-oxblood">
                Overlapping pairs: {bulkResult.overlapPairs.map(([a, b]) => `${a} ↔ ${b}`).join(", ")}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Sealed Plots Register */}
      {plots.sealed.length === 0 ? (
        <section className="border border-line bg-paper p-6 text-center">
          <p className="wordmark text-xl">No sealed coffee plots in the vault yet</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-sage">
            Record farmer consent and complete a boundary walk (or run the built-in practice walk) in Plots to seal your first
            EUDR plot record.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {onNavigate && (
              <button type="button" className={btnPrimary} onClick={() => onNavigate("plot")}>
                <span>Go to Plots</span>
                <ArrowRight className="size-4" aria-hidden />
              </button>
            )}
            <button
              type="button"
              className={btn}
              disabled={tour.busy}
              onClick={() => void tour.startDemo()}
            >
              <Play className="size-4" aria-hidden />
              <span>{tour.busy ? "Loading Demo…" : "Load Interactive 6-Plot Demo"}</span>
            </button>
          </div>
        </section>
      ) : (
        <section className="border border-line bg-paper p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="eyebrow">Sealed coffee plots · {plots.sealed.length}</p>
            <p className="stat text-xs text-sage">{validSelected.size} selected</p>
          </div>
          <ul className="mt-3 flex flex-col gap-3">
            {plots.sealed.map((s) => {
              const checked = validSelected.has(s.plotId);
              const verdict = singleVerdicts[s.plotId];
              const linkedLotCount = intakes.sealed.filter((i) => intakePlotIds(i).includes(s.plotId)).length;
              const linkedAuditCount = audits.sealed.filter((a) => a.plotIds.includes(s.plotId)).length;
              return (
                <li key={s.plotId} className={`border p-3 transition-colors ${checked ? "border-ink bg-elevated/60" : "border-line"}`}>
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      aria-label={`Select ${s.plotId}`}
                      onClick={() => togglePlot(s.plotId)}
                      className="inline-flex size-11 shrink-0 items-center justify-center border border-line-strong bg-paper text-ink"
                    >
                      {checked ? <CheckSquare className="size-5" aria-hidden /> : <Square className="size-5 text-sage" aria-hidden />}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="stat text-sm font-medium">{s.plotId}</p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-sage">
                          <span>{s.demo ? "Practice record" : s.warnings.length === 0 ? "EUDR clean" : `Notes: ${s.warnings.join(", ")}`}</span>
                          <span aria-hidden>·</span>
                          <span className="stat">{s.plot.geometry.kind}</span>
                          {!s.demo && (
                            <>
                              <span aria-hidden>·</span>
                              <span className={sync.syncedPlotIds.includes(s.plotId) ? "text-verified" : "text-review"}>
                                {sync.syncedPlotIds.includes(s.plotId) ? (sync.link ? "Sent to AUCTUM" : "Synced (Firestore)") : "Waiting on phone"}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <p className="mt-1 text-xs text-sage">
                        Farmer {s.farmerRef} · {s.measuredAreaHa === null ? `${s.plot.declaredAreaHa} ha (point)` : `${s.measuredAreaHa.toFixed(2)} ha measured`} · sealed{" "}
                        {new Date(s.sealedAt).toLocaleString()}
                        {linkedLotCount > 0 ? ` · ${linkedLotCount} intake lot${linkedLotCount === 1 ? "" : "s"}` : ""}
                        {linkedAuditCount > 0 ? ` · ${linkedAuditCount} audit${linkedAuditCount === 1 ? "" : "s"}` : ""}
                      </p>

                      <p className="mt-1 stat break-all text-xs text-sage">
                        Seal {s.merkleRoot.slice(0, 24)}… · Geo {s.geometrySha256.slice(0, 16)}…
                      </p>

                      {verdict && (
                        <p className={`mt-2 inline-flex items-center gap-1.5 text-xs ${verdict.ok ? "text-verified" : "text-oxblood"}`}>
                          {verdict.ok ? <ShieldCheck className="size-3.5 shrink-0" aria-hidden /> : <ShieldAlert className="size-3.5 shrink-0" aria-hidden />}
                          <span>{verdict.reason}</span>
                        </p>
                      )}

                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={btn}
                          onClick={async () => {
                            const v = await verifySealedPlot(s);
                            setSingleVerdicts((m) => ({
                              ...m,
                              [s.plotId]: {
                                plotId: s.plotId,
                                farmerRef: s.farmerRef,
                                demo: s.demo,
                                ok: v.ok,
                                reason: v.reason,
                                merkleRoot: s.merkleRoot,
                                geometrySha256: s.geometrySha256,
                                recordCount: s.records.length,
                                overlapPlotIds: [],
                                duplicateId: false,
                              },
                            }));
                          }}
                        >
                          <ShieldCheck className="size-4" aria-hidden /> Verify
                        </button>
                        <button
                          type="button"
                          className={btn}
                          onClick={() => downloadTextFile(`${s.plotId}.geojson`, s.geojson, "application/geo+json")}
                        >
                          <Download className="size-4" aria-hidden /> GeoJSON
                        </button>
                        <button
                          type="button"
                          className={btn}
                          onClick={() =>
                            downloadTextFile(
                              `${s.plotId}-evidence.json`,
                              JSON.stringify(
                                {
                                  plotId: s.plotId,
                                  merkleRoot: s.merkleRoot,
                                  geometrySha256: s.geometrySha256,
                                  records: s.records,
                                },
                                null,
                                2,
                              ),
                              "application/json",
                            )
                          }
                        >
                          <Download className="size-4" aria-hidden /> Evidence
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Other Vault Records Overview */}
      <section className="border border-line bg-paper p-4">
        <p className="eyebrow">Other sealed records on this device</p>
        <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
          {(
            [
              { mode: "intake", label: "Intake QC lots", count: intakes.sealed.length },
              { mode: "audit", label: "Origin audits", count: audits.sealed.length },
              { mode: "pay", label: "Payment attestations", count: payments.sealed.length },
              { mode: "container", label: "Containers", count: containers.sealed.length },
            ] as const
          ).map((item) => (
            <button
              key={item.mode}
              type="button"
              onClick={() => onNavigate?.(item.mode)}
              className="flex min-h-11 flex-col items-start justify-between border border-line bg-elevated/50 p-3 text-left hover:border-line-strong"
            >
              <span className="text-xs text-sage">{item.label}</span>
              <span className="stat mt-1 text-lg">{item.count}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
