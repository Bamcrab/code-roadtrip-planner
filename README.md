# Daymark

A road trip planner built around one question: how far does a day really take you? Made with motorcycles in mind, works for any vehicle.

**Live:** https://bamcrab.github.io/code-roadtrip-planner/

```
npm install
npm run dev      # http://localhost:5188
npm test         # planning engine
npm run build    # static site in dist/
```

No accounts, keys or server. Trips are saved in the browser (localStorage), per address, so keep using the same URL. Routes are cached in IndexedDB.

## How it works

- **Overview**: a blurred globe, sharp only around the highlighted trip. Opening a trip flies the globe in behind the itinerary.
- **Route styles**, set per leg:

  | Style | Meaning | Valhalla options |
  |---|---|---|
  | Efficient | most miles per hour | `use_highways: 1` |
  | Pleasant | trades pace for better roads | `use_highways: 0.3` |
  | Slow | no freeways | `exclude_highways`, `use_highways: 0.2` |

  Some places can't be left without a freeway (San Francisco). Slow then falls back to `use_highways: 0` and the leg says how much freeway is left.
- **Reach**: pick a day and the map shows how far each style gets in your daily hours, plus one tank. Tap inside it to end the day there.
- **Smart stops**: a new stop goes where it adds the least distance, removing one shows the time saved, and long days can be split at real towns.
- **GPX export**: one track per day, a waypoint per stop.

## Reach accuracy

Free isochrone services stop at 60 minutes. Instead, one OSRM table call gives fastest-road times to 96 points around the start, then 12 real Valhalla routes measure how much slower Pleasant and Slow are in each direction. Checked on 15 routes from 5 towns in the US and Germany, average error was about 10% for Efficient, 8% for Pleasant and 25-30% for Slow, whose figure used fewer probes than the app does. Treat the edges as a guide. A leg's own time comes from its actual route.

Times don't include breaks, traffic or closures. Refuel marks show where the tank would be low, not where stations are.

## Services

All free, volunteer-run, no key: OpenFreeMap (map), FOSSGIS Valhalla (routes), OSRM demo server (reach), Photon (search). They suit personal use, not heavy traffic. `src/lib/net.ts` limits each host to about one request a second (three for Photon) and caches results. Self-host or use a paid provider before sharing this widely.
