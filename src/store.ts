import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { TEMPLATES, templateStops, uid, VEHICLES } from './lib/catalog';
import { computeDays, planSplits, type Day } from './lib/days';
import { townNear } from './lib/geocode';
import { miles, toLL } from './lib/geo';
import { peek } from './lib/net';
import { fetchLeg, legKey } from './lib/routing';
import { describeSlot } from './lib/smart';
import type { Leg, LegState, LngLat, Place, RouteStyle, Stop, Trip } from './lib/types';

const usesMiles = /-(US|GB|LR|MM)$/i.test(globalThis.navigator?.language ?? 'en-US');

export const blankTrip = (over: Partial<Trip> = {}): Trip => ({
  id: uid(), name: 'New trip', updatedAt: Date.now(), startDate: '', vehicle: 'motorcycle', rangeMi: VEHICLES.motorcycle.rangeMi,
  dayHours: 7, units: usesMiles ? 'mi' : 'km', style: 'pleasant', avoidTolls: false, avoidFerries: false, gravel: false, stops: [], ...over,
});

interface Trips {
  trips: Trip[];
  put: (t: Trip) => void;
  patch: (id: string, p: Partial<Trip>) => void;
  drop: (id: string) => void;
}
export const useTrips = create<Trips>()(persist((set) => ({
  trips: [],
  put: (t) => set((s) => ({ trips: s.trips.some((x) => x.id === t.id) ? s.trips.map((x) => (x.id === t.id ? t : x)) : [t, ...s.trips] })),
  patch: (id, p) => set((s) => ({ trips: s.trips.map((t) => (t.id === id ? { ...t, ...p, updatedAt: Date.now() } : t)) })),
  drop: (id) => set((s) => ({ trips: s.trips.filter((t) => t.id !== id) })),
}), { name: 'daymark-trips', version: 1 }));

/** Whole trip, or planning onward from one stop. */
export type Mode = { kind: 'trip' } | { kind: 'from'; stopId: string };
export interface Toast { id: string; text: string; undo?: Trip; before?: { mi: number; sec: number }; error?: boolean }

interface UI {
  tripId: string | null;
  focusId: string | null;
  mode: Mode;
  legs: Record<string, LegState>;
  showTank: boolean;
  pin: { at: LngLat; zoom: number } | null;
  toast: Toast | null;
  busy: string | null;
}
export const useUI = create<UI>()(() => ({
  tripId: null, focusId: null, mode: { kind: 'trip' }, legs: {}, showTank: true, pin: null, toast: null, busy: null,
}));
const ui = useUI.setState;

export const say = (text: string, extra: Partial<Toast> = {}) => ui({ toast: { id: uid(), text, ...extra } });
const trip = (id: string) => useTrips.getState().trips.find((t) => t.id === id);

// ---- navigation -------------------------------------------------------------

export function openTrip(id: string, push = true) {
  const t = trip(id);
  if (!t) return closeTrip(push);
  const last = t.stops[t.stops.length - 1];
  ui({ tripId: id, focusId: id, pin: null, mode: t.stops.length === 1 ? { kind: 'from', stopId: last.id } : { kind: 'trip' } });
  if (push) history.pushState(null, '', `#/trip/${id}`);
}
export function closeTrip(push = true) {
  ui({ tripId: null, pin: null, mode: { kind: 'trip' } });
  if (push) history.pushState(null, '', '#/');
}
export function syncFromHash() {
  const m = /^#\/trip\/(\w+)/.exec(location.hash);
  if (m && trip(m[1])) openTrip(m[1], false); else closeTrip(false);
}
export function createTrip(templateId?: string) {
  const tpl = TEMPLATES.find((t) => t.id === templateId);
  const t = blankTrip(tpl ? { name: tpl.name, style: tpl.style, dayHours: tpl.dayHours, stops: templateStops(tpl) } : {});
  useTrips.getState().put(t);
  openTrip(t.id);
}
export function deleteTrip(id: string) {
  const t = trip(id);
  if (!t) return;
  useTrips.getState().drop(id);
  ui({ focusId: null });
  say(`Deleted ${t.name}.`, { undo: t });
}

// ---- legs ---------------------------------------------------------------------

export function ensureLeg(a: Place, b: Place, style: RouteStyle, t: Trip, retry = false) {
  const key = legKey(a, b, style, t), cur = useUI.getState().legs[key];
  if (cur && !(retry && cur.status === 'error')) return;
  const put = (s: LegState) => ui((u) => ({ legs: { ...u.legs, [key]: s } }));
  put({ status: 'loading' });
  fetchLeg(a, b, style, t).then((leg) => put({ status: 'ok', leg }), (e: Error) => put({ status: 'error', error: e.message }));
}
/** Overview only: show routes already on the device, never ask the network. */
export async function loadCachedLegs(t: Trip) {
  const found: Record<string, LegState> = {};
  await Promise.all(t.stops.slice(1).map(async (b, i) => {
    const key = legKey(t.stops[i], b, t.stops[i].style, t);
    const leg = useUI.getState().legs[key] ? undefined : await peek<Leg>(key);
    if (leg) found[key] = { status: 'ok', leg };
  }));
  if (Object.keys(found).length) ui((u) => ({ legs: { ...found, ...u.legs } }));
}
export const legStates = (t: Trip, legs: Record<string, LegState>) =>
  t.stops.slice(1).map((b, i) => legs[legKey(t.stops[i], b, t.stops[i].style, t)]);
export const loaded = (s: LegState | undefined) => (s?.status === 'ok' ? s.leg : undefined);

function totals(t: Trip): { mi: number; sec: number } | undefined {
  const ls = legStates(t, useUI.getState().legs).map(loaded);
  if (!ls.length || !ls.every(Boolean)) return undefined;
  return { mi: ls.reduce((s, l) => s + l!.mi, 0), sec: ls.reduce((s, l) => s + l!.sec, 0) };
}

// ---- stops --------------------------------------------------------------------

/** The start never has nights, and stops always keep a valid shape after any edit. */
const tidy = (stops: Stop[]) => stops.map((s, i) => (i === 0 && s.nights ? { ...s, nights: 0 } : s));

/** Trips are named after their ends until someone types a name of their own. */
const autoName = (s: Stop[]) => (s.length > 1 ? (s[0].name === s[s.length - 1].name ? `${s[0].name} loop` : `${s[0].name} to ${s[s.length - 1].name}`) : 'New trip');

function edit(t: Trip, stops: Stop[], text: string) {
  const named = t.name.trim() && t.name !== 'New trip' && t.name !== autoName(t.stops);
  useTrips.getState().patch(t.id, { stops: tidy(stops), ...(named ? {} : { name: autoName(stops) }) });
  say(text, { undo: t, before: totals(t) });
}

export function addStop(id: string, place: Place, index: number, nights: number, planning = false) {
  const t = trip(id);
  if (!t) return;
  const prev = t.stops[index - 1], atEnd = index >= t.stops.length;
  const stop: Stop = { ...place, id: uid(), nights: index === 0 ? 0 : nights, style: atEnd || !prev ? t.style : prev.style, notes: '' };
  const stops = t.stops.slice();
  // The old last stop had no outgoing leg, so its style was never chosen: use the current one.
  if (atEnd && prev) stops[index - 1] = { ...prev, style: t.style };
  stops.splice(index, 0, stop);
  edit(t, stops, t.stops.length ? `Added ${place.name}, ${describeSlot(t.stops, index).replace(/^\w/, (c) => c.toLowerCase())}.` : `Starting from ${place.name}.`);
  const m = useUI.getState().mode;
  // Sleeping there, or extending today from the map: carry on planning from the new stop.
  const onward = stops.length === 1 || nights > 0 || (atEnd && planning);
  ui({ pin: null, mode: onward ? { kind: 'from', stopId: stop.id } : atEnd ? { kind: 'trip' } : m });
}

export function removeStop(id: string, stopId: string) {
  const t = trip(id), i = t?.stops.findIndex((s) => s.id === stopId) ?? -1;
  if (!t || i < 0) return;
  const m = useUI.getState().mode, stops = t.stops.filter((s) => s.id !== stopId);
  if (m.kind === 'from' && m.stopId === stopId) {
    const prev = stops[Math.max(0, i - 1)];
    ui({ mode: prev ? { kind: 'from', stopId: prev.id } : { kind: 'trip' } });
  }
  edit(t, stops, `Removed ${t.stops[i].name}.`);
}

export function moveStop(id: string, from: number, to: number) {
  const t = trip(id);
  if (!t || from === to || to < 0 || to >= t.stops.length) return;
  const stops = t.stops.slice(), [s] = stops.splice(from, 1);
  stops.splice(to, 0, s);
  edit(t, stops, `Moved ${s.name}.`);
}
export function reorder(id: string, stops: Stop[]) {
  const t = trip(id);
  if (t) edit(t, stops, 'Put the stops in a shorter order.');
}
export function patchStop(id: string, stopId: string, p: Partial<Stop>) {
  const t = trip(id);
  if (t) useTrips.getState().patch(id, { stops: tidy(t.stops.map((s) => (s.id === stopId ? { ...s, ...p } : s))) });
}
export function setStyleEverywhere(id: string, style: RouteStyle) {
  const t = trip(id);
  if (!t) return;
  useTrips.getState().patch(id, { style });
  edit({ ...t }, t.stops.map((s) => ({ ...s, style })), 'Changed every leg.');
}
export function undo(toast: Toast) {
  if (toast.undo) useTrips.getState().put(toast.undo);
  ui({ toast: null });
}

/** Add overnight stops so no day (or just this one) runs past the daily hours. */
export async function splitDays(id: string, only?: Day) {
  const t = trip(id);
  if (!t || useUI.getState().busy) return;
  const legs = legStates(t, useUI.getState().legs).map(loaded);
  const from = only?.from ?? 0, to = only?.to ?? t.stops.length - 1;
  const part = legs.slice(from, to);
  if (!part.length || !part.every(Boolean)) return say('Still working out the route. Try again once every leg has loaded.');
  ui({ busy: 'split' });
  try {
    const splits = planSplits(t.stops.slice(from, to + 1), part as Leg[], t.dayHours * 3600);
    if (!splits.length) return say('Every day already fits.');
    const nightAt = new Set<string>(), fresh = new Map<number, Stop[]>();
    for (const s of splits) {
      if (s.kind === 'existing') { nightAt.add(t.stops[from + s.stop].id); continue; }
      const leg = from + s.leg, place = await townNear(s.at), mine = fresh.get(leg) ?? [];
      const near = [t.stops[leg], t.stops[leg + 1], ...mine].find((x) => miles(toLL(x), toLL(place)) < 4);
      if (near) { if (near !== t.stops[0] && near !== t.stops[t.stops.length - 1]) nightAt.add(near.id); continue; }
      fresh.set(leg, [...mine, { ...place, id: uid(), nights: 1, style: t.stops[leg].style, notes: '' }]);
    }
    if (trip(id) !== t) return say('The trip changed while planning, so nothing was added. Try again.');
    const stops = t.stops.flatMap((s, i) => [nightAt.has(s.id) ? { ...s, nights: Math.max(1, s.nights) } : s, ...(fresh.get(i) ?? [])]);
    const days = computeDays({ stops, startDate: '' }, []).length;
    ui({ mode: { kind: 'trip' } });
    edit(t, stops, `Planned ${days} days of up to ${t.dayHours}h.`);
  } finally { ui({ busy: null }); }
}

/** Drop a town in roughly half way along a leg. */
export async function addHalfway(id: string, legIndex: number, leg: Leg) {
  const mid = leg.cum.findIndex((c) => c >= leg.sec / 2);
  if (useUI.getState().busy) return;
  ui({ busy: 'half' });
  try {
    const place = await townNear(leg.coords[Math.max(0, mid)]);
    addStop(id, place, legIndex + 1, 0);
  } finally { ui({ busy: null }); }
}
