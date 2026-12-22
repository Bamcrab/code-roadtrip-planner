import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapLibreMap, Marker, NavigationControl, Popup, ScaleControl, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Feature, FeatureCollection } from 'geojson';
import { STYLES, STYLE_ORDER } from '../lib/catalog';
import { bounds, toLL } from '../lib/geo';
import { hrs } from '../lib/format';
import { legStates, loaded, splitDays, useUI } from '../store';
import type { LngLat, Trip } from '../lib/types';
import type { TripView } from '../view';
import { baseStyle } from './mapStyle';
import { PinCard } from './PinCard';

setWorkerUrl(workerUrl);
const fc = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });
const line = (coordinates: LngLat[], properties: Record<string, unknown>): Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
const point = (coordinates: LngLat, properties: Record<string, unknown>): Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });

const TANK = '#0b5fa5', INK = '#17211d';
const styleColor = ['match', ['get', 'style'], ...STYLE_ORDER.flatMap((s) => [s, STYLES[s].color]), '#8b958f'] as never;

const narrow = () => innerWidth < 820;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function padding(screen: 'overview' | 'trip') {
  if (screen === 'overview') return narrow() ? { left: 0, right: 0, top: 0, bottom: innerHeight * 0.62 } : { left: innerWidth * 0.42, right: 0, top: 0, bottom: 0 };
  // Keep the trip in whatever space the planner card leaves free right now.
  const card = document.querySelector<HTMLElement>('.reach');
  const bottom = innerHeight - (card ? card.offsetTop : innerHeight * 0.62) + 26;
  return narrow() ? { left: 26, right: 26, top: 30, bottom } : { left: 440, right: 60, top: 70, bottom };
}

function addLayers(map: MapLibreMap) {
  const under = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  for (const id of ['reach', 'tank', 'routes', 'spots']) map.addSource(id, { type: 'geojson', data: fc([]) });
  const on = ['get', 'on'] as never;
  map.addLayer({ id: 'reach-fill', type: 'fill', source: 'reach', paint: { 'fill-color': styleColor, 'fill-opacity': ['case', on, 0.2, 0.07] } }, under);
  map.addLayer({ id: 'reach-line', type: 'line', source: 'reach', filter: ['!', on], paint: { 'line-color': styleColor, 'line-width': 1.5, 'line-opacity': 0.8 } }, under);
  map.addLayer({ id: 'reach-edge', type: 'line', source: 'reach', filter: on, paint: { 'line-color': INK, 'line-width': 5, 'line-opacity': 0.55 } }, under);
  map.addLayer({ id: 'reach-line-on', type: 'line', source: 'reach', filter: on, paint: { 'line-color': styleColor, 'line-width': 3 } }, under);
  map.addLayer({ id: 'tank-line', type: 'line', source: 'tank', paint: { 'line-color': TANK, 'line-width': 2, 'line-dasharray': [3, 2] } }, under);
  const dim = ['case', on, 1, 0.35] as never, round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  map.addLayer({ id: 'route-guess', type: 'line', source: 'routes', filter: ['get', 'guess'], layout: round, paint: { 'line-color': INK, 'line-width': 2, 'line-dasharray': [0.5, 2.5], 'line-opacity': 0.7 } }, under);
  map.addLayer({ id: 'route-casing', type: 'line', source: 'routes', filter: ['!', ['get', 'guess']], layout: round, paint: { 'line-color': INK, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 4, 8, 8], 'line-opacity': dim } }, under);
  map.addLayer({ id: 'route-line', type: 'line', source: 'routes', filter: ['!', ['get', 'guess']], layout: round, paint: { 'line-color': styleColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 2, 8, 4.5], 'line-opacity': dim } }, under);
  const font = { 'text-font': ['Noto Sans Bold'] };
  map.addLayer({ id: 'reach-label', type: 'symbol', source: 'reach', layout: { ...font, 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'label'], 'text-size': 12 }, paint: { 'text-color': INK, 'text-halo-color': '#fff', 'text-halo-width': 2 } });
  map.addLayer({ id: 'tank-label', type: 'symbol', source: 'tank', layout: { ...font, 'symbol-placement': 'line', 'symbol-spacing': 500, 'text-field': ['get', 'label'], 'text-size': 11 }, paint: { 'text-color': TANK, 'text-halo-color': '#fff', 'text-halo-width': 2 } });
  map.addLayer({ id: 'refuel', type: 'circle', source: 'spots', paint: { 'circle-radius': 8, 'circle-color': TANK, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-opacity': dim, 'circle-stroke-opacity': dim } });
  map.addLayer({ id: 'refuel-text', type: 'symbol', source: 'spots', layout: { ...font, 'text-field': ['get', 'label'], 'text-size': 10, 'text-allow-overlap': true }, paint: { 'text-color': '#fff', 'text-opacity': dim } });
}

export function Globe({ view, focus }: { view: TripView | null; focus: Trip }) {
  const box = useRef<HTMLDivElement>(null), mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false), [failed, setFailed] = useState(false);
  const legStore = useUI((s) => s.legs), pin = useUI((s) => s.pin), showTank = useUI((s) => s.showTank);
  const viewRef = useRef(view), scale = useRef<ScaleControl | null>(null);
  viewRef.current = view;

  useEffect(() => {
    let map: MapLibreMap | null = null, gone = false;
    baseStyle().then((style: StyleSpecification) => {
      if (gone || !box.current) return;
      map = new MapLibreMap({ container: box.current, style, center: [-100, 40], zoom: 1.6, attributionControl: { compact: true, customAttribution: 'Routes: Valhalla/FOSSGIS, OSRM. Search: Photon' }, maxPitch: 0, dragRotate: false });
      map.touchZoomRotate.disableRotation();
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
      map.addControl((scale.current = new ScaleControl({ unit: 'imperial' })), 'bottom-right');
      if (narrow()) map.once('load', () => box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
      map.on('load', () => { if (map) { addLayers(map); mapRef.current = map; setReady(true); } });
      map.on('click', (e) => { if (viewRef.current) useUI.setState({ pin: { at: [e.lngLat.lng, e.lngLat.lat], zoom: map!.getZoom() } }); });
      if (import.meta.env.DEV) Object.assign(window, { __map: map });
    }, () => setFailed(true));
    return () => { gone = true; map?.remove(); mapRef.current = null; };
  }, []);

  const trip = view?.trip ?? focus;
  const states = useMemo(() => legStates(trip, legStore), [trip, legStore]);
  const activeDay = view?.anchor?.day ?? null, focused = !!view?.anchor;

  // Routes and refuel spots
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const isOn = (leg: number) => !focused || (!!activeDay && leg >= activeDay.from && leg < activeDay.to);
    (map.getSource('routes') as GeoJSONSource).setData(fc(states.map((s, i) => {
      const leg = loaded(s), a = trip.stops[i];
      return line(leg?.coords ?? [toLL(a), toLL(trip.stops[i + 1])], { style: a.style, guess: !leg, on: isOn(i) });
    })));
    (map.getSource('spots') as GeoJSONSource).setData(fc((view?.refuels ?? []).map((r) => point(r.at, { label: trip.vehicle === 'ev' ? 'C' : 'F', on: !focused || r.day === activeDay }))));
  }, [ready, trip, states, view?.refuels, activeDay, focused]);

  useEffect(() => { if (ready) scale.current?.setUnit(trip.units === 'km' ? 'metric' : 'imperial'); }, [ready, trip.units]);

  // Reach bands, widest first so the narrower ones sit on top
  const reach = view?.reach ?? null, hours = view?.anchor?.hours ?? 0;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const poly = (ring: LngLat[], properties: Record<string, unknown>): Feature => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [ring] } });
    (map.getSource('reach') as GeoJSONSource).setData(fc(reach ? STYLE_ORDER.map((s) => poly(reach.rings[s], { style: s, on: s === trip.style, label: `${STYLES[s].label} ${hrs(hours)}` })) : []));
    (map.getSource('tank') as GeoJSONSource).setData(fc(reach && showTank ? [poly(reach.tank, { label: trip.vehicle === 'ev' ? 'One charge' : 'One tank' })] : []));
  }, [ready, reach, trip.style, trip.vehicle, hours, showTank]);

  // Numbered stops and day-limit flags
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const made: Marker[] = [];
    const put = (at: LngLat, cls: string, text: string, label: string, onClick?: () => void) => {
      const el = document.createElement(onClick ? 'button' : 'div');
      el.className = `mark ${cls}`; el.textContent = text;
      if (onClick) { el.setAttribute('aria-label', label); el.title = label; el.addEventListener('click', (e) => { e.stopPropagation(); onClick(); }); }
      made.push(new Marker({ element: el, opacityWhenCovered: 0 }).setLngLat(at).addTo(map));
    };
    const skipLast = view ? view.loop : trip.stops.length > 2 && trip.stops[0].name === trip.stops[trip.stops.length - 1].name;
    trip.stops.forEach((s, i) => {
      if (skipLast && i === trip.stops.length - 1) return;
      if (!view) return put(toLL(s), 'm-dot', '', s.name);
      put(toLL(s), s.nights > 0 || i === 0 ? 'm-night' : 'm-pass', String(i + 1), `Plan from ${s.name}`, () => useUI.setState({ mode: { kind: 'from', stopId: s.id }, pin: null }));
    });
    view?.limits.forEach(({ at, day }) => put(at, 'm-limit', hrs(trip.dayHours), `Day ${day.index + 1} reaches ${hrs(trip.dayHours)} here. Split the day`, () => splitDays(trip.id, day)));
    return () => made.forEach((m) => m.remove());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, trip.stops, trip.dayHours, view?.limits, !view]);

  // Camera: far and soft on the overview, up close on a trip
  const screen = view ? 'trip' : 'overview';
  const fitKey = view
    ? `${trip.id}|${view.anchor ? `${trip.stops[view.anchor.index].id}|${reach ? 'reach' : ''}` : trip.stops.map((s) => s.id).join() + (view.total ? '|routed' : '')}`
    : `overview|${trip.id}`;
  const lastScreen = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const entering = lastScreen.current !== screen;
    lastScreen.current = screen;
    const duration = calm() ? 0 : entering ? 2600 : 1300, pad = padding(screen);
    const stops = trip.stops.map(toLL);
    if (!view) {
      const b = bounds(stops);
      const center: LngLat = b ? [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2] : (map.getCenter().toArray() as LngLat);
      map.easeTo({ center, zoom: narrow() ? 1.3 : 2.3, padding: pad, duration });
      return;
    }
    const a = view.anchor;
    const pts = !a ? [...stops, ...view.legs.flatMap((l) => l?.coords ?? [])]
      : [stops[a.index], ...(a.day ? stops.slice(a.day.from, a.day.to + 1) : []), ...(reach?.rings[trip.style] ?? [])];
    const b = bounds(pts);
    if (!b) map.flyTo({ center: map.getCenter(), zoom: 3, padding: pad, duration });
    else if (b[0][0] === b[1][0] && b[0][1] === b[1][1]) map.flyTo({ center: b[0], zoom: 5, padding: pad, duration });
    else {
      const cam = map.cameraForBounds(b, { padding: pad, absolutePadding: true, maxZoom: 10 });
      if (cam) map.flyTo({ center: cam.center, zoom: cam.zoom, padding: pad, duration });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey]);

  // Tapped spot
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pin) return;
    const el = document.createElement('div');
    const popup = new Popup({ closeButton: false, closeOnClick: false, maxWidth: '300px', offset: 8 }).setLngLat(pin.at).setDOMContent(el).addTo(map);
    setSlot(el);
    // The card grows once the place name arrives: re-anchor it, then nudge the map so none of it is hidden.
    const watch = new ResizeObserver(() => {
      if (!el.offsetHeight) return;
      popup.setLngLat(pin.at);
      const r = popup.getElement().getBoundingClientRect(), left = narrow() ? 8 : 428;
      const floor = (document.querySelector<HTMLElement>('.reach')?.offsetTop ?? innerHeight) - 8;
      const dx = r.left < left ? r.left - left : Math.max(0, r.right - innerWidth + 8);
      const dy = r.top < 8 ? r.top - 8 : Math.max(0, r.bottom - floor);
      if (dx || dy) map.panBy([dx, dy], { duration: calm() ? 0 : 250 });
    });
    watch.observe(el);
    return () => { watch.disconnect(); popup.remove(); setSlot(null); };
  }, [pin]);

  return (
    <>
      <div className="globe" ref={box} />
      {failed && <p className="map-error">The map didn’t load. Check your connection and reload. Your trips are safe.</p>}
      {slot && pin && view && createPortal(<PinCard key={pin.at.join()} view={view} pin={pin} />, slot)}
    </>
  );
}
