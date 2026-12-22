import { miles, toLL } from './geo';
import type { Place, Stop } from './types';

export const ROAD = 1.25; // typical road distance over straight-line distance
type P = { lat: number; lon: number };
const d = (a: P, b: P) => miles(toLL(a), toLL(b));

export const isLoop = (stops: P[]) => stops.length > 2 && d(stops[0], stops[stops.length - 1]) < 3;

/**
 * Where a new stop fits with the least extra distance. Never goes before the start,
 * and never after the finish of a round trip. `lo..hi` limits the allowed positions.
 */
export function bestInsertion(stops: P[], p: P, lo = 1, hi = stops.length): { index: number; addedMi: number } {
  if (!stops.length) return { index: 0, addedMi: 0 };
  let best = { index: Math.min(hi, stops.length), addedMi: Infinity };
  for (let i = Math.max(1, lo); i <= hi; i++) {
    if (i === stops.length && isLoop(stops) && hi > lo) continue;
    const a = stops[i - 1], b = stops[i];
    const added = (b ? d(a, p) + d(p, b) - d(a, b) : d(a, p)) * ROAD;
    if (added < best.addedMi - 0.01) best = { index: i, addedMi: added };
  }
  return best;
}

const total = (s: P[]) => s.reduce((sum, p, i) => (i ? sum + d(s[i - 1], p) : 0), 0);

/** 2-opt on the middle stops; start and finish stay put. Scenic loops wander on purpose, so stay quiet unless it saves over 10%. */
export function betterOrder(stops: Stop[]): Stop[] | null {
  if (stops.length < 4) return null;
  let cur = stops, len = total(stops);
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 1; i < cur.length - 2; i++) for (let j = i + 1; j < cur.length - 1; j++) {
      const next = [...cur.slice(0, i), ...cur.slice(i, j + 1).reverse(), ...cur.slice(j + 1)], l = total(next);
      if (l < len - 0.01) { cur = next; len = l; improved = true; }
    }
  }
  return len < total(stops) * 0.9 ? cur : null;
}

export const describeSlot = (stops: Place[], index: number) =>
  !stops.length ? 'Start here' : index >= stops.length ? `After ${stops[stops.length - 1].name}` : `Between ${stops[index - 1].name} and ${stops[index].name}`;
