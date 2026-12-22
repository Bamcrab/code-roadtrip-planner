import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { dist } from '../lib/format';
import { searchPlaces } from '../lib/geocode';
import { toLL } from '../lib/geo';
import { bestInsertion, describeSlot } from '../lib/smart';
import type { Place, Trip } from '../lib/types';
import { addStop } from '../store';

export function StopSearch({ trip }: { trip: Trip }) {
  const [q, setQ] = useState(''), [hits, setHits] = useState<Place[] | null>(null), [at, setAt] = useState(0), [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null), empty = !trip.stops.length;

  useEffect(() => {
    const text = q.trim();
    setFailed(false);
    if (text.length < 2) return setHits(null);
    let on = true;
    const near = trip.stops[trip.stops.length - 1];
    const timer = setTimeout(() => searchPlaces(text, near && toLL(near)).then(
      (r) => { if (on) { setHits(r); setAt(0); } }, () => { if (on) { setHits(null); setFailed(true); } }), 320);
    return () => { on = false; clearTimeout(timer); };
    // Results depend on the text only; the bias point needn't trigger a new search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const pick = (p: Place) => {
    addStop(trip.id, p, bestInsertion(trip.stops, p).index, 0);
    setQ(''); setHits(null); input.current?.focus();
  };
  const open = !!hits;
  return (
    <div className="search">
      <Search size={18} aria-hidden />
      <input
        ref={input} value={q} role="combobox" aria-expanded={open} aria-controls="hits" aria-autocomplete="list" autoComplete="off" autoFocus={empty}
        aria-activedescendant={open && hits.length ? `hit-${at}` : undefined}
        aria-label={empty ? 'Where does the trip start?' : 'Add a stop'}
        placeholder={empty ? 'Where does the trip start?' : 'Add a stop, it goes where it fits best'}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { setQ(''); setHits(null); }
          if (!hits?.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % hits.length); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + hits.length) % hits.length); }
          if (e.key === 'Enter') { e.preventDefault(); pick(hits[at]); }
        }}
      />
      {failed && <p className="hits note">Search isn’t answering. You can still tap the map to add a stop.</p>}
      {open && (
        <ul className="hits" id="hits" role="listbox">
          {!hits.length && <li className="note">No places match “{q}”.</li>}
          {hits.map((p, i) => {
            const slot = bestInsertion(trip.stops, p);
            return (
              <li key={`${p.lat},${p.lon}`} id={`hit-${i}`} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onMouseDown={(e) => { e.preventDefault(); pick(p); }}>
                <span><b>{p.name}</b> {p.region}</span>
                {!empty && <small>{describeSlot(trip.stops, slot.index)}, about +{dist(slot.addedMi, trip.units)}</small>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
