import type { Leg, Trip } from './types';
import type { Day } from './days';

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One track per day plus a waypoint per stop: what Garmin, Calimoto, OsmAnd and friends expect. */
export function toGpx(trip: Trip, days: Day[], legs: (Leg | undefined)[]): string {
  const wpts = trip.stops.map((s) => `  <wpt lat="${s.lat}" lon="${s.lon}"><name>${esc(s.name)}</name>${s.notes ? `<desc>${esc(s.notes)}</desc>` : ''}</wpt>`);
  const trks = days.map((d) => {
    const pts = legs.slice(d.from, d.to).flatMap((l) => l?.coords ?? []);
    const seg = pts.map(([x, y]) => `<trkpt lat="${y.toFixed(6)}" lon="${x.toFixed(6)}"/>`).join('');
    return `  <trk><name>${esc(`Day ${d.index + 1}: ${trip.stops[d.from].name} to ${trip.stops[d.to].name}`)}</name><trkseg>${seg}</trkseg></trk>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Daymark" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${esc(trip.name)}</name></metadata>\n${[...wpts, ...trks].join('\n')}\n</gpx>\n`;
}
