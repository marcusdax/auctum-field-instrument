/**
 * EUDR plot geolocation checks for the AUCTUM field instrument.
 *
 * Regulation (EU) 2023/1115, Art. 2(28): geolocation is a point for a plot of
 * land, and a polygon for plots of MORE THAN four hectares (cattle excepted).
 * Coordinates need at least six decimal digits.
 *
 * House rule: a blocked state always explains itself and states the remedy.
 * Every check returns findings with a code, a message and a remedy; nothing
 * here throws on bad field data.
 */

export type LatLon = { lat: number; lon: number };

export type PlotGeometry =
  | { kind: "point"; at: LatLon }
  | { kind: "polygon"; ring: LatLon[] };

export type Plot = {
  id: string;
  geometry: PlotGeometry;
  /** Area the farmer or collector declared, in hectares. */
  declaredAreaHa: number;
};

export type Severity = "block" | "warn";

export type PlotFinding = {
  code:
    | "POLYGON_REQUIRED"
    | "TOO_FEW_VERTICES"
    | "SELF_INTERSECTING"
    | "LOW_PRECISION"
    | "OUT_OF_RANGE"
    | "AREA_MISMATCH"
    | "OVERLAPS_PLOT";
  severity: Severity;
  message: string;
  remedy: string;
};

export type PlotCheck = { ok: boolean; findings: PlotFinding[]; measuredAreaHa: number | null };

/** EUDR threshold: polygons required for plots of more than this area. */
export const POLYGON_THRESHOLD_HA = 4;
/** Decimal digits written on export (EUDR asks for at least six). */
export const EXPORT_DECIMALS = 6;
/**
 * A JS number drops trailing zeros (108.050000 is 108.05), so precision can't be
 * read back exactly. Fewer than this many digits means the value was almost
 * certainly typed or rounded, not captured from GPS.
 */
export const ROUNDED_BELOW_DECIMALS = 4;
/** Measured and declared area may differ by this share before we warn. */
export const AREA_TOLERANCE = 0.2;

const EARTH_RADIUS_M = 6_378_137;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Remove a repeated closing vertex, if present. */
export function openRing(ring: LatLon[]): LatLon[] {
  if (ring.length > 1) {
    const a = ring[0];
    const b = ring[ring.length - 1];
    if (a.lat === b.lat && a.lon === b.lon) return ring.slice(0, -1);
  }
  return ring;
}

/**
 * Geodesic area of a ring in hectares (spherical excess approximation,
 * Chamberlain & Duquette 2007). Accurate to well under 1% at plot scale.
 */
export function ringAreaHa(ring: LatLon[]): number {
  const pts = openRing(ring);
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts.at(i)!;
    const p2 = pts.at((i + 1) % pts.length)!;
    sum += toRad(p2.lon - p1.lon) * (2 + Math.sin(toRad(p1.lat)) + Math.sin(toRad(p2.lat)));
  }
  const areaM2 = Math.abs((sum * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
  return areaM2 / 10_000;
}

/** Count decimal digits of a number as JavaScript prints it. */
export function decimals(value: number): number {
  const text = String(value);
  if (text.includes("e-")) return Number(text.split("e-")[1]);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

type Seg = [LatLon, LatLon];

function orient(a: LatLon, b: LatLon, c: LatLon): number {
  const v = (b.lon - a.lon) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lon - a.lon);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function onSegment(a: LatLon, b: LatLon, c: LatLon): boolean {
  return (
    Math.min(a.lon, b.lon) <= c.lon && c.lon <= Math.max(a.lon, b.lon) &&
    Math.min(a.lat, b.lat) <= c.lat && c.lat <= Math.max(a.lat, b.lat)
  );
}

export function segmentsIntersect([p1, p2]: Seg, [q1, q2]: Seg): boolean {
  const o1 = orient(p1, p2, q1);
  const o2 = orient(p1, p2, q2);
  const o3 = orient(q1, q2, p1);
  const o4 = orient(q1, q2, p2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, p2, q2)) return true;
  if (o3 === 0 && onSegment(q1, q2, p1)) return true;
  if (o4 === 0 && onSegment(q1, q2, p2)) return true;
  return false;
}

function edges(ring: LatLon[]): Seg[] {
  const pts = openRing(ring);
  return pts.map((p, i) => [p, pts.at((i + 1) % pts.length)!] as Seg);
}

/** True when two non-adjacent edges of the ring cross. */
export function selfIntersects(ring: LatLon[]): boolean {
  const es = edges(ring);
  const n = es.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) continue;
      if (segmentsIntersect(es.at(i)!, es.at(j)!)) return true;
    }
  }
  return false;
}

export function pointInRing(p: LatLon, ring: LatLon[]): boolean {
  const pts = openRing(ring);
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts.at(i)!;
    const b = pts.at(j)!;
    const crosses = a.lat > p.lat !== b.lat > p.lat &&
      p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** True when two plot rings share any area or touch. */
export function ringsOverlap(a: LatLon[], b: LatLon[]): boolean {
  const ea = edges(a);
  const eb = edges(b);
  for (const s of ea) for (const t of eb) if (segmentsIntersect(s, t)) return true;
  return pointInRing(openRing(a).at(0)!, b) || pointInRing(openRing(b).at(0)!, a);
}

function coords(g: PlotGeometry): LatLon[] {
  return g.kind === "point" ? [g.at] : openRing(g.ring);
}

/** Check one plot against the EUDR geolocation rules. */
export function checkPlot(plot: Plot): PlotCheck {
  const findings: PlotFinding[] = [];
  const g = plot.geometry;

  for (const c of coords(g)) {
    if (Math.abs(c.lat) > 90 || Math.abs(c.lon) > 180) {
      findings.push({
        code: "OUT_OF_RANGE",
        severity: "block",
        message: `Coordinate ${c.lat}, ${c.lon} is outside the globe.`,
        remedy: "Re-walk the plot; check the phone's location permission and that latitude and longitude are not swapped.",
      });
      break;
    }
  }

  const lowPrecision = coords(g).some(
    (c) => decimals(c.lat) < ROUNDED_BELOW_DECIMALS || decimals(c.lon) < ROUNDED_BELOW_DECIMALS,
  );
  if (lowPrecision) {
    findings.push({
      code: "LOW_PRECISION",
      severity: "warn",
      message: `A coordinate has fewer than ${ROUNDED_BELOW_DECIMALS} decimal digits, so it looks typed or rounded.`,
      remedy: "Capture from the device GPS rather than typing, or import the original survey file.",
    });
  }

  let measuredAreaHa: number | null = null;

  if (g.kind === "point") {
    if (plot.declaredAreaHa > POLYGON_THRESHOLD_HA) {
      findings.push({
        code: "POLYGON_REQUIRED",
        severity: "block",
        message: `Declared area ${plot.declaredAreaHa} ha is more than ${POLYGON_THRESHOLD_HA} ha, so a single point is not enough.`,
        remedy: "Walk the boundary in Plot Walk mode to record a polygon.",
      });
    }
  } else {
    const ring = openRing(g.ring);
    if (ring.length < 3) {
      findings.push({
        code: "TOO_FEW_VERTICES",
        severity: "block",
        message: `The boundary has ${ring.length} distinct corners; a polygon needs at least 3.`,
        remedy: "Keep walking until the boundary closes, adding a corner at each change of direction.",
      });
    } else {
      if (selfIntersects(ring)) {
        findings.push({
          code: "SELF_INTERSECTING",
          severity: "block",
          message: "The boundary crosses itself.",
          remedy: "Open the plot on the map, drag the crossing corner back into order, or re-walk the boundary.",
        });
      }
      measuredAreaHa = ringAreaHa(ring);
      const declared = plot.declaredAreaHa;
      if (declared > 0 && Math.abs(measuredAreaHa - declared) / declared > AREA_TOLERANCE) {
        findings.push({
          code: "AREA_MISMATCH",
          severity: "warn",
          message: `Measured ${measuredAreaHa.toFixed(2)} ha against ${declared} ha declared (more than ${AREA_TOLERANCE * 100}% apart).`,
          remedy: "Confirm the declared area with the farmer; if the walk is right, update the declaration.",
        });
      }
    }
  }

  return { ok: findings.every((f) => f.severity !== "block"), findings, measuredAreaHa };
}

/**
 * Find registered plots this plot overlaps. Points are compared by containment.
 * Overlaps across different farmers or exporters are the duplicate-registration
 * signal the Network Register flags before purchase.
 */
export function findOverlaps(plot: Plot, others: Plot[]): PlotFinding[] {
  const findings: PlotFinding[] = [];
  for (const other of others) {
    if (other.id === plot.id) continue;
    const a = plot.geometry;
    const b = other.geometry;
    let hit = false;
    if (a.kind === "polygon" && b.kind === "polygon") hit = ringsOverlap(a.ring, b.ring);
    else if (a.kind === "point" && b.kind === "polygon") hit = pointInRing(a.at, b.ring);
    else if (a.kind === "polygon" && b.kind === "point") hit = pointInRing(b.at, a.ring);
    if (hit) {
      findings.push({
        code: "OVERLAPS_PLOT",
        severity: "block",
        message: `Plot ${plot.id} overlaps registered plot ${other.id}.`,
        remedy: "Visit both farmers with the collector to agree the shared boundary, then re-walk the plot that is wrong.",
      });
    }
  }
  return findings;
}

/** Format a plot as a GeoJSON Feature with EUDR's six-decimal coordinates. */
export function plotToGeoJson(plot: Plot): Record<string, unknown> {
  const fix = (c: LatLon) => [Number(c.lon.toFixed(EXPORT_DECIMALS)), Number(c.lat.toFixed(EXPORT_DECIMALS))];
  const g = plot.geometry;
  const geometry =
    g.kind === "point"
      ? { type: "Point", coordinates: fix(g.at) }
      : { type: "Polygon", coordinates: [[...openRing(g.ring), openRing(g.ring).at(0)!].map(fix)] };
  return { type: "Feature", geometry, properties: { plotId: plot.id, areaHa: plot.declaredAreaHa } };
}
