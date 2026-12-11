import type { Job } from "@/field/model";

export type MapLayerMode = "vector" | "hybrid" | "thermal";

export const LAYER_MODE_OPTIONS: Array<{ id: MapLayerMode; label: string; hint: string }> = [
  { id: "vector", label: "Vector", hint: "Clean road & parcel boundaries" },
  { id: "hybrid", label: "Hybrid Sat", hint: "Aerial imagery + road vectors" },
  { id: "thermal", label: "Thermal IR", hint: "Ironbow roof moisture & ΔT layer" },
];

/**
 * Classic FLIR Ironbow palette lookup (0 = ~62°F cool moisture/shade, 1 = ~148°F solar hotspot).
 */
export function ironbowRgba(t: number, alpha = 215): [number, number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [10, 6, 36]],
    [0.18, [54, 14, 108]],
    [0.38, [132, 26, 114]],
    [0.58, [202, 62, 54]],
    [0.78, [246, 142, 16]],
    [0.92, [252, 218, 72]],
    [1.0, [255, 253, 198]],
  ];

  for (let i = 0; i < stops.length - 1; i += 1) {
    const [p0, c0] = stops[i]!;
    const [p1, c1] = stops[i + 1]!;
    if (c >= p0 && c <= p1) {
      const u = (c - p0) / Math.max(1e-6, p1 - p0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * u),
        Math.round(c0[1] + (c1[1] - c0[1]) * u),
        Math.round(c0[2] + (c1[2] - c0[2]) * u),
        alpha,
      ];
    }
  }
  return [255, 253, 198, alpha];
}

function latLngToWorldFraction(lat: number, lon: number): { wx: number; wy: number } {
  const wx = (lon + 180) / 360;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clampedSin = Math.max(-0.9999, Math.min(0.9999, sinLat));
  const wy = 0.5 - Math.log((1 + clampedSin) / (1 - clampedSin)) / (4 * Math.PI);
  return { wx, wy };
}

function tilePixelToLatLng(tx: number, ty: number, zoom: number, u: number, v: number): { lat: number; lon: number } {
  const n = 2 ** zoom;
  const xNorm = (tx + u) / n;
  const yNorm = (ty + v) / n;
  const lon = xNorm * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * yNorm)));
  return { lat: (latRad * 180) / Math.PI, lon };
}

/**
 * Deterministic thermal irradiance & moisture-delta field evaluated at any lat/lon.
 * Produces warm asphalt/metal ridge peaks, cool TPO moisture ponding pockets, and storm hotspots near inspected parcels.
 */
export function sampleThermalIntensity(lat: number, lon: number, jobs: Job[]): number {
  const wave =
    0.5 +
    0.22 * Math.sin(lat * 420 + lon * 190) * Math.cos(lon * 340 - lat * 120) +
    0.11 * Math.sin(lat * 1150 - lon * 880);
  let heat = Math.max(0.14, Math.min(0.64, wave * 0.58));

  for (const job of jobs) {
    const dLat = (lat - job.lat) * 111320;
    const dLon = (lon - job.lon) * 111320 * Math.cos((job.lat * Math.PI) / 180);
    const distSq = dLat * dLat + dLon * dLon;
    if (distSq > 9500) continue; // > ~97 m away

    const isLowSlope = job.pitchRise < 2;
    // Outer roof thermal envelope (~18 m radius)
    const roofEnvelope = Math.exp(-distSq / (2 * 14 * 14));
    // Core ponding cool-spot (TPO holds moisture cool at dusk/solar contrast) vs ridge heat anomaly
    const anomalyOffsetLat = dLat - 2.2;
    const anomalyOffsetLon = dLon + 1.8;
    const coreDistSq = anomalyOffsetLat * anomalyOffsetLat + anomalyOffsetLon * anomalyOffsetLon;
    const anomalyPulse = Math.exp(-coreDistSq / (2 * 4.8 * 4.8));

    if (isLowSlope) {
      heat += roofEnvelope * 0.34;
      heat -= anomalyPulse * 0.42; // Cold entrained moisture anomaly inside warm TPO perimeter
    } else {
      heat += roofEnvelope * 0.32 + anomalyPulse * 0.28; // Lifted shingle / trapped attic heat plume
    }
  }

  return Math.max(0.03, Math.min(0.99, heat));
}

const thermalTileCache = new Map<string, string>();

/**
 * Generates an in-memory PNG data URL tile (compatible with Google Maps ImageMapType even offline in memory)
 * aligned accurately to real-world lat/lon coordinates of surveyed parcels.
 */
export function createGoogleThermalTileUrl(z: number, x: number, y: number, jobs: Job[]): string {
  const cacheKey = `${z}:${x}:${y}:${jobs.length}:${jobs[0]?.id ?? ""}`;
  const cached = thermalTileCache.get(cacheKey);
  if (cached) return cached;

  if (typeof document === "undefined") return "";
  const size = 96;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Quick proximity bounds check so distant tiles remain lightweight subtle atmospheric IR tint
  const topLeft = tilePixelToLatLng(x, y, z, 0, 0);
  const botRight = tilePixelToLatLng(x, y, z, 1, 1);
  const minLat = Math.min(topLeft.lat, botRight.lat) - 0.0025;
  const maxLat = Math.max(topLeft.lat, botRight.lat) + 0.0025;
  const minLon = Math.min(topLeft.lon, botRight.lon) - 0.0025;
  const maxLon = Math.max(topLeft.lon, botRight.lon) + 0.0025;

  const nearbyJobs = jobs.filter(
    (j) => j.lat >= minLat && j.lat <= maxLat && j.lon >= minLon && j.lon <= maxLon,
  );

  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const { lat, lon } = tilePixelToLatLng(x, y, z, u, v);
      const val = sampleThermalIntensity(lat, lon, nearbyJobs);
      const alpha = nearbyJobs.length > 0 ? 186 : 145;
      const [r, g, b, a] = ironbowRgba(val, alpha);
      const idx = (py * size + px) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL("image/png");
  if (thermalTileCache.size > 180) thermalTileCache.clear();
  thermalTileCache.set(cacheKey, url);
  return url;
}

/**
 * Draws an offline procedural high-contrast aerial ortho base directly inside PlatMap canvas
 * so Hybrid Sat mode works cleanly in cellular dead zones.
 */
export function drawOfflineHybridBase(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  toScreen: (nx: number, ny: number) => { x: number; y: number },
  zoom: number,
  jobs: Job[],
) {
  // Ortho terrain base
  ctx.fillStyle = "#202b22";
  ctx.fillRect(0, 0, w, h);

  // Subtle turf / urban parcel texture blocks
  const blocks = [
    { x: 0.06, y: 0.08, bw: 0.24, bh: 0.22, col: "#2a392b" },
    { x: 0.34, y: 0.09, bw: 0.28, bh: 0.2, col: "#253427" },
    { x: 0.66, y: 0.1, bw: 0.27, bh: 0.24, col: "#2d3c2e" },
    { x: 0.08, y: 0.36, bw: 0.25, bh: 0.25, col: "#263327" },
    { x: 0.36, y: 0.38, bw: 0.26, bh: 0.24, col: "#313d30" },
    { x: 0.66, y: 0.4, bw: 0.26, bh: 0.23, col: "#273528" },
    { x: 0.1, y: 0.66, bw: 0.34, bh: 0.24, col: "#2d382d" },
    { x: 0.48, y: 0.67, bw: 0.42, bh: 0.24, col: "#353f34" },
  ];

  for (const blk of blocks) {
    const p1 = toScreen(blk.x, blk.y);
    const p2 = toScreen(blk.x + blk.bw, blk.y + blk.bh);
    ctx.fillStyle = blk.col;
    ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
  }

  // Simulated canopy tree clusters for spatial realism
  const trees: [number, number, number][] = [
    [0.24, 0.22, 11],
    [0.29, 0.46, 13],
    [0.48, 0.28, 10],
    [0.77, 0.19, 14],
    [0.54, 0.78, 12],
    [0.84, 0.62, 13],
    [0.18, 0.74, 11],
  ];
  for (const [tx, ty, rad] of trees) {
    const p = toScreen(tx, ty);
    const r = rad * zoom;
    ctx.fillStyle = "rgba(18, 36, 20, 0.78)";
    ctx.beginPath();
    ctx.arc(p.x + 2, p.y + 3, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(52, 84, 48, 0.85)";
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Asphalt & commercial roadways
  const roads: Array<[[number, number], [number, number], number]> = [
    [[0.02, 0.32], [0.98, 0.34], 14],
    [[0.02, 0.63], [0.98, 0.64], 18],
    [[0.31, 0.02], [0.32, 0.98], 13],
    [[0.64, 0.02], [0.62, 0.98], 12],
  ];
  for (const [a, b, width] of roads) {
    const p1 = toScreen(a[0], a[1]);
    const p2 = toScreen(b[0], b[1]);
    ctx.strokeStyle = "rgba(56, 61, 58, 0.95)";
    ctx.lineWidth = width * Math.min(2, zoom);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    ctx.strokeStyle = "rgba(235, 224, 178, 0.42)";
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Photogrammetric rooftop Ortho footprints
  for (const job of jobs) {
    const c = toScreen(job.map.x, job.map.y);
    const rw = (job.pitchRise < 2 ? 32 : 24) * zoom;
    const rh = (job.pitchRise < 2 ? 20 : 16) * zoom;
    ctx.save();
    ctx.translate(c.x, c.y);
    // Drop shadow
    ctx.fillStyle = "rgba(8, 12, 9, 0.55)";
    ctx.fillRect(-rw / 2 + 4, -rh / 2 + 5, rw, rh);
    // Roof membrane / shingle tone
    ctx.fillStyle = job.pitchRise < 2 ? "#d6d7cf" : "#5e5750";
    ctx.fillRect(-rw / 2, -rh / 2, rw, rh);
    ctx.strokeStyle = "rgba(241, 242, 234, 0.65)";
    ctx.lineWidth = 1;
    ctx.strokeRect(-rw / 2, -rh / 2, rw, rh);
    if (job.pitchRise >= 2) {
      // Shaded north vs sunlit south facet ridge line
      ctx.fillStyle = "rgba(24, 22, 20, 0.25)";
      ctx.fillRect(-rw / 2, -rh / 2, rw, rh / 2);
      ctx.strokeStyle = "rgba(241, 242, 234, 0.7)";
      ctx.beginPath();
      ctx.moveTo(-rw / 2 + 3, 0);
      ctx.lineTo(rw / 2 - 3, 0);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Draws a FLIR Ironbow thermal infrared field across the PlatMap normalized coordinate space.
 */
export function drawOfflineThermalOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  screenToWorld: (sx: number, sy: number) => { nx: number; ny: number },
  jobs: Job[],
) {
  const step = 6;
  const cols = Math.ceil(w / step);
  const rows = Math.ceil(h / step);
  const off = document.createElement("canvas");
  off.width = cols;
  off.height = rows;
  const octx = off.getContext("2d");
  if (!octx) return;

  const img = octx.createImageData(cols, rows);
  const data = img.data;

  for (let row = 0; row < rows; row += 1) {
    const sy = row * step + step * 0.5;
    for (let col = 0; col < cols; col += 1) {
      const sx = col * step + step * 0.5;
      const { nx, ny } = screenToWorld(sx, sy);

      let heat = 0.24 + 0.08 * Math.sin(nx * 24 + ny * 14) * Math.cos(ny * 19 - nx * 11);

      for (const job of jobs) {
        const dx = nx - job.map.x;
        const dy = ny - job.map.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.028) continue;

        const roof = Math.exp(-d2 / 0.0022);
        const adx = dx - 0.012;
        const ady = dy + 0.009;
        const anomaly = Math.exp(-(adx * adx + ady * ady) / 0.00038);

        if (job.pitchRise < 2) {
          heat += roof * 0.42 - anomaly * 0.48; // Cool moisture pocket vs warm TPO sun load
        } else {
          heat += roof * 0.44 + anomaly * 0.3; // Sunlit pitched slope & ridge/flashing thermal anomaly
        }
      }

      const [r, g, b, a] = ironbowRgba(heat, 198);
      const idx = (row * cols + col) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  octx.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, w, h);
  ctx.restore();
}

export { latLngToWorldFraction };
