/** Internally everything is miles and seconds; units are only a display choice. */
export type LngLat = [number, number];
export type RouteStyle = 'efficient' | 'pleasant' | 'slow';
export type VehicleKind = 'motorcycle' | 'car' | 'ev' | 'camper';
export type Units = 'mi' | 'km';

export interface Place { name: string; region: string; lat: number; lon: number }

export interface Stop extends Place {
  id: string;
  /** Nights spent here. 0 means you pass through. */
  nights: number;
  /** Style of the leg that leaves this stop. */
  style: RouteStyle;
  notes: string;
}

export interface Trip {
  id: string;
  name: string;
  updatedAt: number;
  startDate: string;
  vehicle: VehicleKind;
  /** Miles on a full tank or charge. */
  rangeMi: number;
  /** Hours of driving or riding the user wants per day. */
  dayHours: number;
  units: Units;
  /** Style used for new legs and highlighted in the reach overlay. */
  style: RouteStyle;
  avoidTolls: boolean;
  avoidFerries: boolean;
  gravel: boolean;
  stops: Stop[];
  summary?: { mi: number; sec: number; days: number };
}

export interface Leg {
  mi: number;
  sec: number;
  /** Miles in manoeuvres that touch a freeway, as reported by the router. */
  freewayMi: number;
  coords: LngLat[];
  /** Seconds from the start of the leg at each coordinate. */
  cum: number[];
}

export type LegState =
  | { status: 'loading' }
  | { status: 'ok'; leg: Leg }
  | { status: 'error'; error: string };
