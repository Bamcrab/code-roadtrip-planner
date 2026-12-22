import { miles } from './geo';
import { cached, politeJson } from './net';
import type { LngLat, Place } from './types';

const PHOTON = 'https://photon.komoot.io';
interface Feature { geometry: { coordinates: LngLat }; properties: Record<string, string | undefined> }

export function toPlace(f: Feature): Place {
  const p = f.properties;
  const name = p.name ?? ([p.housenumber, p.street].filter(Boolean).join(' ') || p.city || p.county || 'Dropped pin');
  const region = [p.city !== name ? p.city : undefined, p.state !== name ? p.state : undefined, p.country].filter(Boolean).slice(0, 2).join(', ');
  return { name, region, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
}

export async function searchPlaces(q: string, near?: LngLat): Promise<Place[]> {
  const bias = near ? `&lon=${near[0].toFixed(2)}&lat=${near[1].toFixed(2)}&zoom=6&location_bias_scale=0.3` : '';
  const { status, body } = await politeJson<{ features?: Feature[] }>(`${PHOTON}/api/?q=${encodeURIComponent(q)}&limit=7&lang=en${bias}`, {}, 300);
  if (status !== 200 || !body.features) throw new Error('Search failed');
  const seen = new Set<string>();
  return body.features.map(toPlace).filter((p) => { const k = `${p.name}|${p.region}`; return !seen.has(k) && !!seen.add(k); });
}

const TOWNS = ['city', 'town'].map((t) => `&osm_tag=place:${t}`).join('');
const ANY_PLACE = `${TOWNS}&osm_tag=place:village&osm_tag=place:hamlet`;

async function reverse(at: LngLat, radiusKm: number, tags: string): Promise<Place[]> {
  const c = `lon=${at[0].toFixed(4)}&lat=${at[1].toFixed(4)}`;
  return cached(`rev1|${c}|${radiusKm}|${tags}`, async () => {
    const { status, body } = await politeJson<{ features?: Feature[] }>(`${PHOTON}/reverse?${c}&radius=${radiusKm}&limit=6&lang=en${tags}`, {}, 300);
    if (status !== 200 || !body.features) throw new Error('Lookup failed');
    return body.features.map(toPlace).sort((a, b) => miles(at, [a.lon, a.lat]) - miles(at, [b.lon, b.lat]));
  });
}

const pin = (at: LngLat, name = 'Dropped pin', region = ''): Place => ({ name, region, lon: at[0], lat: at[1] });

/** Somewhere sensible to sleep: the nearest town, then any settlement, then the spot itself. */
export async function townNear(at: LngLat): Promise<Place> {
  try { return (await reverse(at, 35, TOWNS))[0] ?? (await reverse(at, 45, ANY_PLACE))[0] ?? pin(at); } catch { return pin(at); }
}

/** Zoomed out, a tap means "that town". Zoomed in, it means that exact spot. */
export async function placeAt(at: LngLat, zoom: number): Promise<Place> {
  try {
    const near = (await reverse(at, zoom < 7 ? 40 : 15, zoom < 8 ? TOWNS : ANY_PLACE))[0] ?? (await reverse(at, 40, ANY_PLACE))[0];
    if (!near) return pin(at);
    if (zoom < 10) return near;
    return miles(at, [near.lon, near.lat]) < 0.7 ? near : pin(at, `Near ${near.name}`, near.region);
  } catch { return pin(at); }
}
