import { Fragment, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Download, GripVertical, Minus, Moon, Plus, Route, SlidersHorizontal, X } from 'lucide-react';
import { STYLES, STYLE_ORDER, VEHICLES } from '../lib/catalog';
import { SLACK, type Day } from '../lib/days';
import { dayLabel, dist, dur, hrs, KM, plural } from '../lib/format';
import { toGpx } from '../lib/gpx';
import { legKey } from '../lib/routing';
import { betterOrder } from '../lib/smart';
import type { Stop, Trip, VehicleKind } from '../lib/types';
import { addHalfway, closeTrip, ensureLeg, moveStop, patchStop, removeStop, reorder, setStyleEverywhere, splitDays, useTrips, useUI } from '../store';
import type { TripView } from '../view';
import { RoadStrip } from './RoadStrip';
import { StopSearch } from './StopSearch';

export function TripPanel({ view }: { view: TripView }) {
  const { trip, days, legs, total } = view;
  const patch = useTrips((s) => s.patch);
  const [settings, setSettings] = useState(false), [open, setOpen] = useState<string | null>(null), [drag, setDrag] = useState<number | null>(null), [over, setOver] = useState<number | null>(null);
  const better = betterOrder(trip.stops);

  const save = () => {
    const url = URL.createObjectURL(new Blob([toGpx(trip, days, legs)], { type: 'application/gpx+xml' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${trip.name.replace(/[^\w -]+/g, '').trim() || 'trip'}.gpx` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const row = (i: number) => (
    <StopRow key={trip.stops[i].id} trip={trip} i={i} open={open === trip.stops[i].id} toggle={() => setOpen(open === trip.stops[i].id ? null : trip.stops[i].id)}
      dropping={over === i && drag !== null && drag !== i}
      dnd={{
        onDragStart: () => setDrag(i), onDragEnd: () => { setDrag(null); setOver(null); },
        onDragOver: (e) => { if (drag !== null) { e.preventDefault(); if (over !== i) setOver(i); } },
        onDrop: (e) => { e.preventDefault(); if (drag !== null) moveStop(trip.id, drag, i); setDrag(null); setOver(null); },
      }} />
  );

  return (
    <aside className="panel" aria-label="Itinerary">
      <header>
        <div className="bar">
          <button className="btn quiet" onClick={() => closeTrip()}><ArrowLeft size={17} aria-hidden /> All trips</button>
          <span />
          <button className="icon" aria-label="Download GPX" title={total ? 'Download GPX for your GPS' : 'Ready once every leg has loaded'} disabled={!total} onClick={save}><Download size={18} /></button>
          <button className="icon" aria-label="Trip settings" title="Trip settings" aria-expanded={settings} onClick={() => setSettings(!settings)}><SlidersHorizontal size={18} /></button>
        </div>
        <input className="title" aria-label="Trip name" value={trip.name} onChange={(e) => patch(trip.id, { name: e.target.value })} onFocus={(e) => trip.name === 'New trip' && e.target.select()} />
        {trip.stops.length > 1 && (
          <p className="totals">{plural(days.length, 'day')}, {total ? <>{dist(total.mi, trip.units)}, {dur(total.sec)} {trip.vehicle === 'motorcycle' ? 'riding' : 'driving'}</> : 'working out the route…'}</p>
        )}
        {settings && <Settings trip={trip} />}
        <StopSearch trip={trip} />
      </header>

      <div className="itinerary">
        {!trip.stops.length && <p className="empty">Search for a starting point, or tap the globe. You’ll then see how far one day can take you.</p>}
        {better && (
          <p className="suggest"><Route size={17} aria-hidden /><span>Visiting these stops in another order would be a good deal shorter.</span><button className="btn quiet" onClick={() => reorder(trip.id, better)}>Reorder</button></p>
        )}
        {trip.stops.length === 1 && <ol>{row(0)}</ol>}
        {days.map((d) => (
          <section key={d.index} className="day">
            <DayHead view={view} day={d} />
            <ol>
              {d.index === 0 && row(0)}
              {trip.stops.slice(d.from + 1, d.to + 1).map((s, k) => {
                const i = d.from + 1 + k;
                return <Fragment key={s.id}><LegRow view={view} i={i - 1} />{row(i)}</Fragment>;
              })}
            </ol>
          </section>
        ))}
      </div>
    </aside>
  );
}

function DayHead({ view, day }: { view: TripView; day: Day }) {
  const { trip, anchor } = view, busy = useUI((s) => s.busy);
  const over = day.complete && day.sec > trip.dayHours * 3600 * SLACK;
  return (
    <div className="day-head" data-on={anchor?.day === day || undefined}>
      <button onClick={() => useUI.setState({ mode: { kind: 'from', stopId: trip.stops[day.from].id }, pin: null })}>
        <span className="day-title"><h3>Day {day.index + 1}</h3>{day.date && <time>{dayLabel(day.date)}</time>}</span>
        <span className="day-sum">{day.complete ? `${dist(day.mi, trip.units)}, ${dur(day.sec)}` : '…'}</span>
        <RoadStrip sec={day.sec} hours={trip.dayHours} ready={day.complete} />
      </button>
      {over && (
        <p>{dur(day.sec - trip.dayHours * 3600)} over your {hrs(trip.dayHours)} day.
          <button disabled={!!busy} onClick={() => splitDays(trip.id, day)}>{busy === 'split' ? 'Finding a town…' : 'Split this day'}</button></p>
      )}
    </div>
  );
}

type Dnd = Pick<React.LiHTMLAttributes<HTMLLIElement>, 'onDragStart' | 'onDragEnd' | 'onDragOver' | 'onDrop'>;
function StopRow({ trip, i, open, toggle, dnd, dropping }: { trip: Trip; i: number; open: boolean; toggle: () => void; dnd: Dnd; dropping: boolean }) {
  const s = trip.stops[i], set = (p: Partial<Stop>) => patchStop(trip.id, s.id, p);
  const [grab, setGrab] = useState(false);
  return (
    <li className="stop" data-drop={dropping || undefined} draggable={grab} {...dnd} onDragEnd={(e) => { setGrab(false); dnd.onDragEnd?.(e); }}>
      <div className="stop-row">
        <span className="num" data-night={s.nights > 0 || undefined} onMouseDown={() => setGrab(true)} onMouseUp={() => setGrab(false)} title="Drag to reorder"><b>{i + 1}</b><GripVertical size={15} aria-hidden /></span>
        <button className="name" aria-expanded={open} onClick={toggle}><b>{s.name}</b><small>{s.region}</small></button>
        {i > 0 && (
          <button className="night" aria-pressed={s.nights > 0} aria-label={s.nights ? `Staying ${plural(s.nights, 'night')} in ${s.name}. Pass through instead` : `Stay the night in ${s.name}`} title={s.nights ? 'Pass through instead' : 'Stay the night'} onClick={() => set({ nights: s.nights ? 0 : 1 })}>
            <Moon size={15} aria-hidden />{s.nights > 1 && s.nights}
          </button>
        )}
        <button className="icon ghost" aria-label={`Remove ${s.name}`} title="Remove stop" onClick={() => removeStop(trip.id, s.id)}><X size={17} /></button>
      </div>
      {open && (
        <div className="detail">
          <div className="tools">
            <button className="btn quiet" onClick={() => useUI.setState({ mode: { kind: 'from', stopId: s.id }, pin: null })}>Show reach from here</button>
            {s.nights > 0 && (
              <span className="stepper"><button className="icon" aria-label="One night fewer" onClick={() => set({ nights: s.nights - 1 })}><Minus size={15} /></button>{plural(s.nights, 'night')}<button className="icon" aria-label="One night more" onClick={() => set({ nights: s.nights + 1 })}><Plus size={15} /></button></span>
            )}
            <button className="icon" aria-label="Move earlier" title="Move earlier" disabled={i === 0} onClick={() => moveStop(trip.id, i, i - 1)}><ArrowUp size={16} /></button>
            <button className="icon" aria-label="Move later" title="Move later" disabled={i === trip.stops.length - 1} onClick={() => moveStop(trip.id, i, i + 1)}><ArrowDown size={16} /></button>
          </div>
          <textarea aria-label={`Notes for ${s.name}`} placeholder="Notes: where to stay, what to see" rows={2} value={s.notes} onChange={(e) => set({ notes: e.target.value })} />
        </div>
      )}
    </li>
  );
}

function LegRow({ view, i }: { view: TripView; i: number }) {
  const { trip, states, legs } = view, s = trip.stops[i], next = trip.stops[i + 1], st = states[i], leg = legs[i];
  const [open, setOpen] = useState(false);
  const all = useUI((u) => u.legs), busy = useUI((u) => u.busy);
  const style = STYLES[s.style];
  const compare = () => { if (!open) STYLE_ORDER.forEach((x) => ensureLeg(s, next, x, trip)); setOpen(!open); };
  return (
    <li className="leg" style={{ '--c': style.color, '--on': style.ink } as React.CSSProperties}>
      <button className="leg-row" aria-expanded={open} onClick={compare} title="Compare route styles">
        <span className="tag">{style.label}</span>
        {leg ? <span>{dist(leg.mi, trip.units)}, {dur(leg.sec)}</span> : <span>{st?.status === 'error' ? 'No route' : 'Finding the road…'}</span>}
      </button>
      {st?.status === 'error' && <p className="warn">{st.error} <button onClick={() => ensureLeg(s, next, s.style, trip, true)}>Try again</button></p>}
      {leg && s.style === 'slow' && leg.freewayMi >= 1 && <p className="warn">Up to {dist(leg.freewayMi, trip.units)} of freeway can’t be avoided here.</p>}
      {open && (
        <div className="compare">
          {STYLE_ORDER.map((x) => {
            const r = all[legKey(s, next, x, trip)];
            return (
              <button key={x} aria-pressed={x === s.style} style={{ '--c': STYLES[x].color, '--on': STYLES[x].ink } as React.CSSProperties} onClick={() => patchStop(trip.id, s.id, { style: x })}>
                <span className="tag">{STYLES[x].label}</span>
                {r?.status === 'ok' ? <><b>{dur(r.leg.sec)}</b><span>{dist(r.leg.mi, trip.units)}</span><small>{r.leg.freewayMi < 1 ? 'no freeway' : `${Math.min(100, Math.round((r.leg.freewayMi / r.leg.mi) * 100))}% freeway`}</small></> : <small>{r?.status === 'error' ? 'No route' : 'Checking…'}</small>}
              </button>
            );
          })}
          <div className="tools">
            <button className="btn quiet" onClick={() => setStyleEverywhere(trip.id, s.style)}>Use {style.label.toLowerCase()} for every leg</button>
            {leg && <button className="btn quiet" disabled={!!busy} onClick={() => addHalfway(trip.id, i, leg)}>{busy === 'half' ? 'Finding a town…' : 'Add a stop halfway'}</button>}
          </div>
        </div>
      )}
    </li>
  );
}

function Settings({ trip }: { trip: Trip }) {
  const patch = useTrips((s) => s.patch), set = (p: Partial<Trip>) => patch(trip.id, p);
  const k = trip.units === 'km' ? KM : 1;
  const [range, setRange] = useState<string | null>(null);
  return (
    <div className="settings">
      <label>Vehicle
        <select value={trip.vehicle} onChange={(e) => { const v = e.target.value as VehicleKind; set({ vehicle: v, rangeMi: VEHICLES[v].rangeMi }); }}>
          {Object.entries(VEHICLES).map(([id, v]) => <option key={id} value={id}>{v.label}</option>)}
        </select>
      </label>
      <label>{trip.vehicle === 'ev' ? 'Range per charge' : 'Range per tank'} ({trip.units})
        <input type="number" min={20} max={1500} value={range ?? Math.round(trip.rangeMi * k)} onBlur={() => setRange(null)}
          onChange={(e) => { setRange(e.target.value); const v = +e.target.value / k; if (v >= 20 && v <= 1500) set({ rangeMi: v }); }} />
      </label>
      <label>Leaving on<input type="date" value={trip.startDate} onChange={(e) => set({ startDate: e.target.value })} /></label>
      <label>Distances in
        <select value={trip.units} onChange={(e) => set({ units: e.target.value as Trip['units'] })}><option value="mi">Miles</option><option value="km">Kilometres</option></select>
      </label>
      <label className="check"><input type="checkbox" checked={trip.avoidTolls} onChange={(e) => set({ avoidTolls: e.target.checked })} /> Avoid tolls</label>
      <label className="check"><input type="checkbox" checked={trip.avoidFerries} onChange={(e) => set({ avoidFerries: e.target.checked })} /> Avoid ferries</label>
      <label className="check"><input type="checkbox" checked={trip.gravel} onChange={(e) => set({ gravel: e.target.checked })} /> Gravel is fine</label>
    </div>
  );
}
