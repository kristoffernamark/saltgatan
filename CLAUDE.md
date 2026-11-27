# Saltgatan: notes for Claude Code

A map-first web app showing Stockholm's sweep-salted walking and cycling paths. Swedish UI, Stockholm only. The competitor is the city's static PDF, so restraint wins: the map is the product.

## Commands

- `npm run dev`: local dev server
- `npm run build`: refresh salt data (if `STOCKHOLM_GEODATA_KEY` is set), type-check, build
- `npm run typecheck`
- `node scripts/fetch-salt.mjs --from <file> --date YYYY-MM-DD`: rebuild the data snapshot from a downloaded GeoJSON

## Structure

- `src/map/style.ts`: base map style (OpenFreeMap vector tiles, OpenMapTiles schema). Colours in `C`.
- `src/map/controller.ts`: everything MapLibre: salt layers, sweep-in, focus/cold opacity, tap picking, highlight pulse.
- `src/map/badges.ts`: walking/cycling badges as map images and inline SVG.
- `src/App.tsx`: UI: search bar with the sign and temperature chip, key, street card, About sheet, controls.
- `src/index.css`: design tokens and component styles (ported from the Skylt prototype).
- `scripts/fetch-salt.mjs`: data pipeline. `netlify/functions/`: `weather` (SMHI), `refresh-salt` (daily rebuild via build hook).

## Design rules

- Always dark. Yellow `#ffd23f` = walking, blue `#3db8ff` = cycling, shared paths = both colours side by side (two offset lanes). Colour means salt; nothing else on the map gets colour.
- The street card and the logo are Stockholm street signs: white enamel `#f3f3ef`, black Barlow Condensed 700, name right-aligned, a black rule, then "kv." text left and a number right.
- UI type: Barlow; signs and labels: Barlow Condensed. Sentence case, Swedish, short.
- Keep the screen quiet: one search bar on top, one key row at the bottom, a card only when something is tapped. New features need a strong reason.
- Never overpromise ice-free streets: keep the −8 °C caveat and the "not affiliated with Stockholms stad" line.

## Gotchas

- MapLibre zoom expressions must be the outermost expression (no `["+", interpolate, n]`); use the `w(k, add)` helpers.
- The salt source uses `lineMetrics: true` for the sweep-in gradient; keep it.
- `?temp=-10` fakes the temperature, `?debug` exposes `window.__map`.
