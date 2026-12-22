import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

const LIBERTY = 'https://tiles.openfreemap.org/styles/liberty';
const HIDE = /^(park_outline|poi_|building|road_one_way|aeroway|airport|.*_rail|.*transit|landuse_(pitch|track|cemetery|hospital|school))/;

/** OpenFreeMap's Liberty on a globe, with its roads quietened so planned routes stand out. */
export async function baseStyle(): Promise<StyleSpecification> {
  const res = await fetch(LIBERTY);
  if (!res.ok) throw new Error('No map style');
  const s = (await res.json()) as StyleSpecification;
  s.projection = { type: 'globe' };
  s.sky = { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5, 0.6, 7, 0] };
  s.layers = s.layers.filter((l) => !HIDE.test(l.id)).map(quiet);
  return s;
}

function quiet(l: LayerSpecification): LayerSpecification {
  const paint = (p: Record<string, unknown>) => ({ ...l, paint: { ...(l.paint as object), ...p } }) as LayerSpecification;
  if (l.id === 'background') return paint({ 'background-color': '#eef0e6' });
  if (l.id === 'park') return paint({ 'fill-color': '#dbe6cf', 'fill-opacity': 0.55, 'fill-outline-color': 'rgba(0,0,0,0)' });
  if (l.id === 'water') return paint({ 'fill-color': '#9fc3d1' });
  if (l.type === 'line' && l.id.startsWith('waterway')) return paint({ 'line-color': '#9fc3d1' });
  if (l.type === 'line' && /^(road|bridge|tunnel)_/.test(l.id)) {
    const casing = l.id.includes('casing');
    if (l.id.includes('motorway')) return paint({ 'line-color': casing ? '#9aa39d' : '#c3cac4' });
    if (l.id.includes('trunk')) return paint({ 'line-color': casing ? '#b3bab4' : '#dde1dc' });
    return paint({ 'line-color': casing ? '#cdd2cd' : '#ffffff' });
  }
  return l;
}
