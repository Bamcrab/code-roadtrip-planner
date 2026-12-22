import { Fuel, Moon, Zap } from 'lucide-react';
import { STYLES, STYLE_ORDER, VEHICLES } from '../lib/catalog';
import { SLACK } from '../lib/days';
import { dist, dur, hrs, plural } from '../lib/format';
import { patchStop, splitDays, useTrips, useUI, type Mode } from '../store';
import type { TripView } from '../view';

const go = (mode: Mode) => useUI.setState({ mode, pin: null });

export function ReachCard({ view }: { view: TripView }) {
  const { trip, days, anchor, reach, reachStatus, loop } = view;
  const showTank = useUI((s) => s.showTank), busy = useUI((s) => s.busy);
  const patch = useTrips((s) => s.patch);
  if (!trip.stops.length) return null;
  const last = trip.stops[trip.stops.length - 1], from = anchor && trip.stops[anchor.index];
  const over = days.filter((d) => d.complete && d.sec > trip.dayHours * 3600 * SLACK);
  const Tank = trip.vehicle === 'ev' ? Zap : Fuel;

  return (
    <section className="reach" aria-label="Day planner">
      <nav className="tabs" aria-label="Days">
        {days.length > 0 && <button aria-pressed={!anchor} onClick={() => go({ kind: 'trip' })}>Whole trip</button>}
        {days.map((d) => (
          <button key={d.index} aria-pressed={anchor?.day === d} data-over={over.includes(d) || undefined} onClick={() => go({ kind: 'from', stopId: trip.stops[d.from].id })}>Day {d.index + 1}</button>
        ))}
        {!loop && <button aria-pressed={!!anchor && !anchor.day} onClick={() => go({ kind: 'from', stopId: last.id })}>{days.length ? 'Keep going' : 'Day 1'}</button>}
      </nav>

      <div className="hours">
        <label htmlFor="hours">{trip.vehicle === 'motorcycle' ? 'Riding' : 'Driving'} per day</label>
        <input id="hours" type="range" min={2} max={14} step={0.5} value={trip.dayHours} onChange={(e) => patch(trip.id, { dayHours: +e.target.value })} />
        <output htmlFor="hours">{hrs(trip.dayHours)}</output>
      </div>

      {anchor && from ? (
        anchor.hours < 0.25 ? (
          <p className="line">Day {anchor.dayNumber} is full by the time you reach {from.name}.
            {anchor.index > 0 && <button className="btn quiet" onClick={() => patchStop(trip.id, from.id, { nights: 1 })}><Moon size={15} aria-hidden /> Stay the night there</button>}</p>
        ) : (
          <>
            <p className="line">
              <span>{anchor.usedSec > 0 ? <>From <b>{from.name}</b> with {dur(anchor.hours * 3600)} left on day {anchor.dayNumber}</> : <>Day {anchor.dayNumber} from <b>{from.name}</b></>}</span>
              <span className="hint">{reachStatus === 'loading' ? 'Working out the reach…' : reachStatus === 'error' ? 'Reach isn’t available right now.' : reachStatus === 'tuning' ? 'Sharpening with real routes…' : 'Tap the map to choose where it ends.'}</span>
            </p>
            <div className="bands" role="group" aria-label="Route style for new legs">
              {STYLE_ORDER.map((s) => (
                <button key={s} aria-pressed={trip.style === s} title={STYLES[s].blurb} style={{ '--c': STYLES[s].color, '--on': STYLES[s].ink } as React.CSSProperties} onClick={() => patch(trip.id, { style: s })}>
                  <b>{STYLES[s].label}</b><span>{reach ? <><i>about </i>{dist(round(reach.out[s]), trip.units)} out</> : '…'}</span>
                </button>
              ))}
            </div>
            <label className="check tank">
              <input type="checkbox" checked={showTank} onChange={(e) => useUI.setState({ showTank: e.target.checked })} />
              <Tank size={15} aria-hidden /> Show one {trip.vehicle === 'ev' ? 'charge' : 'tank'} ({dist(trip.rangeMi, trip.units)})
            </label>
          </>
        )
      ) : (
        <p className="line">
          {over.length ? `${plural(over.length, 'day')} over ${hrs(trip.dayHours)}.` : view.total ? `Every day fits in about ${hrs(trip.dayHours)}. Pick a day to see how far you could get.` : 'Working out the route…'}
          {over.length > 0 && <button className="btn quiet" disabled={!!busy} onClick={() => splitDays(trip.id)}><Moon size={15} aria-hidden /> {busy ? 'Finding towns…' : 'Add overnight stops'}</button>}
        </p>
      )}
      <p className="sr">{VEHICLES[trip.vehicle].label}</p>
    </section>
  );
}
const round = (mi: number) => Math.round(mi / 5) * 5;
