/**
 * Offline Vector Tile Engine & IndexedDB Tile Cache for remote coffee origins.
 *
 * Works with zero cellular coverage: synthesizes topological/vector map tiles
 * (terrain contours, hydrology, road corridors, buying-station reference hubs,
 * coordinate graticules) directly onto 256x256 canvases and persists encoded
 * tile blobs inside IndexedDB (`auctum-offline-tiles-v1`) for instant
 * Leaflet GridLayer playback without network requests.
 */
import type { LatLon } from "./eudrPlot";
import { plotCentroid } from "./atlasRisk";
import type { SealedPlot } from "./plotWalk";

export const TILE_DB_NAME = "auctum-offline-tiles-v1";
export const TILE_STORE_NAME = "vector_tiles";
const TILE_META_KEY = "auctum-vector-tile-meta-v1";

export type TileCacheStats = {
  tileCount: number;
  totalBytes: number;
  lastCachedAt: string | null;
  regions: string[];
};

export type VectorFeaturePolyline = {
  name: string;
  kind: "river" | "road" | "contour" | "border";
  points: [number, number][]; // [lat, lon]
};

export type VectorPlaceNode = {
  name: string;
  lat: number;
  lon: number;
  kind: "hub" | "station";
};

/** Built-in lightweight vector cartography for key remote coffee origins. */
export const ORIGIN_VECTOR_LINES: VectorFeaturePolyline[] = [
  // Rivers & watersheds
  {
    name: "Srepok River Corridor",
    kind: "river",
    points: [
      [12.35, 108.15],
      [12.52, 108.02],
      [12.66, 107.92],
      [12.78, 107.82],
      [12.95, 107.68],
    ],
  },
  {
    name: "Krong Ana Basin",
    kind: "river",
    points: [
      [12.48, 108.42],
      [12.46, 108.22],
      [12.50, 108.05],
    ],
  },
  {
    name: "Dong Nai Headwaters",
    kind: "river",
    points: [
      [11.98, 108.45],
      [11.82, 108.28],
      [11.62, 108.08],
      [11.48, 107.82],
    ],
  },
  {
    name: "Ayun & Ba River",
    kind: "river",
    points: [
      [14.22, 108.35],
      [14.02, 108.22],
      [13.84, 108.45],
    ],
  },
  // Arterial highland roads
  {
    name: "QL14 Highland Corridor",
    kind: "road",
    points: [
      [11.92, 107.64],
      [12.22, 107.76],
      [12.67, 108.04],
      [12.95, 108.22],
      [13.52, 108.08],
      [13.98, 108.00],
      [14.35, 108.01],
    ],
  },
  {
    name: "QL27 / QL20 Da Lat Link",
    kind: "road",
    points: [
      [12.67, 108.04],
      [12.38, 108.18],
      [12.05, 108.28],
      [11.94, 108.44],
      [11.55, 107.81],
    ],
  },
  {
    name: "QL26 East Ridge",
    kind: "road",
    points: [
      [12.67, 108.04],
      [12.71, 108.38],
      [12.74, 108.72],
    ],
  },
  // Forest-buffer elevation ridges (EUDR priority frontier zones)
  {
    name: "Chu Yang Sin Escarpment",
    kind: "contour",
    points: [
      [12.34, 108.28],
      [12.42, 108.42],
      [12.46, 108.58],
      [12.36, 108.66],
      [12.24, 108.45],
      [12.34, 108.28],
    ],
  },
  {
    name: "Bi Doup Nui Ba Ridge",
    kind: "contour",
    points: [
      [12.08, 108.48],
      [12.18, 108.64],
      [12.04, 108.74],
      [11.94, 108.60],
      [12.08, 108.48],
    ],
  },
  {
    name: "Yok Don Buffer Edge",
    kind: "contour",
    points: [
      [12.78, 107.52],
      [12.96, 107.62],
      [12.92, 107.82],
      [12.74, 107.76],
      [12.78, 107.52],
    ],
  },
  {
    name: "Kon Ka Kinh Frontier",
    kind: "contour",
    points: [
      [14.12, 108.24],
      [14.28, 108.36],
      [14.18, 108.52],
      [14.04, 108.40],
      [14.12, 108.24],
    ],
  },
];

export const ORIGIN_VECTOR_NODES: VectorPlaceNode[] = [
  { name: "Buôn Ma Thuột", lat: 12.6667, lon: 108.0372, kind: "hub" },
  { name: "Ea H'leo Station", lat: 13.185, lon: 108.21, kind: "station" },
  { name: "Đà Lạt", lat: 11.9404, lon: 108.4583, kind: "hub" },
  { name: "Bảo Lộc / Di Linh", lat: 11.55, lon: 108.05, kind: "station" },
  { name: "Gia Nghĩa", lat: 12.0042, lon: 107.6907, kind: "hub" },
  { name: "Pleiku", lat: 13.9833, lon: 108.0, kind: "hub" },
  { name: "Kon Tum", lat: 14.3498, lon: 108.0005, kind: "hub" },
  { name: "Sơn La", lat: 21.3256, lon: 103.9188, kind: "hub" },
];

export function latLonToTile(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

export function tileToBbox(x: number, y: number, zoom: number): {
  north: number;
  south: number;
  west: number;
  east: number;
} {
  const n = 2 ** zoom;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
  return { north, south, west, east };
}

export function latLonToTilePixel(
  lat: number,
  lon: number,
  tileX: number,
  tileY: number,
  zoom: number,
  tileSize = 256,
): { px: number; py: number } {
  const n = 2 ** zoom;
  const worldX = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const worldY = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return {
    px: (worldX - tileX) * tileSize,
    py: (worldY - tileY) * tileSize,
  };
}

export function tileKey(z: number, x: number, y: number): string {
  return `v1:${z}/${x}/${y}`;
}

/** Deterministic pseudo-topographic contour lines inside any tile so remote zones always show readable relief. */
function drawSyntheticContours(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  z: number,
  size: number,
) {
  ctx.save();
  ctx.strokeStyle = "rgba(109, 89, 45, 0.14)";
  ctx.lineWidth = 1;
  const seed = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0;
  for (let i = 0; i < 3; i++) {
    const phase = ((seed >> (i * 5)) & 31) / 31;
    const baseY = size * (0.2 + i * 0.28 + (phase - 0.5) * 0.12);
    ctx.beginPath();
    for (let sx = 0; sx <= size; sx += 16) {
      const wave =
        Math.sin((sx / size) * Math.PI * 2 + phase * 6.28 + i) * 14 +
        Math.cos((sx / size) * Math.PI + (x + y) * 0.7) * 8;
      if (sx === 0) ctx.moveTo(sx, baseY + wave);
      else ctx.lineTo(sx, baseY + wave);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawOfflineVectorTile(
  canvas: HTMLCanvasElement,
  coords: { x: number; y: number; z: number },
  size = 256,
): void {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const { x, y, z } = coords;
  const bbox = tileToBbox(x, y, z);

  // Paper topological background
  ctx.fillStyle = "#F1F2EA";
  ctx.fillRect(0, 0, size, size);

  // Subtle terrain contours
  drawSyntheticContours(ctx, x, y, z, size);

  // Sub-grid lines (quarter-tile ticks)
  ctx.strokeStyle = "rgba(23, 35, 29, 0.06)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (size / 4) * i;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Tile border
  ctx.strokeStyle = "rgba(23, 35, 29, 0.11)";
  ctx.strokeRect(0.5, 0.5, size - 1, size - 1);

  // Built-in regional vector hydrology, corridors, and forest-frontier contours
  for (const line of ORIGIN_VECTOR_LINES) {
    ctx.save();
    if (line.kind === "river") {
      ctx.strokeStyle = "rgba(26, 102, 102, 0.42)";
      ctx.lineWidth = z >= 12 ? 3 : 2;
    } else if (line.kind === "road") {
      ctx.strokeStyle = "rgba(109, 89, 45, 0.55)";
      ctx.lineWidth = z >= 12 ? 2.2 : 1.5;
      ctx.setLineDash([6, 4]);
    } else {
      ctx.strokeStyle = "rgba(39, 105, 59, 0.36)";
      ctx.fillStyle = "rgba(39, 105, 59, 0.07)";
      ctx.lineWidth = 1.4;
    }

    ctx.beginPath();
    line.points.forEach(([lat, lon], idx) => {
      const { px, py } = latLonToTilePixel(lat, lon, x, y, z, size);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (line.kind === "contour") ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Place nodes
  for (const node of ORIGIN_VECTOR_NODES) {
    const { px, py } = latLonToTilePixel(node.lat, node.lon, x, y, z, size);
    if (px < -40 || px > size + 40 || py < -20 || py > size + 20) continue;

    ctx.save();
    ctx.fillStyle = node.kind === "hub" ? "#17231D" : "#526055";
    ctx.beginPath();
    ctx.arc(px, py, node.kind === "hub" ? 3.5 : 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = node.kind === "hub" ? "600 10px 'IBM Plex Mono', monospace" : "500 9px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#17231D";
    ctx.fillText(node.name, px + 6, py + 3);
    ctx.restore();
  }

  // Tile coordinate stamp in corner
  ctx.fillStyle = "rgba(82, 96, 85, 0.55)";
  ctx.font = "9px 'IBM Plex Mono', monospace";
  ctx.fillText(`${bbox.north.toFixed(2)}°N ${bbox.west.toFixed(2)}°E · z${z}`, 6, size - 6);
}

function openTileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(TILE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TILE_STORE_NAME)) {
        db.createObjectStore(TILE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open offline tile store"));
  });
}

export async function readCachedVectorTile(key: string): Promise<Blob | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const db = await openTileDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(TILE_STORE_NAME, "readonly");
      const req = tx.objectStore(TILE_STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function writeCachedVectorTile(key: string, blob: Blob): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openTileDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TILE_STORE_NAME, "readwrite");
      tx.objectStore(TILE_STORE_NAME).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore cache write failure if private browsing forbids IDB
  }
}

export async function getTileCacheStats(): Promise<TileCacheStats> {
  let lastCachedAt: string | null = null;
  let regions: string[] = [];
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(TILE_META_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { lastCachedAt?: string; regions?: string[] };
        lastCachedAt = parsed.lastCachedAt ?? null;
        regions = Array.isArray(parsed.regions) ? parsed.regions : [];
      }
    } catch {
      // ignore meta errors
    }
  }
  if (typeof indexedDB === "undefined") {
    return { tileCount: 0, totalBytes: 0, lastCachedAt, regions };
  }
  try {
    const db = await openTileDb();
    return await new Promise<TileCacheStats>((resolve, reject) => {
      const tx = db.transaction(TILE_STORE_NAME, "readonly");
      const store = tx.objectStore(TILE_STORE_NAME);
      let tileCount = 0;
      let totalBytes = 0;
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          tileCount++;
          const val = cursor.value as Blob | undefined;
          if (val && typeof val.size === "number") totalBytes += val.size;
          cursor.continue();
        } else {
          resolve({ tileCount, totalBytes, lastCachedAt, regions });
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return { tileCount: 0, totalBytes: 0, lastCachedAt, regions };
  }
}

export async function clearOfflineTileCache(): Promise<void> {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(TILE_META_KEY);
  }
  if (typeof indexedDB === "undefined") return;
  const db = await openTileDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(TILE_STORE_NAME, "readwrite");
    tx.objectStore(TILE_STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function enumerateCorridorTiles(
  centers: LatLon[],
  zooms: number[] = [9, 10, 11, 12, 13],
  maxTiles = 160,
): { x: number; y: number; z: number }[] {
  const targets =
    centers.length > 0
      ? centers
      : [
          { lat: 12.6667, lon: 108.0372 }, // Dak Lak
          { lat: 11.55, lon: 108.05 }, // Lam Dong
          { lat: 13.9833, lon: 108.0 }, // Gia Lai
        ];

  const seen = new Set<string>();
  const tiles: { x: number; y: number; z: number }[] = [];

  for (const z of zooms) {
    const pad = z <= 10 ? 1 : 1;
    for (const c of targets) {
      const t = latLonToTile(c.lat, c.lon, z);
      const n = 2 ** z;
      for (let dx = -pad; dx <= pad; dx++) {
        for (let dy = -pad; dy <= pad; dy++) {
          const x = Math.max(0, Math.min(n - 1, t.x + dx));
          const y = Math.max(0, Math.min(n - 1, t.y + dy));
          const k = tileKey(z, x, y);
          if (seen.has(k)) continue;
          seen.add(k);
          tiles.push({ x, y, z });
          if (tiles.length >= maxTiles) return tiles;
        }
      }
    }
  }
  return tiles;
}

/**
 * Pre-renders and caches offline vector tiles around all mapped plots (or default Central Highlands corridors).
 */
export async function precacheOriginVectorTiles(
  plots: SealedPlot[],
  onProgress?: (done: number, total: number) => void,
): Promise<TileCacheStats> {
  const centers = plots.map(plotCentroid).filter((c): c is LatLon => c !== null);
  const tiles = enumerateCorridorTiles(centers, [9, 10, 11, 12, 13], 150);
  const canvas = document.createElement("canvas");
  let done = 0;

  for (const t of tiles) {
    const key = tileKey(t.z, t.x, t.y);
    const existing = await readCachedVectorTile(key);
    if (!existing) {
      drawOfflineVectorTile(canvas, t, 256);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (blob) {
        await writeCachedVectorTile(key, blob);
      }
    }
    done++;
    onProgress?.(done, tiles.length);
  }

  const now = new Date().toISOString();
  const regionNames =
    centers.length > 0 ? ["Active Plot Corridors", "Central Highlands Baseline"] : ["Dak Lak", "Lam Dong", "Gia Lai"];
  if (typeof window !== "undefined") {
    window.localStorage.setItem(TILE_META_KEY, JSON.stringify({ lastCachedAt: now, regions: regionNames }));
  }
  return getTileCacheStats();
}
