import { useEffect, useState } from "react";
import { AlertTriangle, LocateFixed, Minus, Plus, WifiOff, X } from "lucide-react";
import type { ToolDefinition, ToolSnapshot } from "@/auctum/fieldTools";

export interface ToolActionSheetProps {
  tool: ToolDefinition | null;
  snapshot?: ToolSnapshot;
  farmId: string;
  online: boolean;
  onClose: () => void;
  onSubmit: (input: {
    toolId: ToolDefinition["toolId"];
    fieldId: string | null;
    payload: Record<string, string | number | boolean>;
    gpsFix: { lat: number; lon: number; accuracyM: number } | null;
    simulateConflict?: boolean;
  }) => Promise<void>;
}

export function ToolActionSheet({
  tool,
  snapshot,
  farmId,
  online,
  onClose,
  onSubmit,
}: ToolActionSheetProps) {
  const [values, setValues] = useState<Record<string, string | number | boolean>>({});
  const [fieldId, setFieldId] = useState("PLOT-261211-AB12");
  const [gpsFix, setGpsFix] = useState<{ lat: number; lon: number; accuracyM: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [gpsNote, setGpsNote] = useState<string | null>(null);
  const [simulateConflict, setSimulateConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!tool) return;
    const init: Record<string, string | number | boolean> = {};
    for (const f of tool.actionFields) {
      init[f.key] = f.defaultValue;
    }
    setValues(init);
    setGpsFix(null);
    setGpsNote(null);
    setSimulateConflict(false);
    setSubmitting(false);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool, onClose]);

  if (!tool) return null;

  const captureGps = () => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsFix({ lat: 12.666731, lon: 108.037219, accuracyM: 6 });
      setGpsNote("Saved offline reference fix (12.6667, 108.0372 · ±6 m)");
      return;
    }
    setLocating(true);
    setGpsNote(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsFix({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lon: Number(pos.coords.longitude.toFixed(6)),
          accuracyM: Math.round(pos.coords.accuracy),
        });
        setLocating(false);
      },
      () => {
        // Offline / desktop permission fallback with clear notice
        setGpsFix({ lat: 12.666731, lon: 108.037219, accuracyM: 8 });
        setGpsNote("Hardware GPS unavailable — attached cached plot centroid (±8 m).");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 4500, maximumAge: 60_000 },
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSubmit({
        toolId: tool.toolId,
        fieldId: fieldId.trim() || null,
        payload: values,
        gpsFix,
        simulateConflict,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/55 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tool-action-heading"
    >
      <form
        onSubmit={handleSave}
        className="flex max-h-[92vh] w-full max-w-xl flex-col border border-ink bg-paper text-ink shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-6">
          <div>
            <p className="eyebrow">
              {tool.name} · {farmId} · v{snapshot?.serverVersion ?? 1}
            </p>
            <h2 id="tool-action-heading" className="wordmark mt-0.5 text-2xl">
              {tool.actionTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cancel action"
            className="inline-flex size-12 shrink-0 items-center justify-center border border-line-strong bg-paper text-ink hover:border-ink"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>

        {!online && (
          <div className="flex items-center gap-2 border-b border-teal bg-elevated px-4 py-2 text-xs text-teal sm:px-6">
            <WifiOff className="size-4 shrink-0" aria-hidden />
            <span>Offline mode active — entry will be encrypted on device and synced automatically when online.</span>
          </div>
        )}

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
          <label className="block">
            <span className="eyebrow">Plot / Block Reference</span>
            <input
              type="text"
              value={fieldId}
              onChange={(e) => setFieldId(e.target.value)}
              className="stat mt-1 min-h-12 w-full border border-line-strong bg-paper px-3 text-sm text-ink"
            />
          </label>

          {tool.actionFields.map((spec) => {
            const val = values[spec.key] ?? spec.defaultValue;

            if (spec.kind === "select") {
              return (
                <div key={spec.key}>
                  <p className="eyebrow">{spec.label}</p>
                  <div className="mt-1.5 grid gap-1.5">
                    {(spec.options ?? []).map((opt) => {
                      const active = val === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setValues((prev) => ({ ...prev, [spec.key]: opt.value }))}
                          className={`min-h-12 border px-3 text-left text-sm font-medium transition-colors ${
                            active
                              ? "border-ink bg-ink text-paper"
                              : "border-line-strong bg-paper text-ink hover:bg-elevated"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }

            if (spec.kind === "stepper") {
              const num = Number(val) || 0;
              const min = spec.min ?? 0;
              const max = spec.max ?? 9999;
              const step = spec.step ?? 1;
              return (
                <div key={spec.key} className="border border-line bg-elevated/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="eyebrow">{spec.label}</span>
                    <span className="stat text-lg font-semibold text-ink">
                      {num} {spec.unit ?? ""}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setValues((prev) => ({ ...prev, [spec.key]: Math.max(min, num - step) }))
                      }
                      aria-label={`Decrease ${spec.label}`}
                      className="inline-flex min-h-12 items-center justify-center gap-1.5 border border-line-strong bg-paper text-sm font-semibold text-ink hover:border-ink"
                    >
                      <Minus className="size-4" aria-hidden />
                      <span>-{step}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setValues((prev) => ({ ...prev, [spec.key]: Math.min(max, num + step) }))
                      }
                      aria-label={`Increase ${spec.label}`}
                      className="inline-flex min-h-12 items-center justify-center gap-1.5 border border-line-strong bg-paper text-sm font-semibold text-ink hover:border-ink"
                    >
                      <Plus className="size-4" aria-hidden />
                      <span>+{step}</span>
                    </button>
                  </div>
                </div>
              );
            }

            if (spec.kind === "toggle") {
              const checked = Boolean(val);
              return (
                <button
                  key={spec.key}
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  onClick={() => setValues((prev) => ({ ...prev, [spec.key]: !checked }))}
                  className={`flex min-h-12 w-full items-center justify-between border px-3 text-sm font-medium ${
                    checked ? "border-verified bg-elevated text-ink" : "border-line-strong bg-paper text-ink"
                  }`}
                >
                  <span>{spec.label}</span>
                  <span className={`stat uppercase ${checked ? "text-verified" : "text-sage"}`}>
                    {checked ? "Yes" : "No"}
                  </span>
                </button>
              );
            }

            return (
              <label key={spec.key} className="block">
                <span className="eyebrow">{spec.label}</span>
                <input
                  type="text"
                  value={String(val ?? "")}
                  onChange={(e) => setValues((prev) => ({ ...prev, [spec.key]: e.target.value }))}
                  className="mt-1 min-h-12 w-full border border-line-strong bg-paper px-3 text-sm text-ink"
                />
              </label>
            );
          })}

          {tool.supportsGps && (
            <div className="border border-line bg-paper p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="eyebrow">GPS Coordinate Stamp</p>
                  <p className="stat mt-0.5 text-xs text-ink-soft">
                    {gpsFix
                      ? `${gpsFix.lat.toFixed(5)}, ${gpsFix.lon.toFixed(5)} · ±${gpsFix.accuracyM} m`
                      : "Optional 1-tap field fix"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={captureGps}
                  disabled={locating}
                  className="inline-flex min-h-12 shrink-0 items-center gap-2 whitespace-nowrap border border-line-strong bg-elevated px-3.5 text-sm font-medium text-ink hover:border-ink"
                >
                  <LocateFixed className="size-4" aria-hidden />
                  <span>{locating ? "Locating..." : gpsFix ? "Refresh GPS" : "Attach GPS"}</span>
                </button>
              </div>
              {gpsNote && <p className="mt-1.5 text-xs text-sage">{gpsNote}</p>}
            </div>
          )}

          {tool.conflictPolicy === "server_authoritative" && (
            <label className="flex min-h-12 cursor-pointer items-center gap-2.5 border border-line bg-paper-warm px-3 py-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={simulateConflict}
                onChange={(e) => setSimulateConflict(e.target.checked)}
                className="size-4 accent-oxblood"
              />
              <AlertTriangle className="size-4 shrink-0 text-review" aria-hidden />
              <span>
                Simulate concurrent office update (tests HTTP 207 version conflict resolution on next sync)
              </span>
            </label>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 whitespace-nowrap border border-line-strong bg-paper px-4 text-sm font-medium text-ink"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-12 whitespace-nowrap border border-ink bg-ink px-5 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-50"
          >
            {submitting
              ? "Saving..."
              : online
                ? "Save & Queue Sync"
                : "Save Offline (Encrypted)"}
          </button>
        </footer>
      </form>
    </div>
  );
}
