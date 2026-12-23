# Daymark (code-roadtrip-planner)

Vite + React + TypeScript + zustand + MapLibre 6. Static, no backend. See README.md for behaviour.

**`main` is production:** every push deploys to https://bamcrab.github.io/code-roadtrip-planner/ (public repo). Test before pushing, and commit only with the repo's noreply email.

- `src/lib/` is the pure engine (tested in `engine.test.ts`). `src/view.ts` derives everything shown for the open trip. `src/store.ts` holds all edits; stop edits go through `edit()` so they get undo.
- Miles and seconds internally; convert only in `format.ts`.
- `limitPoint`, over-budget flags and `planSplits` must share `SLACK`.

## Service gotchas (checked Dec 2026)
- FOSSGIS Valhalla: isochrones max 60 min, routes max 1500 km. `sources_to_targets` returns null times even for short trips: don't use it. `exclude_highways` works even though the response warns it is ignored; error 442 means no freeway-free route, so relax.
- OSRM demo table: max 100 coordinates.
- Keep the per-host spacing in `net.ts`.

## MapLibre gotchas
- v6 is ESM only: the worker URL must be set via `?worker&url` (see `Globe.tsx`).
- Map padding persists. Use real `padding` with `absolutePadding: true` in `cameraForBounds`; `offset` misbehaves on the globe.
- Marker classes are prefixed `m-` so they don't collide with itinerary classes.
- Hot-reloading `view.ts` after changing its hooks logs a hook-order error; reload the page.
