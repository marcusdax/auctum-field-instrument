import { useEffect, useRef, useState } from "react";
import { Camera, Compass, Lock, VideoOff } from "lucide-react";
import { digestHex } from "@/field/chain";
import { riseOverTwelveLabel, type CaptureThumb, type Fix, type Job, type Walk } from "@/field/model";

export function PhoneCameraRig({
  job,
  walk,
  fix,
  consented,
  onCapture,
  onLockPitch,
}: {
  job: Job;
  walk: Walk;
  fix: Fix;
  consented: boolean;
  onCapture: (thumb: CaptureThumb) => void;
  onLockPitch: (deg: number | null, bearingDeg?: number | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [capturing, setCapturing] = useState(false);

  // Clinometer & compass state (live DeviceOrientation or manual field sight)
  const [liveTilt, setLiveTilt] = useState<number>(26.6);
  const [liveBearing, setLiveBearing] = useState<number>(182);
  const [sensorSource, setSensorSource] = useState<"device" | "manual">("manual");
  const [needsPermission, setNeedsPermission] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ctor = window.DeviceOrientationEvent as
      | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<PermissionState | string> })
      | undefined;
    if (typeof ctor?.requestPermission === "function") setNeedsPermission(true);

    const onOrient = (event: DeviceOrientationEvent) => {
      if (event.beta == null) return;
      const pitch = Math.max(0.5, Math.min(55, Math.abs(event.beta)));
      setLiveTilt(Number(pitch.toFixed(1)));
      if (event.alpha != null) {
        setLiveBearing(Math.round((360 - event.alpha) % 360));
      }
      setSensorSource("device");
    };

    window.addEventListener("deviceorientation", onOrient);
    return () => window.removeEventListener("deviceorientation", onOrient);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const toggleCamera = async () => {
    if (cameraOn) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraOn(false);
      setCameraError("");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera API unavailable in this browser. Offline test-plate frame capture stays active.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 960 }, height: { ideal: 540 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraOn(true);
      setCameraError("");
    } catch {
      setCameraError("Camera permission blocked or no rear lens found. Use offline reticle capture below.");
    }
  };

  const armSensors = async () => {
    const ctor = window.DeviceOrientationEvent as
      | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> })
      | undefined;
    if (ctor?.requestPermission) {
      const result = await ctor.requestPermission();
      if (result === "granted") setNeedsPermission(false);
    }
  };

  const snapFrame = async () => {
    if (!consented || capturing) return;
    setCapturing(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const seq = (walk.captures?.length ?? 0) + 1;
      const at = new Date().toISOString();

      if (cameraOn && videoRef.current && videoRef.current.readyState >= 2) {
        ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "rgb(23 35 29 / 0.72)";
        ctx.fillRect(0, canvas.height - 28, canvas.width, 28);
        ctx.fillStyle = "#f1f2ea";
        ctx.font = "500 10px 'IBM Plex Mono', monospace";
        ctx.fillText(
          `${job.code} · F${seq} · ${riseOverTwelveLabel(liveTilt)} · ${liveBearing}°`,
          8,
          canvas.height - 10,
        );
      } else {
        // Deterministic offline reticle frame plate
        ctx.fillStyle = "#17231d";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = "rgb(241 242 234 / 0.16)";
        for (let x = 0; x <= canvas.width; x += 32) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, canvas.height);
          ctx.stroke();
        }
        for (let y = 0; y <= canvas.height; y += 32) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(canvas.width, y);
          ctx.stroke();
        }
        // Sight horizon tilted by measured angle
        const cx = canvas.width / 2;
        const cy = canvas.height / 2 - 6;
        const rad = (liveTilt * Math.PI) / 180;
        ctx.strokeStyle = "#8c2f22";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - Math.cos(rad) * 70, cy + Math.sin(rad) * 70);
        ctx.lineTo(cx + Math.cos(rad) * 70, cy - Math.sin(rad) * 70);
        ctx.stroke();

        ctx.strokeStyle = "#f1f2ea";
        ctx.lineWidth = 1;
        ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
        ctx.fillStyle = "#f1f2ea";
        ctx.font = "500 11px 'IBM Plex Mono', monospace";
        ctx.fillText(`${job.code} · FIELD PLATE #${seq}`, 18, 28);
        ctx.fillStyle = "#d5dac6";
        ctx.font = "400 10px 'IBM Plex Mono', monospace";
        ctx.fillText(`PITCH ${riseOverTwelveLabel(liveTilt)} (${liveTilt.toFixed(1)}°) · AZ ${liveBearing}°`, 18, canvas.height - 28);
        ctx.fillText(
          fix.mode === "gnss" ? `GNSS ${fix.lat?.toFixed(4)}, ${fix.lon?.toFixed(4)}` : "OFFLINE CELLULAR DEAD-ZONE",
          18,
          canvas.height - 14,
        );
      }

      const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
      const digest = await digestHex(`${job.id}:${seq}:${at}:${liveTilt}:${dataUrl.slice(0, 128)}`);
      onCapture({
        seq,
        at,
        mode: cameraOn ? "camera" : "plate",
        dataUrl,
        hashPrefix: digest.slice(0, 12),
        pitchDeg: liveTilt,
        bearingDeg: liveBearing,
        lat: fix.mode === "gnss" ? (fix.lat ?? null) : null,
        lon: fix.mode === "gnss" ? (fix.lon ?? null) : null,
      });
    } finally {
      setCapturing(false);
    }
  };

  const captures = walk.captures ?? [];

  return (
    <div className="grid gap-3 border border-line p-3 lg:grid-cols-2">
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="eyebrow">Phone optical capture</p>
          <button
            type="button"
            onClick={() => void toggleCamera()}
            className="inline-flex min-h-9 items-center gap-1.5 border border-line-strong bg-elevated px-2.5 text-xs whitespace-nowrap shrink-0"
          >
            {cameraOn ? <VideoOff className="size-3.5" aria-hidden /> : <Camera className="size-3.5" aria-hidden />}
            <span>{cameraOn ? "Stop camera" : "Rear camera"}</span>
          </button>
        </div>

        <div className="relative mt-2 aspect-video w-full overflow-hidden border border-line-strong bg-navy">
          <video ref={videoRef} playsInline muted className={`h-full w-full object-cover ${cameraOn ? "block" : "hidden"}`} />
          {!cameraOn && (
            <div className="flex h-full flex-col justify-between p-3 text-paper">
              <div className="flex justify-between text-[11px] font-mono">
                <span>RETICLE STANDBY</span>
                <span>{job.code}</span>
              </div>
              <div className="flex items-center justify-center">
                <div className="relative h-14 w-36 border border-paper/30">
                  <div
                    className="absolute inset-x-2 top-1/2 h-0.5 bg-oxblood"
                    style={{ transform: `rotate(${-liveTilt * 0.45}deg)` }}
                  />
                </div>
              </div>
              <div className="flex justify-between text-[11px] font-mono text-paper-deep">
                <span>{riseOverTwelveLabel(liveTilt)}</span>
                <span>{liveBearing}°</span>
              </div>
            </div>
          )}
        </div>

        {cameraError && <p className="mt-1.5 text-xs text-review">{cameraError}</p>}

        <button
          type="button"
          disabled={!consented || capturing || walk.frames >= job.frameTarget}
          onClick={() => void snapFrame()}
          className="mt-2 min-h-11 w-full bg-ink px-3 text-sm font-medium text-paper disabled:opacity-40"
        >
          {!consented
            ? "Record consent first"
            : walk.frames >= job.frameTarget
              ? "Target frames captured"
              : capturing
                ? "Hashing frame..."
                : cameraOn
                  ? "Snap keyframe + SHA-256"
                  : "Capture stamped field frame"}
        </button>

        {captures.length > 0 && (
          <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
            {captures.map((cap) => (
              <div key={cap.seq} className="w-28 shrink-0 border border-line bg-paper">
                <img src={cap.dataUrl} alt={`Captured field frame ${cap.seq} for ${job.code}`} className="h-16 w-full object-cover" />
                <p className="stat px-1.5 py-1 text-[10px] text-sage">
                  #{cap.seq} · {cap.hashPrefix.slice(0, 8)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col justify-between border-t border-line pt-3 lg:border-l lg:border-t-0 lg:pl-3 lg:pt-0">
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="eyebrow">Phone clinometer &amp; compass</p>
            <span className="stat text-xs text-sage">{sensorSource === "device" ? "LIVE GYRO" : "SIGHT SLIDER"}</span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-px border border-line bg-line">
            <div className="bg-paper p-2.5">
              <p className="eyebrow">Slope sight</p>
              <p className="stat mt-1 text-xl text-ink">{riseOverTwelveLabel(liveTilt)}</p>
              <p className="stat text-xs text-sage">{liveTilt.toFixed(1)}°</p>
            </div>
            <div className="bg-paper p-2.5">
              <p className="eyebrow">Bearing</p>
              <p className="stat mt-1 flex items-center gap-1.5 text-xl text-ink">
                <Compass className="size-4 text-sage" aria-hidden />
                <span>{liveBearing}°</span>
              </p>
              <p className="stat text-xs text-sage">{bearingCardinal(liveBearing)} ridge axis</p>
            </div>
          </div>

          <label className="mt-3 block text-xs text-sage" htmlFor="clinometer-slider">
            Manual sighting adjustment (edge of phone aligned to fascia/gable)
            <input
              id="clinometer-slider"
              type="range"
              min={1}
              max={50}
              step={0.5}
              value={liveTilt}
              onChange={(e) => {
                setSensorSource("manual");
                setLiveTilt(Number(e.target.value));
              }}
              className="mt-1.5 w-full"
            />
          </label>
        </div>

        <div className="mt-3 space-y-2">
          {needsPermission && (
            <button
              type="button"
              onClick={() => void armSensors()}
              className="min-h-11 w-full border border-line-strong px-3 text-sm"
            >
              Arm iOS orientation sensor
            </button>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onLockPitch(liveTilt, liveBearing)}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 border border-ink bg-elevated px-3 text-sm font-medium text-ink"
            >
              <Lock className="size-3.5" aria-hidden />
              <span>
                {walk.pitchMeasuredDeg != null
                  ? `Locked ${riseOverTwelveLabel(walk.pitchMeasuredDeg)}`
                  : `Lock ${riseOverTwelveLabel(liveTilt)}`}
              </span>
            </button>
            {walk.pitchMeasuredDeg != null && (
              <button
                type="button"
                onClick={() => onLockPitch(null, null)}
                className="min-h-11 border border-line-strong px-3 text-xs text-sage"
              >
                Reset
              </button>
            )}
          </div>
          <p className="text-xs text-sage">
            Locking clinometer pitch updates takeoff area and writes the measured slope into the SHA-256 ATTEST record.
          </p>
        </div>
      </div>
    </div>
  );
}

function bearingCardinal(deg: number): string {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8] ?? "N";
}
