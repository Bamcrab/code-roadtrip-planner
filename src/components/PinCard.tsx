import { useEffect, useState } from 'react';
import { MapPin, Moon, X } from 'lucide-react';
import { STYLES } from '../lib/catalog';
import { dist, dur } from '../lib/format';
import { placeAt } from '../lib/geocode';
import { toLL } from '../lib/geo';
import { estimateSec } from '../lib/reach';
import { bestInsertion, describeSlot } from '../lib/smart';
import type { LngLat, Place } from '../lib/types';
import { addStop, useUI } from '../store';
import type { TripView } from '../view';

export function PinCard({ view, pin }: { view: TripView; pin: { at: LngLat; zoom: number } }) {
  const { trip, anchor, reach, loop } = view;
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => { let on = true; void placeAt(pin.at, pin.zoom).then((p) => on && setPlace(p)); return () => { on = false; }; }, [pin]);
  const close = <button className="icon ghost" aria-label="Close" onClick={() => useUI.setState({ pin: null })}><X size={16} /></button>;
  if (!place) return <div className="pin"><div className="pin-head"><b>Looking here…</b>{close}</div></div>;

  // Planning a day: the new stop belongs to that day. Otherwise anywhere it fits.
  const lastIdx = trip.stops.length - 1;
  const slot = !anchor ? bestInsertion(trip.stops, place)
    : anchor.index === lastIdx && !loop ? { index: trip.stops.length, addedMi: 0 }
      : bestInsertion(trip.stops, place, anchor.index + 1, anchor.day?.to ?? lastIdx);
  const sec = anchor && reach ? estimateSec(reach.field, toLL(place), trip.style, reach.calib) : null;
  const left = (anchor?.hours ?? 0) * 3600, fits = sec !== null && sec <= left * 1.03;
  return (
    <div className="pin">
      <div className="pin-head"><span><b>{place.name}</b><small>{place.region}</small></span>{close}</div>
      {anchor && reach && (
        <p data-fits={fits || undefined}>{sec === null ? 'Well past this day.' : fits ? `About ${dur(round(sec))} at ${STYLES[trip.style].label.toLowerCase()} pace. Fits.` : `About ${dur(round(sec))}, ${dur(round(sec - left))} too far for this day.`}</p>
      )}
      {!anchor && trip.stops.length > 0 && <p>{describeSlot(trip.stops, slot.index)}, about +{dist(slot.addedMi, trip.units)}</p>}
      <div className="pin-actions">
        {!trip.stops.length ? <button className="btn sign" onClick={() => addStop(trip.id, place, 0, 0)}><MapPin size={16} aria-hidden /> Start here</button> : <>
          <button className="btn sign" onClick={() => addStop(trip.id, place, slot.index, 1)}><Moon size={16} aria-hidden /> Stay the night</button>
          <button className="btn quiet" onClick={() => addStop(trip.id, place, slot.index, 0, !!anchor)}>Pass through</button></>}
      </div>
    </div>
  );
}
const round = (s: number) => Math.max(300, Math.round(s / 300) * 300);
