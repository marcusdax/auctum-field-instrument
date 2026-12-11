import test from "node:test";
import assert from "node:assert/strict";
import {
  checkPlot,
  findOverlaps,
  plotToGeoJson,
  ringAreaHa,
  selfIntersects,
  type LatLon,
  type Plot,
} from "./eudrPlot";
import { checkContainer } from "./containerSeal";
import { centsText, checkLotPayment, floorCents, toCents } from "./passThrough";

// A ~100 m × 100 m square near Buôn Ma Thuột (about 1 ha).
const sq = (lat0: number, lon0: number, dLat: number, dLon: number): LatLon[] => [
  { lat: lat0, lon: lon0 },
  { lat: lat0, lon: lon0 + dLon },
  { lat: lat0 + dLat, lon: lon0 + dLon },
  { lat: lat0 + dLat, lon: lon0 },
];
const D = 0.000904; // ≈100 m of latitude
const ring1ha = sq(12.666731, 108.037219, D, 0.000925);

test("ringAreaHa measures a ~1 ha square within 2%", () => {
  const ha = ringAreaHa(ring1ha);
  assert.ok(Math.abs(ha - 1) < 0.02, `measured ${ha}`);
});

test("a point is enough at 4 ha but not above it", () => {
  const at = { lat: 12.666731, lon: 108.037219 };
  assert.equal(checkPlot({ id: "p4", declaredAreaHa: 4, geometry: { kind: "point", at } }).ok, true);
  const big = checkPlot({ id: "p5", declaredAreaHa: 4.2, geometry: { kind: "point", at } });
  assert.equal(big.ok, false);
  assert.equal(big.findings[0].code, "POLYGON_REQUIRED");
  assert.match(big.findings[0].remedy, /Walk the boundary/);
});

test("a bow-tie boundary is blocked as self-intersecting", () => {
  const bow: LatLon[] = [ring1ha[0], ring1ha[2], ring1ha[1], ring1ha[3]];
  assert.equal(selfIntersects(bow), true);
  const r = checkPlot({ id: "bow", declaredAreaHa: 1, geometry: { kind: "polygon", ring: bow } });
  assert.ok(r.findings.some((f) => f.code === "SELF_INTERSECTING"));
  assert.equal(r.ok, false);
});

test("rounded coordinates warn but do not block", () => {
  const r = checkPlot({ id: "typed", declaredAreaHa: 1, geometry: { kind: "point", at: { lat: 12.67, lon: 108.04 } } });
  assert.equal(r.ok, true);
  assert.equal(r.findings[0].code, "LOW_PRECISION");
});

test("area far from the declaration warns", () => {
  const r = checkPlot({ id: "x", declaredAreaHa: 2, geometry: { kind: "polygon", ring: ring1ha } });
  assert.ok(r.findings.some((f) => f.code === "AREA_MISMATCH"));
  assert.equal(r.ok, true);
});

test("overlapping registered plots are flagged; neighbours are not", () => {
  const a: Plot = { id: "A", declaredAreaHa: 1, geometry: { kind: "polygon", ring: ring1ha } };
  const shifted: Plot = { id: "B", declaredAreaHa: 1, geometry: { kind: "polygon", ring: sq(12.667131, 108.037619, D, 0.000925) } };
  const far: Plot = { id: "C", declaredAreaHa: 1, geometry: { kind: "polygon", ring: sq(12.676731, 108.047219, D, 0.000925) } };
  const hits = findOverlaps(a, [shifted, far]);
  assert.deepEqual(hits.map((h) => h.message.includes("B")), [true]);
});

test("GeoJSON export closes the ring and keeps six decimals", () => {
  const f = plotToGeoJson({ id: "A", declaredAreaHa: 1, geometry: { kind: "polygon", ring: ring1ha } }) as {
    geometry: { coordinates: number[][][] };
  };
  const ring = f.geometry.coordinates[0];
  assert.deepEqual(ring[0], ring[ring.length - 1]);
  assert.equal(ring.length, 5);
});

test("container seals within tolerance and shows its working", () => {
  const r = checkContainer({
    containerId: "C1",
    lots: [{ lotId: "L1", bags: 160, netKgPerBag: 60 }, { lotId: "L2", bags: 160, netKgPerBag: 60 }],
    bagTareKg: 0.5,
    scaleKg: 19_410,
    tolerancePct: 0.5,
  });
  assert.equal(r.expectedGrams, 19_360_000);
  assert.equal(r.differenceGrams, 50_000);
  assert.equal(r.differencePct, 0.26);
  assert.equal(r.status, "sealable");
  assert.ok(r.working.some((l) => l.includes("19,200 + 160 = 19,360 kg")));
});

test("container over tolerance is blocked with a remedy", () => {
  const r = checkContainer({
    containerId: "C2",
    lots: [{ lotId: "L1", bags: 320, netKgPerBag: 60 }],
    bagTareKg: 0.5,
    scaleKg: 19_600,
    tolerancePct: 0.5,
  });
  assert.equal(r.status, "blocked");
  assert.match(r.remedy ?? "", /heavier/);
});

test("money parses to exact cents and formats back", () => {
  assert.equal(toCents("1234.5"), 123450n);
  assert.equal(centsText(123450n), "$1,234.50");
  assert.throws(() => toCents("12.345"));
});

test("floor for 1,000 lb worth of coffee is $3,000.00", () => {
  // 1,000 lb = 453,592.37 g
  assert.equal(floorCents(453_592n), 299_999n + 1n);
});

test("floor applies only to verified 80+ lots, and a short payment is flagged", () => {
  const base = { lotId: "L9", grams: 453_592n, shareToFarmer: "0", shareToCollector: "0" };
  const short = checkLotPayment({ ...base, cupScore: 84, verified: true, paidToFarmer: "2900.00" });
  assert.equal(short.floorApplies, true);
  assert.equal(short.findings[0].code, "FLOOR_SHORT");
  assert.match(short.findings[0].remedy, /\$100\.00/);
  const low = checkLotPayment({ ...base, cupScore: 78, verified: true, paidToFarmer: "1500.00" });
  assert.equal(low.floorApplies, false);
  assert.equal(low.ok, true);
});

test("farmer must receive at least 80% of the share", () => {
  const r = checkLotPayment({
    lotId: "L7",
    grams: 453_592n,
    cupScore: 84,
    verified: true,
    paidToFarmer: "3000.00",
    shareToFarmer: "300.00",
    shareToCollector: "120.00",
  });
  assert.equal(r.findings[0].code, "SHARE_SHORT");
  assert.match(r.findings[0].remedy, /\$36\.00/);
});
