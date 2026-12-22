import type { RouteStyle, Stop, VehicleKind } from './types';

export const STYLES: Record<RouteStyle, {
  label: string; blurb: string; color: string; ink: string;
  /** Multiplier from OSRM's fastest-road time to this style's time. A regional average (measured over 20 US/EU routes); probes refine it. */
  timeFactor: number; distFactor: number;
}> = {
  efficient: { label: 'Efficient', blurb: 'Most miles per hour, freeways included', color: '#006b45', ink: '#ffffff', timeFactor: 0.88, distFactor: 1 },
  pleasant: { label: 'Pleasant', blurb: 'Trades some pace for better roads', color: '#8a4a1f', ink: '#ffffff', timeFactor: 1.15, distFactor: 1 },
  slow: { label: 'Slow', blurb: 'No freeways, just the smaller roads', color: '#ffcd00', ink: '#17211d', timeFactor: 1.5, distFactor: 1.06 },
};
export const STYLE_ORDER: RouteStyle[] = ['efficient', 'pleasant', 'slow'];

export const VEHICLES: Record<VehicleKind, { label: string; rangeMi: number; costing: 'motorcycle' | 'auto'; refuel: string }> = {
  motorcycle: { label: 'Motorcycle', rangeMi: 180, costing: 'motorcycle', refuel: 'Fuel' },
  car: { label: 'Car', rangeMi: 380, costing: 'auto', refuel: 'Fuel' },
  ev: { label: 'Electric car', rangeMi: 240, costing: 'auto', refuel: 'Charge' },
  camper: { label: 'Camper', rangeMi: 350, costing: 'auto', refuel: 'Fuel' },
};

type Seed = [name: string, region: string, lat: number, lon: number, nights: number];
export interface Template { id: string; name: string; blurb: string; style: RouteStyle; dayHours: number; stops: Seed[] }

export const TEMPLATES: Template[] = [
  { id: 't-pch', name: 'Pacific Coast', blurb: 'San Francisco to Santa Barbara by the sea', style: 'pleasant', dayHours: 5, stops: [
    ['San Francisco', 'California', 37.7749, -122.4194, 0], ['Half Moon Bay', 'California', 37.4636, -122.4286, 0], ['Santa Cruz', 'California', 36.9741, -122.0308, 0], ['Monterey', 'California', 36.6002, -121.8947, 1],
    ['Cambria', 'California', 35.5641, -121.0808, 1], ['Santa Barbara', 'California', 34.4208, -119.6982, 0]] },
  { id: 't-ridge', name: 'Blue Ridge', blurb: 'Shenandoah down to the Smokies, no freeways', style: 'slow', dayHours: 6, stops: [
    ['Front Royal', 'Virginia', 38.9182, -78.1944, 0], ['Roanoke', 'Virginia', 37.271, -79.9414, 1],
    ['Boone', 'North Carolina', 36.2168, -81.6746, 1], ['Asheville', 'North Carolina', 35.5951, -82.5515, 1],
    ['Robbinsville', 'North Carolina', 35.3229, -83.8074, 0]] },
  { id: 't-canyon', name: 'Canyon Loop', blurb: 'Colorado passes and Utah red rock, back to Denver', style: 'pleasant', dayHours: 7, stops: [
    ['Denver', 'Colorado', 39.7392, -104.9903, 0], ['Ouray', 'Colorado', 38.0228, -107.6714, 1],
    ['Moab', 'Utah', 38.5733, -109.5498, 1], ['Torrey', 'Utah', 38.2994, -111.4196, 1],
    ['Page', 'Arizona', 36.9147, -111.4558, 1], ['Durango', 'Colorado', 37.2753, -107.8801, 1],
    ['Denver', 'Colorado', 39.7392, -104.9903, 0]] },
  { id: 't-alps', name: 'Alpine Passes', blurb: 'Munich to Interlaken over the high roads, best in summer', style: 'slow', dayHours: 7, stops: [
    ['Munich', 'Bavaria', 48.1374, 11.5755, 0], ['Bormio', 'Lombardy', 46.4675, 10.3705, 1],
    ['Andermatt', 'Uri', 46.6357, 8.5939, 1], ['Interlaken', 'Bern', 46.6863, 7.8632, 0]] },
];

export const uid = () => Math.random().toString(36).slice(2, 10);

export function templateStops(t: Template): Stop[] {
  return t.stops.map(([name, region, lat, lon, nights]) => ({ id: uid(), name, region, lat, lon, nights, style: t.style, notes: '' }));
}
