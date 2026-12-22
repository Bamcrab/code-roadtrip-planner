import { STYLES } from './catalog';
import { bearing, destination, miles } from './geo';
import { cached, politeJson } from './net';
import { legKey, probeSec, type RouteOpts } from './routing';
import type { LngLat, RouteStyle } from './types';

/**
 * How far a day goes. The free isochrone services stop at one hour, so this samples
 * real road times on a polar grid (24 bearings x 4 distances) with one OSRM table call.
 * The grid answers for every style and any shorter day without another request.
 */
export const BEARINGS = 24;
const RINGS = [0.2, 0.42, 0.68, 1];
const BUCKETS = [4, 6, 8, 10, 12, 16];
const CROW_MPH = 58;

export interface Field {
  origin: LngLat;
  radii: number[];
  /** [bearing][ring]; null where there is no road nearby (open water, wilderness). */
  sec: (number | null)[][];
  mi: (number | null)[][];
}

interface TableResponse {
  durations?: (number | null)[][];
  distances?: (number | null)[][];
  destinations?: { distance: number }[];
}

export function parseTable(origin: LngLat, radii: number[], r: TableResponse): Field {
  const cell = (row: (number | null)[], b: number, k: number, scale: number) => {
    const i = 1 + b * radii.length + k, v = row[i];
    const snapMi = (r.destinations?.[i]?.distance ?? 0) / 1609.34;
    return v == null || snapMi > Math.max(8, radii[k] * 0.12) ? null : v * scale;
  };
  const grid = (row: (number | null)[], scale: number) =>
    Array.from({ length: BEARINGS }, (_, b) => radii.map((_, k) => cell(row, b, k, scale)));
  return { origin, radii, sec: grid(r.durations![0], 1), mi: grid(r.distances![0], 1 / 1609.34) };
}

export function fieldKey(o: LngLat, hours: number) {
  const bucket = BUCKETS.find((b) => b >= hours) ?? 16;
  return { bucket, key: `field1|${o[0].toFixed(3)},${o[1].toFixed(3)}|${bucket}` };
}

export function fetchField(origin: LngLat, hours: number): Promise<Field> {
  const { bucket, key } = fieldKey(origin, hours);
  return cached(key, async () => {
    const radii = RINGS.map((f) => f * bucket * CROW_MPH);
    const pts: LngLat[] = [origin];
    for (let b = 0; b < BEARINGS; b++) for (const r of radii) {
      const [x, y] = destination(origin, (b * 360) / BEARINGS, r);
      pts.push([((x + 540) % 360) - 180, y]);
    }
    const path = pts.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).join(';');
    const { body } = await politeJson<TableResponse>(
      `https://router.project-osrm.org/table/v1/driving/${path}?sources=0&annotations=duration,distance`);
    if (!body.durations || !body.distances) throw new Error('No reach data');
    return parseTable(origin, radii, body);
  });
}

/** Furthest straight-line miles along one bearing before the budget runs out. */
export function radiusAt(radii: number[], cost: (number | null)[], limit: number): number {
  let r0 = 0, c0 = 0, lastK = -1;
  for (let k = 0; k < radii.length; k++) {
    const c = cost[k];
    if (c == null) continue;
    if (c > limit) return r0 + (radii[k] - r0) * Math.max(0, (limit - c0) / (c - c0 || 1));
    r0 = radii[k]; c0 = Math.max(c, c0); lastK = k;
  }
  if (lastK < 0) return Math.min(4, radii[0]);
  // Ran out of road before time: stop a little past the last place that had any.
  if (lastK < radii.length - 1) return r0 + (radii[lastK + 1] - r0) * 0.2;
  return Math.min(r0 * 1.15, (r0 * limit) / c0);
}

/**
 * How much slower each style really is around here. OSRM only knows fastest routes, and the
 * gap to backroads varies a lot by region (about 0.95x near Ouray, 1.5x near Munich), so a few
 * real routes from the origin set the ratio per direction.
 */
export type Calib = Partial<Record<RouteStyle, { b: number; r: number }[]>>;
const PROBES: Record<RouteStyle, number> = { efficient: 0, pleasant: 4, slow: 8 };

export function fetchCalib(f: Field, style: RouteStyle, o: RouteOpts, alive: () => boolean): Promise<{ b: number; r: number }[]> {
  const p = { lon: f.origin[0], lat: f.origin[1] };
  return cached(`calib1|${f.radii[1]}|${legKey(p, p, style, o)}`, async () => {
    const out: { b: number; r: number }[] = [];
    for (let i = 0; i < PROBES[style]; i++) {
      const b = (i * BEARINGS) / PROBES[style], k = f.sec[b][1] != null ? 1 : 0, base = f.sec[b][k];
      if (!base) continue;
      if (!alive()) throw new Error('stale');
      const t = await probeSec(f.origin, destination(f.origin, (b * 360) / BEARINGS, f.radii[k]), style, o);
      if (t) out.push({ b, r: Math.min(3, Math.max(0.6, t / base)) });
    }
    return out;
  });
}

function ratio(c: Calib, style: RouteStyle, b: number): number {
  const ps = c[style];
  if (!ps?.length) return STYLES[style].timeFactor;
  let sum = 0, weight = 0;
  for (const p of ps) {
    const gap = Math.abs(((p.b - b + BEARINGS * 1.5) % BEARINGS) - BEARINGS / 2), w = 1 / (gap + 0.5) ** 2;
    sum += w * Math.log(p.r); weight += w;
  }
  return Math.exp(sum / weight);
}
/** Slower styles never come out quicker than faster ones. `b` is in grid steps. */
export function factor(c: Calib, style: RouteStyle, b: number): number {
  const e = ratio(c, 'efficient', b);
  if (style === 'efficient') return e;
  const p = Math.max(e * 1.02, ratio(c, 'pleasant', b));
  return style === 'pleasant' ? p : Math.max(p * 1.03, ratio(c, 'slow', b));
}

function ring(f: Field, grid: (number | null)[][], limit: (b: number) => number): LngLat[] {
  const raw = grid.map((row, b) => radiusAt(f.radii, row, limit(b)));
  // One sample landing on a mountain track shouldn't dent the whole shape.
  const full = raw.map((r, i) => Math.max(r, 0.92 * Math.min(raw[(i + 1) % BEARINGS], raw[(i + BEARINGS - 1) % BEARINGS])));
  const at = (i: number) => full[(i + BEARINGS * 2) % BEARINGS];
  const soft = full.map((r, i) => r * 0.6 + (at(i - 1) + at(i + 1)) * 0.2);
  const out: LngLat[] = [], steps = 6;
  for (let b = 0; b < BEARINGS; b++) for (let s = 0; s < steps; s++) {
    const t = s / steps, e = (1 - Math.cos(Math.PI * t)) / 2;
    out.push(destination(f.origin, ((b + t) * 360) / BEARINGS, soft[b] * (1 - e) + soft[(b + 1) % BEARINGS] * e));
  }
  return [...out, out[0]];
}

export const timeRing = (f: Field, style: RouteStyle, hours: number, c: Calib = {}) => ring(f, f.sec, (b) => (hours * 3600) / factor(c, style, b));
export const rangeRing = (f: Field, style: RouteStyle, rangeMi: number) => ring(f, f.mi, () => rangeMi / STYLES[style].distFactor);

/** Rough driving time to any point inside the grid. */
export function estimateSec(f: Field, to: LngLat, style: RouteStyle, c: Calib = {}): number | null {
  const d = miles(f.origin, to), max = f.radii[f.radii.length - 1];
  if (d > max * 1.2) return null;
  const along = (row: (number | null)[]) => {
    let r0 = 0, c0 = 0;
    for (let k = 0; k < f.radii.length; k++) {
      const c = row[k];
      if (c == null) continue;
      if (d <= f.radii[k]) return c0 + ((c - c0) * (d - r0)) / (f.radii[k] - r0);
      r0 = f.radii[k]; c0 = c;
    }
    return r0 ? (c0 * d) / r0 : null;
  };
  const x = (bearing(f.origin, to) / 360) * BEARINGS, b = Math.floor(x) % BEARINGS, t = x - Math.floor(x);
  const lo = along(f.sec[b]), hi = along(f.sec[(b + 1) % BEARINGS]);
  const v = lo == null ? hi : hi == null ? lo : lo * (1 - t) + hi * t;
  return v == null ? null : v * factor(c, style, x);
}

export function typicalMiles(ringPts: LngLat[], origin: LngLat): number {
  const d = ringPts.slice(1).map((p) => miles(origin, p)).sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)] ?? 0;
}
