import { VEHICLES } from './catalog';
import { decodePolyline, miles, simplifyIdx } from './geo';
import { cached, politeJson } from './net';
import type { Leg, LngLat, RouteStyle, Trip } from './types';

const VALHALLA = 'https://valhalla1.openstreetmap.de/route';
type P = { lat: number; lon: number };
export type RouteOpts = Pick<Trip, 'vehicle' | 'avoidTolls' | 'avoidFerries' | 'gravel'>;

export function legKey(a: P, b: P, style: RouteStyle, o: RouteOpts): string {
  const c = (p: P) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
  return `leg1|${c(a)}|${c(b)}|${style}|${VEHICLES[o.vehicle].costing}|${+o.avoidTolls}${+o.avoidFerries}${+o.gravel}`;
}

/** Costing options per style. Tuned against the live server; see README. */
export function costing(style: RouteStyle, o: RouteOpts, relaxed = false) {
  const kind = VEHICLES[o.vehicle].costing;
  const base: Record<string, number | boolean> = {
    use_tolls: o.avoidTolls ? 0 : 0.5,
    use_ferry: o.avoidFerries ? 0 : 0.5,
    [kind === 'motorcycle' ? 'use_trails' : 'use_tracks']: o.gravel ? 0.5 : 0,
  };
  if (style === 'efficient') base.use_highways = 1;
  if (style === 'pleasant') base.use_highways = 0.3;
  if (style === 'slow') Object.assign(base, relaxed ? { use_highways: 0 } : { exclude_highways: true, use_highways: 0.2 });
  return { costing: kind, costing_options: { [kind]: base } };
}

export interface Maneuver { length: number; time: number; begin_shape_index: number; end_shape_index: number; highway?: boolean }
interface VResponse {
  trip?: { summary: { length: number; time: number }; legs: { shape: string; maneuvers: Maneuver[] }[] };
  error_code?: number; error?: string;
}

/** Spread each manoeuvre's time over its geometry so any moment of the day maps to a point on the road. */
export function buildLeg(coords: LngLat[], maneuvers: Maneuver[], mi: number, sec: number): Leg {
  const cum = new Array<number>(coords.length).fill(0);
  let t = 0, last = 0;
  for (const m of maneuvers) {
    const a = m.begin_shape_index, b = Math.min(m.end_shape_index, coords.length - 1);
    let total = 0;
    for (let i = a + 1; i <= b; i++) total += miles(coords[i - 1], coords[i]);
    let run = 0;
    for (let i = a + 1; i <= b; i++) {
      run += miles(coords[i - 1], coords[i]);
      cum[i] = t + (total ? (run / total) * m.time : 0);
    }
    t += m.time; last = Math.max(last, b);
  }
  for (let i = last + 1; i < cum.length; i++) cum[i] = t;
  const k = t > 0 ? sec / t : 1;
  const idx = simplifyIdx(coords, 0.00015);
  return {
    mi, sec, coords: idx.map((i) => coords[i]), cum: idx.map((i) => cum[i] * k),
    freewayMi: maneuvers.reduce((s, m) => s + (m.highway ? m.length : 0), 0),
  };
}

/** Driving time only, for calibrating the reach overlay. Null when there is no route. */
export async function probeSec(a: LngLat, b: LngLat, style: RouteStyle, o: RouteOpts): Promise<number | null> {
  const { body } = await politeJson<VResponse>(VALHALLA, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locations: [a, b].map(([lon, lat]) => ({ lat, lon })), units: 'miles', directions_type: 'none', ...costing(style, o) }),
  });
  return body.trip?.summary.time ?? null;
}

export class RouteError extends Error {}

export function fetchLeg(a: P, b: P, style: RouteStyle, o: RouteOpts): Promise<Leg> {
  return cached(legKey(a, b, style, o), async () => {
    if (miles([a.lon, a.lat], [b.lon, b.lat]) < 0.05) return { mi: 0, sec: 0, freewayMi: 0, coords: [[a.lon, a.lat], [b.lon, b.lat]], cum: [0, 0] };
    const ask = (relaxed: boolean) =>
      politeJson<VResponse>(VALHALLA, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locations: [a, b].map(({ lat, lon }) => ({ lat, lon })), units: 'miles', ...costing(style, o, relaxed) }),
      }).catch(() => { throw new RouteError('The routing service didn’t answer. Try again in a moment.'); });
    let { body } = await ask(false);
    // Some places (San Francisco, for one) can't be left without touching a freeway.
    if (body.error_code === 442 && style === 'slow') ({ body } = await ask(true));
    if (!body.trip) {
      if (body.error_code === 154) throw new RouteError('Too far for one leg. Add a stop somewhere between.');
      if (body.error_code === 442 || body.error_code === 171) throw new RouteError('No road connects these two stops.');
      throw new RouteError('The routing service couldn’t plan this leg.');
    }
    const { summary, legs } = body.trip;
    return buildLeg(decodePolyline(legs[0].shape), legs[0].maneuvers, summary.length, summary.time);
  });
}
