import { useEffect, useMemo } from 'react';
import { Globe } from './components/Globe';
import { Overview } from './components/Overview';
import { ReachCard } from './components/ReachCard';
import { ToastBar } from './components/ToastBar';
import { TripPanel } from './components/TripPanel';
import { TEMPLATES, templateStops } from './lib/catalog';
import { blankTrip, loadCachedLegs, syncFromHash, useTrips, useUI } from './store';
import { useTripView } from './view';

const ideas = TEMPLATES.map((t) => blankTrip({ id: t.id, name: t.name, style: t.style, stops: templateStops(t) }));

export function App() {
  const view = useTripView();
  const trips = useTrips((s) => s.trips), focusId = useUI((s) => s.focusId);
  useEffect(() => {
    syncFromHash();
    addEventListener('popstate', syncFromHash);
    return () => removeEventListener('popstate', syncFromHash);
  }, []);

  // The most recent trip is preselected; with none, the first idea is.
  const focus = useMemo(() => [...trips, ...ideas].find((t) => t.id === focusId) ?? trips[0] ?? ideas[0], [trips, focusId]);
  useEffect(() => { if (!view) void loadCachedLegs(focus); }, [focus, !view]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="app" data-screen={view ? 'trip' : 'overview'}>
      <Globe view={view} focus={focus} />
      <div className="haze" aria-hidden="true" />
      <div className="scrim" aria-hidden="true" />
      {view ? <><TripPanel key={view.trip.id} view={view} /><ReachCard view={view} /></> : <Overview trips={trips} focusId={focus.id} />}
      <ToastBar total={view?.total ?? null} units={view?.trip.units ?? 'mi'} />
    </div>
  );
}
