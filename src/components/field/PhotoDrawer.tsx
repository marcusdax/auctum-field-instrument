import { useRef, useState } from "react";
import { Camera, ImagePlus, MapPin, ShieldCheck, Trash2, X } from "lucide-react";
import { digestBytesHex } from "@/field/chain";
import type { Fix, Job, SitePhoto, Walk } from "@/field/model";

async function compressSiteImage(file: File): Promise<{ dataUrl: string; sha256: string }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Could not initialize image canvas.");
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
  const b64 = dataUrl.split(",")[1] ?? "";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  const sha256 = await digestBytesHex(bytes);
  return { dataUrl, sha256 };
}

function readCurrentGnss(): Promise<{ lat: number; lon: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: Number(pos.coords.latitude.toFixed(6)), lon: Number(pos.coords.longitude.toFixed(6)) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 2500, maximumAge: 30000 },
    );
  });
}

export function PhotoDrawer({
  open,
  onClose,
  job,
  walk,
  fix,
  sealed,
  selectedPlane,
  onAddPhoto,
  onAppendSealedPhoto,
  onUpdateCaption,
  onRemovePhoto,
}: {
  open: boolean;
  onClose: () => void;
  job: Job;
  walk: Walk;
  fix: Fix;
  sealed: boolean;
  selectedPlane: string | null;
  onAddPhoto: (photo: SitePhoto) => void;
  onAppendSealedPhoto: (photo: SitePhoto) => Promise<void>;
  onUpdateCaption: (photoId: string, caption: string) => void;
  onRemovePhoto: (photoId: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [defaultCaption, setDefaultCaption] = useState("");

  if (!open) return null;

  const photos = walk.photos ?? [];

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || busy) return;
    setBusy(true);
    setStatusNote("");
    try {
      const liveCoords =
        fix.mode === "gnss" && fix.lat != null && fix.lon != null
          ? { lat: fix.lat, lon: fix.lon }
          : (await readCurrentGnss()) ?? { lat: job.lat, lon: job.lon };

      let seq = photos.length + 1;
      for (const file of Array.from(files).slice(0, 6)) {
        const { dataUrl, sha256 } = await compressSiteImage(file);
        const at = new Date().toISOString();
        const photo: SitePhoto = {
          id: `ph-${Date.now()}-${seq}`,
          seq,
          at,
          source: "upload",
          filename: file.name || `site-${seq}.jpg`,
          caption: defaultCaption.trim() || `${job.code} site inspection frame #${seq}`,
          dataUrl,
          sha256,
          pitchDeg: walk.pitchMeasuredDeg ?? null,
          bearingDeg: walk.compassBearingDeg ?? null,
          lat: liveCoords.lat,
          lon: liveCoords.lon,
          planeId: selectedPlane,
        };
        if (sealed) {
          await onAppendSealedPhoto(photo);
        } else {
          onAddPhoto(photo);
        }
        seq += 1;
      }
      setDefaultCaption("");
      setStatusNote(
        sealed
          ? "Photo hashed and appended directly into the sealed packet record chain."
          : "Photo geotagged, hashed (SHA-256), and queued for packet seal.",
      );
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : "Failed to process site photo.");
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-ink/40"
      role="dialog"
      aria-modal="true"
      aria-label="Site Photo Attachment Drawer"
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-line-strong bg-paper text-ink">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <p className="eyebrow">{job.code} · Evidentiary photo drawer</p>
            <h2 className="wordmark text-xl">Site photo attachments ({photos.length})</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo drawer"
            className="inline-flex min-h-11 min-w-11 items-center justify-center border border-line-strong bg-elevated text-ink"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="border-b border-line bg-elevated px-4 py-3 space-y-2.5">
          <label className="block text-xs text-sage">
            Attachment label or plane note (optional)
            <input
              type="text"
              maxLength={180}
              value={defaultCaption}
              onChange={(e) => setDefaultCaption(e.target.value)}
              placeholder={`e.g. ${selectedPlane ? `Plane ${selectedPlane.toUpperCase()} hail chalk square` : "Ridge cap / chimney flashing"}`}
              className="mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-sm text-ink"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex min-h-11 items-center justify-center gap-2 bg-ink px-3 text-xs font-medium text-paper disabled:opacity-40"
            >
              <Camera className="size-4" aria-hidden />
              <span>{busy ? "Hashing..." : "Take site photo"}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-11 items-center justify-center gap-2 border border-ink bg-paper px-3 text-xs font-medium text-ink disabled:opacity-40"
            >
              <ImagePlus className="size-4" aria-hidden />
              <span>{busy ? "Processing..." : "Upload from device"}</span>
            </button>
          </div>

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />

          <p className="text-xs text-sage">
            {sealed
              ? "Packet already sealed: new photos append directly as chained PHOTO records and refresh the Merkle root."
              : "Every photo is stamped with UTC timestamp, GNSS coordinates, and SHA-256 digest before entering the packet chain."}
          </p>
          {statusNote && <p className="stat text-xs text-verified">{statusNote}</p>}
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {photos.length === 0 ? (
            <div className="border border-line px-3 py-6 text-center text-sm text-sage">
              No site photos attached to {job.code} yet. Capture with rear camera or upload an inspection image above.
            </div>
          ) : (
            <ul className="space-y-3">
              {photos.map((photo) => (
                <li key={photo.id} className="border border-line bg-paper p-2.5">
                  <div className="flex gap-3">
                    <img
                      src={photo.dataUrl}
                      alt={photo.caption || photo.filename}
                      className="h-20 w-24 shrink-0 border border-line object-cover"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="stat text-xs font-medium text-ink">
                          #{photo.seq} · {photo.source.toUpperCase()}
                        </span>
                        <span className="stat text-[11px] text-sage">
                          {new Date(photo.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </span>
                      </div>
                      <p className="truncate text-xs text-sage">{photo.filename}</p>
                      <p className="stat flex items-center gap-1 text-[11px] text-teal">
                        <MapPin className="size-3 shrink-0" aria-hidden />
                        <span>
                          {photo.lat != null && photo.lon != null
                            ? `${photo.lat.toFixed(5)}, ${photo.lon.toFixed(5)}`
                            : `${job.lat.toFixed(4)}, ${job.lon.toFixed(4)}`}
                        </span>
                      </p>
                      <p className="stat flex items-center gap-1 text-[11px] text-verified">
                        <ShieldCheck className="size-3 shrink-0" aria-hidden />
                        <span>SHA {photo.sha256.slice(0, 18)}…</span>
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={240}
                      value={photo.caption}
                      disabled={sealed}
                      onChange={(e) => onUpdateCaption(photo.id, e.target.value)}
                      aria-label={`Caption for photo ${photo.seq}`}
                      className="min-h-9 flex-1 border border-line bg-elevated px-2 text-xs text-ink disabled:opacity-70"
                    />
                    {!sealed && (
                      <button
                        type="button"
                        onClick={() => onRemovePhoto(photo.id)}
                        aria-label={`Remove photo ${photo.seq}`}
                        className="inline-flex min-h-9 min-w-9 items-center justify-center border border-oxblood text-oxblood"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
