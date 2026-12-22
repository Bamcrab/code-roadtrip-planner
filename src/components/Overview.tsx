import { Plus, Trash2 } from 'lucide-react';
import { TEMPLATES, VEHICLES } from '../lib/catalog';
import { dist, dur, plural } from '../lib/format';
import type { Trip } from '../lib/types';
import { createTrip, deleteTrip, openTrip, useUI } from '../store';

const focus = (id: string) => useUI.setState({ focusId: id });

export function Overview({ trips, focusId }: { trips: Trip[]; focusId: string }) {
  return (
    <main className="overview">
      <header className="masthead">
        <h1><img src="./icon.svg" alt="" width="34" height="34" /> Daymark</h1>
        <button className="btn sign" onClick={() => createTrip()}><Plus size={18} aria-hidden /> New trip</button>
      </header>

      {trips.length > 0 && (
        <section aria-labelledby="yours">
          <h2 id="yours">Your trips</h2>
          <ul className="trips">
            {trips.map((t) => (
              <li key={t.id} data-on={t.id === focusId || undefined} onMouseEnter={() => focus(t.id)}>
                <button className="trip-open" onFocus={() => focus(t.id)} onClick={() => openTrip(t.id)}>
                  <strong>{t.name}</strong>
                  <span>{describe(t)}</span>
                </button>
                <button className="icon ghost" aria-label={`Delete ${t.name}`} title="Delete trip" onClick={() => deleteTrip(t.id)}><Trash2 size={17} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="ideas">
        <h2 id="ideas">{trips.length ? 'Start from an idea' : 'Pick a road to start from'}</h2>
        <ul className={trips.length ? 'trips small' : 'trips'}>
          {TEMPLATES.map((t) => (
            <li key={t.id} data-on={t.id === focusId || undefined} onMouseEnter={() => focus(t.id)}>
              <button className="trip-open" onFocus={() => focus(t.id)} onClick={() => createTrip(t.id)}>
                <strong>{t.name}</strong>
                <span>{t.blurb}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function describe(t: Trip): string {
  if (!t.stops.length) return 'No stops yet';
  if (t.stops.length === 1) return `Starts in ${t.stops[0].name}`;
  const s = t.summary;
  const ends = `${t.stops[0].name} to ${t.stops[t.stops.length - 1].name}`;
  return s ? `${plural(s.days, 'day')}, ${dist(s.mi, t.units)}, ${dur(s.sec)} by ${VEHICLES[t.vehicle].label.toLowerCase()}` : ends;
}
