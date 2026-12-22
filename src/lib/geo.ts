import type { LngLat } from './types';

const R = 3958.8;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

type P = { lat: number; lon: number };
export const toLL = (p: P): LngLat => [p.lon, p.lat];

export function miles(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(a: LngLat, b: LngLat): number {
  const dLon = rad(b[0] - a[0]), la = rad(a[1]), lb = rad(b[1]);
  const y = Math.sin(dLon) * Math.cos(lb);
  const x = Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(dLon);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function destination(a: LngLat, brg: number, mi: number): LngLat {
  const d = mi / R, t = rad(brg), la = rad(a[1]);
  const lat = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(t));
  const lon = rad(a[0]) + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat));
  return [deg(lon), deg(lat)]; // may exceed ±180 on purpose so rings stay continuous
}

export function bounds(pts: LngLat[]): [LngLat, LngLat] | null {
  if (!pts.length) return null;
  let [w, s] = pts[0], [e, n] = pts[0];
  for (const [x, y] of pts) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return [[w, s], [e, n]];
}

/** Google-style polyline decoder at 1e-6 precision (Valhalla's default). */
export function decodePolyline(str: string): LngLat[] {
  const out: LngLat[] = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let shift = 0, res = 0, b: number;
    do { b = str.charCodeAt(i++) - 63; res |= (b & 31) << shift; shift += 5; } while (b >= 32);
    return res & 1 ? ~(res >> 1) : res >> 1;
  };
  while (i < str.length) { lat += next(); lon += next(); out.push([lon / 1e6, lat / 1e6]); }
  return out;
}

/** Douglas-Peucker, returning the indices to keep. Tolerance is in degrees of latitude. */
export function simplifyIdx(pts: LngLat[], tol: number): number[] {
  if (pts.length < 3) return pts.map((_, i) => i);
  const k = Math.cos(rad(pts[0][1])), keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = pts[a][0] * k, ay = pts[a][1], dx = pts[b][0] * k - ax, dy = pts[b][1] - ay, len = dx * dx + dy * dy;
    let best = tol * tol, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] * k - ax, py = pts[i][1] - ay;
      const t = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > best) { best = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.flatMap((_, i) => (keep[i] ? [i] : []));
}
