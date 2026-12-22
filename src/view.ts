import { useEffect, useMemo, useState } from 'react';
import { computeDays, limitPoint, refuelPoints, type Day } from './lib/days';
import { toLL } from './lib/geo';
import { fetchCalib, fetchField, fieldKey, rangeRing, timeRing, typicalMiles, type Calib, type Field } from './lib/reach';
import { STYLE_ORDER } from './lib/catalog';
import { isLoop } from './lib/smart';
import type { Leg, LegState, LngLat, RouteStyle, Trip } from './lib/types';
import { ensureLeg, legStates, loaded, useTrips, useUI, type Mode } from './store';

export interface Anchor {
  index: number;
  /** The day being planned; null day means it's past the current end of the trip. */
  day: Day | null;
  dayNumber: number;
  usedSec: number;
  hours: number;
}

export function resolveAnchor(trip: Trip, days: Day[], legs: (Leg | undefined)[], mode: Mode): Anchor | null {
  if (mode.kind !== 'from') return null;
  const index = trip.stops.findIndex((s) => s.id === mode.stopId);
  if (index < 0) return null;
  let day = days.find((d) => index >= d.from && index < d.to) ?? null;
  let dayNumber = day ? day.index + 1 : days.length + 1, used = 0;
  if (day) for (let i = day.from; i < index; i++) used += legs[i]?.sec ?? 0;
  else if (days.length && trip.stops[index].nights < 1) { // last stop, not sleeping here: today carries on
    used = days[days.length - 1].sec; dayNumber = days.length;
  }
  return { index, day, dayNumber, usedSec: used, hours: Math.max(0, trip.dayHours - used / 3600) };
}

export interface Reach {
  field: Field;
  calib: Calib;
  rings: Record<RouteStyle, LngLat[]>;
  out: Record<RouteStyle, number>;
  tank: LngLat[];
}
export interface TripView {
  trip: Trip; states: (LegState | undefined)[]; legs: (Leg | undefined)[]; days: Day[];
  anchor: Anchor | null; reach: Reach | null; reachStatus: 'idle' | 'loading' | 'tuning' | 'error';
  total: { mi: number; sec: number } | null; loop: boolean;
  limits: { at: LngLat; day: Day }[]; refuels: { at: LngLat; day: Day }[];
}

const NONE: Calib = {};

export function useTripView(): TripView | null {
  const tripId = useUI((s) => s.tripId), store = useUI((s) => s.legs), mode = useUI((s) => s.mode);
  const live = useTrips((s) => s.trips.find((t) => t.id === tripId));

  useEffect(() => {
    if (live) live.stops.slice(1).forEach((b, i) => ensureLeg(live.stops[i], b, live.stops[i].style, live));
  }, [live]);

  const base = useMemo(() => {
    if (!live) return null;
    const states = legStates(live, store), legs = states.map(loaded), days = computeDays(live, legs);
    const total = legs.length && legs.every(Boolean) ? { mi: days.reduce((s, d) => s + d.mi, 0), sec: days.reduce((s, d) => s + d.sec, 0) } : null;
    const budget = live.dayHours * 3600;
    return {
      trip: live, states, legs, days, total, loop: isLoop(live.stops),
      limits: days.flatMap((day) => { const at = limitPoint(day, legs, budget); return at ? [{ at, day }] : []; }),
      refuels: days.flatMap((day) => refuelPoints(day, legs, live.rangeMi).map((at) => ({ at, day }))),
    };
  }, [live, store]);

  const anchor = useMemo(() => (base ? resolveAnchor(base.trip, base.days, base.legs, mode) : null), [base, mode]);
  const origin = base && anchor ? base.trip.stops[anchor.index] : null;
  const need = anchor && anchor.hours >= 0.25 ? anchor.hours : 0;
  const key = origin && need ? fieldKey(toLL(origin), need).key : null;
  const [got, setGot] = useState<{ key: string; field: Field | null } | null>(null);
  useEffect(() => {
    if (!key || !origin) return;
    let on = true;
    // Short pause so dragging the hours slider settles before asking for a bigger grid.
    const timer = setTimeout(() => fetchField(toLL(origin), need).then(
      (field) => on && setGot({ key, field }), () => on && setGot({ key, field: null })), 250);
    return () => { on = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // While a larger grid loads, keep drawing from the one we have if it's the same place.
  const same = (a: string | null | undefined, b: string | null) => !!a && !!b && a.split('|')[1] === b.split('|')[1];
  const field = got && same(got.key, key) ? got.field : null;
  // Then sharpen it with real routes: the style in use first.
  const opts = live ? `${live.vehicle}${+live.avoidTolls}${+live.avoidFerries}${+live.gravel}` : '';
  const [tuned, setTuned] = useState<{ field: Field; opts: string; calib: Calib; done: boolean } | null>(null);
  useEffect(() => {
    if (!field || !live || got?.key !== key) return;
    let on = true, calib: Calib = {};
    const run = async () => {
      for (const s of [live.style, ...STYLE_ORDER.filter((x) => x !== live.style)]) {
        const probes = await fetchCalib(field, s, live, () => on).catch(() => []);
        if (!on) return;
        calib = { ...calib, [s]: probes };
        setTuned({ field, opts, calib, done: false });
      }
      setTuned({ field, opts, calib, done: true });
    };
    void run();
    return () => { on = false; };
    // Order depends on the style at the time; switching style needn't restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, got?.key === key, opts]);
  const calib = tuned && tuned.opts === opts && same(field && `|${field.origin}`, `|${tuned.field.origin}`) ? tuned.calib : NONE;

  const rangeMi = live?.rangeMi ?? 0, style = live?.style ?? 'pleasant';
  const reach = useMemo<Reach | null>(() => {
    if (!field || !need) return null;
    const rings = Object.fromEntries(STYLE_ORDER.map((s) => [s, timeRing(field, s, need, calib)])) as Reach['rings'];
    const out = Object.fromEntries(STYLE_ORDER.map((s) => [s, typicalMiles(rings[s], field.origin)])) as Reach['out'];
    return { field, calib, rings, out, tank: rangeRing(field, style, rangeMi) };
  }, [field, need, rangeMi, style, calib]);

  // Remember totals for the overview list.
  useEffect(() => {
    if (!base?.total) return;
    const next = { mi: Math.round(base.total.mi), sec: Math.round(base.total.sec), days: base.days.length }, old = base.trip.summary;
    if (old?.mi !== next.mi || old.sec !== next.sec || old.days !== next.days) {
      const s = useTrips.getState();
      s.put({ ...base.trip, summary: next });
    }
  }, [base]);

  if (!base) return null;
  const reachStatus = !key ? 'idle' : got?.key === key ? (!got.field ? 'error' : tuned?.field === got.field && tuned.done ? 'idle' : 'tuning') : 'loading';
  return { ...base, anchor, reach, reachStatus };
}
