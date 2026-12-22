import { describe, expect, it } from 'vitest';
import { computeDays, limitPoint, planSplits, pointAt, refuelPoints } from './days';
import { destination, miles, simplifyIdx, bearing, decodePolyline } from './geo';
import { BEARINGS, estimateSec, factor, radiusAt, timeRing, type Field } from './reach';
import { buildLeg, costing } from './routing';
import { bestInsertion, betterOrder, isLoop } from './smart';
import { toGpx } from './gpx';
import { blankTrip } from '../store';
import type { Leg, LngLat, Stop } from './types';

const stop = (name: string, lon: number, nights = 0, lat = 40): Stop => ({ id: name, name, region: '', lat, lon, nights, style: 'pleasant', notes: '' });
/** Straight leg along a parallel at a constant speed. */
const leg = (a: number, b: number, hours: number): Leg => {
  const coords = Array.from({ length: 11 }, (_, i): LngLat => [a + ((b - a) * i) / 10, 40]);
  return { mi: miles(coords[0], coords[10]), sec: hours * 3600, freewayMi: 0, coords, cum: coords.map((_, i) => (hours * 360) * i) };
};

describe('geo', () => {
  it('round-trips distance and bearing', () => {
    const p = destination([-105, 40], 70, 200);
    expect(miles([-105, 40], p)).toBeCloseTo(200, 3);
    expect(bearing([-105, 40], p)).toBeCloseTo(70, 3);
  });
  it('decodes 1e-6 polylines', () => expect(decodePolyline('_izlhA~rlgdF_{geC~ywl@')).toEqual([[-120.2, 38.5], [-120.95, 40.7]]));
  it('simplifies straight runs but keeps corners', () => expect(simplifyIdx([[0, 0], [1, 0], [2, 0], [2, 1]], 0.001)).toEqual([0, 2, 3]));
});

describe('routing', () => {
  it('spreads manoeuvre time over the geometry', () => {
    const l = buildLeg([[0, 0], [1, 0], [2, 1]], [
      { length: 60, time: 3600, begin_shape_index: 0, end_shape_index: 1, highway: true },
      { length: 90, time: 7200, begin_shape_index: 1, end_shape_index: 2 },
      { length: 0, time: 0, begin_shape_index: 2, end_shape_index: 2 }], 150, 10800);
    expect(l.cum).toEqual([0, 3600, 10800]);
    expect(l.freewayMi).toBe(60);
  });
  it('bans freeways only for slow, and relaxes when it must', () => {
    const o = { vehicle: 'motorcycle', avoidTolls: false, avoidFerries: false, gravel: false } as const;
    expect(costing('slow', o).costing_options.motorcycle.exclude_highways).toBe(true);
    expect(costing('slow', o, true).costing_options.motorcycle).toMatchObject({ use_highways: 0 });
    expect(costing('slow', o, true).costing_options.motorcycle.exclude_highways).toBeUndefined();
    expect(costing('efficient', { ...o, vehicle: 'car' }).costing).toBe('auto');
  });
});

describe('days', () => {
  const stops = [stop('A', -105), stop('B', -103, 2), stop('C', -101), stop('D', -99)];
  const legs = [leg(-105, -103, 4), leg(-103, -101, 3), leg(-101, -99, 6)];
  it('groups legs between overnights and skips rest days', () => {
    const d = computeDays({ stops, startDate: '2026-06-30' }, legs);
    expect(d.map((x) => [x.from, x.to, x.sec / 3600])).toEqual([[0, 1, 4], [1, 3, 9]]);
    expect(d[1].date).toEqual(new Date(2026, 6, 2));
  });
  it('marks a day incomplete while a leg is missing', () => expect(computeDays({ stops, startDate: '' }, [legs[0], undefined, legs[2]])[1].complete).toBe(false));
  it('finds where the day runs out', () => {
    const d = computeDays({ stops, startDate: '' }, legs)[1];
    expect(limitPoint(d, legs, 6 * 3600)![0]).toBeCloseTo(-100, 5);
    expect(limitPoint(d, legs, 9 * 3600)).toBeNull();
  });
  it('interpolates along a leg', () => expect(pointAt(legs[0], 2 * 3600)[0]).toBeCloseTo(-104, 5));
  it('places refuels before the tank is empty', () => {
    const l = leg(-105, -99, 8), pts = refuelPoints(computeDays({ stops: [stops[0], stops[3]], startDate: '' }, [l])[0], [l], 120);
    expect(l.mi).toBeCloseTo(317.4, 0);
    expect(pts).toHaveLength(2); // a third at mile 306 would be pointless 11 miles from the end
    expect(miles([-105, 40], pts[0])).toBeCloseTo(102, 0);
  });
  it('reuses a stop late in the day, else adds one where time runs out', () => {
    expect(planSplits([stops[0], { ...stops[2] }, stops[3]], [leg(-105, -101, 5), leg(-101, -99, 6)], 7 * 3600)).toEqual([{ kind: 'existing', stop: 1 }]);
    const s = planSplits([stops[0], stops[3]], [leg(-105, -99, 18)], 6 * 3600);
    expect(s.map((x) => x.kind === 'new' && Math.round(x.at[0]))).toEqual([-103, -101]);
  });
  it('leaves days that fit alone', () => expect(planSplits(stops, legs, 9 * 3600)).toEqual([]));
});

describe('smart stops', () => {
  const s = [stop('A', -105), stop('B', -103), stop('C', -101)];
  it('slots between neighbours', () => expect(bestInsertion(s, { lat: 40.1, lon: -102 }).index).toBe(2));
  it('extends the trip past the end', () => expect(bestInsertion(s, { lat: 40, lon: -99 }).index).toBe(3));
  it('never goes before the start', () => expect(bestInsertion(s, { lat: 40, lon: -107 }).index).toBe(1));
  it('stays inside a requested day', () => expect(bestInsertion(s, { lat: 40, lon: -99 }, 1, 1).index).toBe(1));
  it('never lands after the finish of a loop', () => {
    const loop = [...s, stop('A2', -105)];
    expect(isLoop(loop)).toBe(true);
    expect(bestInsertion(loop, { lat: 40, lon: -106 }).index).toBeLessThan(4);
  });
  it('untangles a crossed order and leaves a good one', () => {
    const bad = [stop('A', -105), stop('C', -101), stop('B', -103), stop('D', -99)];
    expect(betterOrder(bad)!.map((x) => x.name)).toEqual(['A', 'B', 'C', 'D']);
    expect(betterOrder(betterOrder(bad)!)).toBeNull();
  });
});

describe('reach', () => {
  const radii = [100, 200, 300, 400], row = [7200, 14400, 21600, 28800];
  const field: Field = { origin: [-105, 40], radii, sec: Array.from({ length: BEARINGS }, () => row), mi: [] };
  it('interpolates between rings', () => expect(radiusAt(radii, row, 18000)).toBeCloseTo(250));
  it('stops near the coast when roads run out', () => expect(radiusAt(radii, [7200, 14400, null, null], 28800)).toBe(220));
  it('carries on across a gap such as a bay', () => expect(radiusAt(radii, [7200, null, 21600, 28800], 21600)).toBe(300));
  it('nests: efficient reaches further than pleasant, then slow', () => {
    const [e, p, s] = (['efficient', 'pleasant', 'slow'] as const).map((x) => miles(field.origin, timeRing(field, x, 5)[0]));
    expect(e).toBeGreaterThan(p); expect(p).toBeGreaterThan(s);
  });
  it('uses probes per direction and keeps the styles in order', () => {
    const c = { pleasant: [{ b: 0, r: 1.6 }, { b: 12, r: 1 }], slow: [{ b: 0, r: 1.2 }] };
    expect(factor(c, 'pleasant', 0)).toBeGreaterThan(1.55);
    expect(factor(c, 'pleasant', 12)).toBeLessThan(1.02);
    expect(factor(c, 'slow', 0)).toBeGreaterThan(factor(c, 'pleasant', 0));
  });
  it('estimates a point the ring agrees with', () => {
    const edge = timeRing(field, 'pleasant', 5)[7];
    expect(estimateSec(field, edge, 'pleasant')! / 3600).toBeCloseTo(5, 1);
  });
});

it('writes valid GPX with one track per day', () => {
  const t = blankTrip({ name: 'A & B', stops: [stop('A', -105), stop('<B>', -103)] }), l = [leg(-105, -103, 2)];
  const x = toGpx(t, computeDays(t, l), l);
  expect(x).toContain('A &#38; B'); expect(x).not.toContain('<B>'); expect(x.match(/<trk>/g)).toHaveLength(1);
});
