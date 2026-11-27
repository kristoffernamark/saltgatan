# Saltgatan

Karta över Stockholms sopsaltade gång- och cykelbanor, så att du hittar isfria stråk i vinter. Byggd på stadens öppna data.

A map of the walking and cycling paths Stockholm sweeps and salts in winter. Orange-yellow is walking, blue is cycling, and shared paths show both side by side. Tap a path or street to see a street-sign card; tap the Saltgatan sign for sources and caveats.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
```

Useful while testing:

- `?temp=-10` pretends it's −10 °C, to see the "too cold for salt" state.
- `?debug` exposes the MapLibre map as `window.__map` in the console.

The temperature comes from a Netlify function, so it only shows under `netlify dev` or on Netlify.

## Deploy on Netlify

1. In Netlify, choose **Add new site → Import an existing project** and pick this repo. The settings in `netlify.toml` are picked up automatically.
2. Under **Site configuration → Environment variables**, add:
   - `STOCKHOLM_GEODATA_KEY`: your key for Stockholm's open geodata service. Without it, the build uses the committed snapshot in `public/data/salt.geojson`.
   - `BUILD_HOOK_URL`: a build hook (Site configuration → Build & deploy → Build hooks). The scheduled function `refresh-salt` calls it every morning so the salt data stays current.
3. Point the domain (saltgatan.se) at the site under **Domain management**.

## Data

`scripts/fetch-salt.mjs` downloads the city's layer `od_gis:Sopsaltningsstrak_gang`, which tags every salted stretch as shared (Kombinerad), walking (Gång) or cycling (Cykel). It joins the pieces into longer stretches, simplifies them and writes `public/data/salt.geojson`. If the city can't be reached, the build keeps the last snapshot.

To rebuild the snapshot from a file you downloaded yourself:

```sh
node scripts/fetch-salt.mjs --from ~/Downloads/walking.geojson --date 2026-11-25
```

## Sources and credits

- Salted paths: Stockholms stad, open geodata (openstreetgs.stockholm.se). Check the terms under "Vidareutnyttjande" before wide release.
- Base map: [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org/), data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- Temperature: SMHI open data, CC BY 4.0.
- Street search: [Photon](https://photon.komoot.io) by komoot.
- Fonts: Barlow and Barlow Condensed (SIL Open Font License), self-hosted.

Saltgatan is an independent project and is not affiliated with Stockholms stad.

## Stack

React, Vite, TypeScript, Tailwind and MapLibre GL, hosted on Netlify with two functions: `weather` (SMHI proxy) and `refresh-salt` (daily rebuild).
