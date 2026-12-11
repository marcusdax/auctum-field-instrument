import JSZip from "jszip";
import { takeoff, type Fix, type Job, type Walk } from "@/field/model";
import type { Packet } from "@/field/store";

export type RecordKind =
  | "CONSENT" | "CAPTURE" | "PHOTO" | "VOICE_FINDING" | "ATTEST" | "CORRECTION" | "CUSTODY" | "SEAL"
  // AUCTUM field kinds (see docs/ARCHITECTURE.md §3)
  | "PLOT_WALK" | "HARVEST" | "INTAKE_QC" | "AUDIT_FINDING" | "PAYMENT_ATTEST" | "CONTAINER_STUFF";

export type EvidenceRecord = {
  seq: number;
  kind: RecordKind;
  at: string;
  body: Record<string, string | number | boolean>;
  prev: string;
  hash: string;
};

export function canon(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canon(item)).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canon(obj[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function digestHex(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This session has no Web Crypto digest. Open the instrument in a secure context.");
  }
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function digestBytesHex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This session has no Web Crypto digest. Open the instrument in a secure context.");
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const buf = await crypto.subtle.digest("SHA-256", copy);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function appendRecord(
  prev: EvidenceRecord | null,
  kind: RecordKind,
  body: Record<string, string | number | boolean>,
  at: string,
): Promise<EvidenceRecord> {
  const seq = prev ? prev.seq + 1 : 1;
  const previous = prev?.hash ?? "0".repeat(64);
  const hash = await digestHex(canon({ seq, kind, at, body, prev: previous }));
  return { seq, kind, at, body, prev: previous, hash };
}

export async function merkleRoot(hashes: string[]): Promise<string> {
  if (hashes.length === 0) return "0".repeat(64);
  let level = hashes.slice();
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i] ?? "";
      const right = level[i + 1] ?? left;
      next.push(await digestHex(left + right));
    }
    level = next;
  }
  return level[0] ?? "0".repeat(64);
}

export async function verifyChain(records: EvidenceRecord[]): Promise<{ ok: boolean; reason: string; failedSeq?: number }> {
  let prev = "0".repeat(64);
  for (const rec of records) {
    if (rec.prev !== prev) {
      return { ok: false, reason: `Record ${rec.seq} (${rec.kind}) points at the wrong parent.`, failedSeq: rec.seq };
    }
    const hash = await digestHex(canon({ seq: rec.seq, kind: rec.kind, at: rec.at, body: rec.body, prev: rec.prev }));
    if (hash !== rec.hash) {
      return { ok: false, reason: `Record ${rec.seq} (${rec.kind}) hash does not match its body.`, failedSeq: rec.seq };
    }
    prev = rec.hash;
  }
  const root = await merkleRoot(records.map((r) => r.hash));
  return { ok: true, reason: `Chain intact (${records.length} records). Merkle ${root.slice(0, 16)}.` };
}

export async function simulateTamperCheck(
  records: EvidenceRecord[],
): Promise<{ ok: boolean; reason: string; failedSeq?: number }> {
  const clone: EvidenceRecord[] = records.map((rec) => ({
    ...rec,
    body: { ...rec.body },
  }));
  const target = clone.find((r) => r.kind === "ATTEST") ?? clone[0];
  if (!target) return { ok: false, reason: "No records to inspect." };
  if (typeof target.body.squares === "number") {
    target.body.squares = Number((target.body.squares + 1.5).toFixed(2));
  } else {
    target.body.tampered = true;
  }
  return verifyChain(clone);
}

export function buildEvidenceBundle(packet: Packet, job: Job, walk: Walk, fix: Fix): string {
  const payload = {
    schema: "auctum.fieldwright.evidence.v1",
    exportedAt: new Date().toISOString(),
    packet: {
      id: packet.id,
      code: packet.code,
      address: packet.address,
      place: job.place,
      sealedAt: packet.sealedAt,
      tier: packet.tier,
      merkleRoot: packet.merkle,
      atlasFiled: packet.atlasFiled,
    },
    survey: {
      roofClass: job.roofClass,
      pitch: packet.pitch,
      squares: Number(packet.squares.toFixed(2)),
      areaSqFt: Math.round(packet.areaSqFt),
      material: packet.material,
      labelTruth: packet.label,
      bundles: packet.bundles,
      eaveScaleFt: walk.scaleFt,
      plumbDeg: Number(walk.plumb.toFixed(2)),
      compassBearingDeg: walk.compassBearingDeg ?? null,
      fieldNotes: walk.fieldNotes ?? "",
      siteFix: fix,
    },
    rig: {
      head: packet.head,
      delegate: packet.delegate,
      stride: packet.stride,
      capturesRecorded: (walk.captures ?? []).map((c) => ({
        seq: c.seq,
        at: c.at,
        mode: c.mode,
        hashPrefix: c.hashPrefix,
        pitchDeg: c.pitchDeg,
        bearingDeg: c.bearingDeg,
      })),
      photoAttachments: (walk.photos ?? []).map((p) => ({
        id: p.id,
        seq: p.seq,
        at: p.at,
        source: p.source,
        filename: p.filename,
        caption: p.caption,
        sha256: p.sha256,
        lat: p.lat,
        lon: p.lon,
        pitchDeg: p.pitchDeg,
        bearingDeg: p.bearingDeg,
        planeId: p.planeId,
      })),
      voiceFindings: (walk.voiceFindings ?? []).map((vf) => ({
        id: vf.id,
        planeId: vf.planeId,
        label: vf.label,
        detail: vf.detail,
        severity: vf.severity,
        category: vf.category,
        confidence: vf.confidence,
        transcript: vf.transcript,
        capturedAt: vf.capturedAt,
      })),
    },
    chain: packet.records,
  };
  return JSON.stringify(payload, null, 2);
}

export function buildStacFeatureObject(packet: Packet, job: Job, fix: Fix) {
  const lon = fix.mode === "gnss" && fix.lon != null ? fix.lon : job.lon;
  const lat = fix.mode === "gnss" && fix.lat != null ? fix.lat : job.lat;
  const dLon = (job.footprint.w * 0.3048) / (111320 * Math.cos((lat * Math.PI) / 180)) / 2;
  const dLat = (job.footprint.d * 0.3048) / 111320 / 2;
  return {
    type: "Feature",
    stac_version: "1.0.0",
    id: packet.id,
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [Number((lon - dLon).toFixed(6)), Number((lat - dLat).toFixed(6))],
          [Number((lon + dLon).toFixed(6)), Number((lat - dLat).toFixed(6))],
          [Number((lon + dLon).toFixed(6)), Number((lat + dLat).toFixed(6))],
          [Number((lon - dLon).toFixed(6)), Number((lat + dLat).toFixed(6))],
          [Number((lon - dLon).toFixed(6)), Number((lat - dLat).toFixed(6))],
        ],
      ],
    },
    bbox: [
      Number((lon - dLon).toFixed(6)),
      Number((lat - dLat).toFixed(6)),
      Number((lon + dLon).toFixed(6)),
      Number((lat + dLat).toFixed(6)),
    ],
    properties: {
      datetime: packet.sealedAt,
      "fieldwright:code": packet.code,
      "fieldwright:address": packet.address,
      "auctum:tier": packet.tier,
      "auctum:merkle": packet.merkle,
      "roof:class": job.roofClass,
      "roof:pitch": packet.pitch,
      "roof:squares": Number(packet.squares.toFixed(2)),
      "roof:material": packet.label,
      "aperture:head": packet.head,
      "aperture:delegate": packet.delegate,
    },
  };
}

export function buildStacGeoJson(packet: Packet, job: Job, fix: Fix): string {
  return JSON.stringify(buildStacFeatureObject(packet, job, fix), null, 2);
}

export function buildTakeoffCsv(job: Job, walk: Walk, unitCostPerSquare: number, wasteOverride: number | null): string {
  const sheet = takeoff(job, walk, wasteOverride);
  const estMaterial = sheet.orderSquares * unitCostPerSquare;
  const rows = [
    ["Field", "Value"],
    ["Job Code", job.code],
    ["Address", `${job.address}, ${job.place}`],
    ["Roof Class", job.roofClass],
    ["Pitch", `${sheet.pitchLabel} (${sheet.pitchDeg.toFixed(1)} deg)`],
    ["Calibrated", sheet.calibrated ? "Yes" : "Provisional"],
    ["Net Area (sq ft)", Math.round(sheet.areaSqFt).toString()],
    ["Net Squares", sheet.squares.toFixed(2)],
    ["Waste (%)", Math.round(sheet.waste * 100).toString()],
    ["Order Squares", sheet.orderSquares.toFixed(2)],
    ["Material Label", walk.ocrConfirmed ? job.truthLabel : job.misread],
    ["Bundles", sheet.bundles == null ? "Membrane (not bundled)" : sheet.bundles.toString()],
    ["Ridge (lf)", sheet.ridgeLf.toFixed(1)],
    ["Hip (lf)", sheet.hipLf.toFixed(1)],
    ["Eave (lf)", sheet.eaveLf.toFixed(1)],
    ["Unit Cost ($/sq)", unitCostPerSquare.toFixed(2)],
    ["Est Material ($)", estMaterial.toFixed(2)],
  ];
  return rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const idx = dataUrl.indexOf(",");
  if (idx < 0) return null;
  try {
    const bin = atob(dataUrl.slice(idx + 1));
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      arr[i] = bin.charCodeAt(i);
    }
    return arr;
  } catch {
    return null;
  }
}

export async function buildBulkVaultArchive(input: {
  packets: Packet[];
  jobs: Job[];
  walks: Record<string, Walk>;
  fixes: Record<string, Fix>;
  unitCostPerSquare: number;
  wasteOverride: number | null;
}): Promise<{ blob: Blob; filename: string; fileCount: number }> {
  const zip = new JSZip();
  const evidenceDir = zip.folder("evidence");
  const stacDir = zip.folder("stac");
  const takeoffDir = zip.folder("takeoff");
  const photosDir = zip.folder("photos");

  const stacFeatures: ReturnType<typeof buildStacFeatureObject>[] = [];
  const manifestPackets: Array<{
    id: string;
    code: string;
    address: string;
    sealedAt: string;
    merkle: string;
    squares: number;
    photoCount: number;
    evidenceFile: string;
    stacFile: string;
    csvFile: string;
  }> = [];

  let fileCount = 2; // manifest.json + stac-collection.geojson

  for (const packet of input.packets) {
    const job = input.jobs.find((j) => j.id === packet.jobId) ?? input.jobs[0]!;
    const walk = input.walks[job.id] ?? {
      frames: 0,
      merged: false,
      ocrConfirmed: false,
      scaleFt: null,
      sam: [],
      plumb: 0.35,
      photos: [],
      captures: [],
    };
    const fix = input.fixes[job.id] ?? { mode: "none" as const };
    const slug = packet.code.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
    const evidenceFile = `evidence/${slug}-evidence.json`;
    const stacFile = `stac/${slug}-stac.geojson`;
    const csvFile = `takeoff/${slug}-takeoff.csv`;

    evidenceDir?.file(`${slug}-evidence.json`, buildEvidenceBundle(packet, job, walk, fix));
    const stacObj = buildStacFeatureObject(packet, job, fix);
    stacFeatures.push(stacObj);
    stacDir?.file(`${slug}-stac.geojson`, JSON.stringify(stacObj, null, 2));
    takeoffDir?.file(`${slug}-takeoff.csv`, buildTakeoffCsv(job, walk, input.unitCostPerSquare, input.wasteOverride));
    fileCount += 3;

    const photos = walk.photos ?? [];
    for (const photo of photos) {
      const bytes = dataUrlToUint8Array(photo.dataUrl);
      if (bytes) {
        const safeName = photo.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
        photosDir?.file(`${slug}-${String(photo.seq).padStart(2, "0")}-${safeName}`, bytes);
        fileCount += 1;
      }
    }

    manifestPackets.push({
      id: packet.id,
      code: packet.code,
      address: packet.address,
      sealedAt: packet.sealedAt,
      merkle: packet.merkle,
      squares: Number(packet.squares.toFixed(2)),
      photoCount: photos.length,
      evidenceFile,
      stacFile,
      csvFile,
    });
  }

  const exportedAt = new Date().toISOString();
  zip.file(
    "manifest.json",
    JSON.stringify(
      {
        schema: "auctum.fieldwright.handoff.v1",
        exportedAt,
        packetCount: input.packets.length,
        packets: manifestPackets,
      },
      null,
      2,
    ),
  );

  zip.file(
    "stac-collection.geojson",
    JSON.stringify(
      {
        type: "FeatureCollection",
        stac_version: "1.0.0",
        generatedAt: exportedAt,
        features: stacFeatures,
      },
      null,
      2,
    ),
  );

  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
  const stamp = exportedAt.slice(0, 16).replace(/[:T]/g, "-");
  return {
    blob,
    filename: `fieldwright-vault-handoff-${stamp}.zip`,
    fileCount,
  };
}

export function downloadTextFile(filename: string, content: string, mime: string) {
  if (typeof document === "undefined") return;
  const blob = new Blob([content], { type: mime });
  downloadBlobFile(filename, blob);
}

export function downloadBlobFile(filename: string, blob: Blob) {
  if (typeof document === "undefined") return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
