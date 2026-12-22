import { miles } from './geo';
import type { Leg, LngLat, Stop, Trip } from './types';

/** A day may run this far past the target before it counts as too long. */
export const SLACK = 1.08;

export interface Day {
  index: number;
  /** Stop indices. Legs run from..to-1. */
  from: number; to: number;
  mi: number; sec: number;
  /** False while any leg is still loading or failed. */
  complete: boolean;
  date: Date | null;
}

export function startOf(trip: Pick<Trip, 'startDate'>): Date | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(trip.startDate);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
const addDays = (d: Date | null, n: number) => (d ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + n) : null);

export function computeDays(trip: Pick<Trip, 'stops' | 'startDate'>, legs: (Leg | undefined)[]): Day[] {
  const { stops } = trip, out: Day[] = [];
  let from = 0, offset = 0;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].nights < 1 && i < stops.length - 1) continue;
    const mine = legs.slice(from, i);
    out.push({
      index: out.length, from, to: i,
      mi: mine.reduce((s, l) => s + (l?.mi ?? 0), 0), sec: mine.reduce((s, l) => s + (l?.sec ?? 0), 0),
      complete: mine.length === i - from && mine.every(Boolean), date: addDays(startOf(trip), offset),
    });
    offset += Math.max(1, stops[i].nights);
    from = i;
  }
  return out;
}

/** Point on a leg at a given number of seconds from its start. */
export function pointAt(leg: Leg, sec: number): LngLat {
  const { cum, coords } = leg;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < sec) lo = m + 1; else hi = m; }
  if (lo === 0) return coords[0];
  const span = cum[lo] - cum[lo - 1], t = span ? Math.min(1, (sec - cum[lo - 1]) / span) : 1;
  return [coords[lo - 1][0] + (coords[lo][0] - coords[lo - 1][0]) * t, coords[lo - 1][1] + (coords[lo][1] - coords[lo - 1][1]) * t];
}

/** Where a day hits its limit, or null when it fits. */
export function limitPoint(day: Day, legs: (Leg | undefined)[], budgetSec: number): LngLat | null {
  if (!day.complete || day.sec <= budgetSec * SLACK) return null;
  let used = 0;
  for (let i = day.from; i < day.to; i++) {
    const l = legs[i]!;
    if (used + l.sec >= budgetSec) return pointAt(l, budgetSec - used);
    used += l.sec;
  }
  return null;
}

/** Places along a day where the tank gets down to its last 15%. Assumes a fill-up at each start of day,
 *  and skips one when the reserve covers the rest of the day. */
export function refuelPoints(day: Day, legs: (Leg | undefined)[], rangeMi: number): LngLat[] {
  const every = rangeMi * 0.85, out: LngLat[] = [];
  if (!day.complete || every < 5) return out;
  let since = 0, ahead = day.mi;
  for (let i = day.from; i < day.to; i++) {
    const l = legs[i]!, seg = l.coords.slice(1).map((c, k) => miles(l.coords[k], c));
    const scale = l.mi / (seg.reduce((a, b) => a + b, 0) || 1);
    seg.forEach((s, k) => {
      let left = s * scale;
      const full = left;
      while (since + left >= every) {
        ahead -= every - since; left -= every - since; since = 0;
        if (ahead <= rangeMi * 0.1) return out;
        const t = full ? 1 - left / full : 1, a = l.coords[k], b = l.coords[k + 1];
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      since += left; ahead -= left;
    });
  }
  return out;
}

export type Split = { kind: 'existing'; stop: number } | { kind: 'new'; leg: number; at: LngLat };

/**
 * Break the route into days of at most `budgetSec`. A stop that already falls in the last
 * third of a day becomes the overnight; otherwise a new one goes where time runs out.
 */
export function planSplits(stops: Stop[], legs: Leg[], budgetSec: number, slack = SLACK): Split[] {
  const out: Split[] = [];
  let used = 0;
  for (let i = 0; i < legs.length; i++) {
    let offset = 0;
    while (used + legs[i].sec - offset > budgetSec * slack) {
      if (offset === 0 && i > 0 && stops[i].nights < 1 && used >= budgetSec * 0.66) {
        out.push({ kind: 'existing', stop: i });
      } else {
        offset += Math.max(0, budgetSec - used);
        out.push({ kind: 'new', leg: i, at: pointAt(legs[i], offset) });
      }
      used = 0;
    }
    used += legs[i].sec - offset;
    if (stops[i + 1].nights > 0) used = 0;
  }
  return out;
}
