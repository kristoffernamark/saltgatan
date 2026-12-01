import type { StyleSpecification, ExpressionSpecification } from "maplibre-gl";

// Only streets and paths: ferry routes, rail and lifts also carry names but aren't places to run
const streetsOnly: ExpressionSpecification = ["!", ["in", ["get", "class"], ["literal", ["ferry", "rail", "transit", "aerialway"]]]];

// Base map: OpenFreeMap vector tiles (OpenMapTiles schema), restyled dark and quiet so
// only the salted paths carry colour.
export const C = {
  land: "#11161b",
  water: "#0a2131",
  waterInk: "#6a98b8",
  park: "#13201a",
  building: "#161c22",
  street: "#262e36",
  major: "#2f3841",
  casing: "#0b1015",
  path: "#4d5660",
  rail: "#2a3138",
  label: "#c8ced4",
  place: "#b9c0c7",
  walk: "#ffd23f",
  bike: "#3db8ff",
  ink: "#f1f3f5",
};

const name: ExpressionSpecification = ["coalesce", ["get", "name:sv"], ["get", "name"]];
const minor = ["minor", "service", "residential", "living_street", "unclassified"];
const major = ["motorway", "trunk", "primary", "secondary", "tertiary"];
const paths = ["path", "track", "pedestrian", "footway", "cycleway", "steps"];

// Zoom must be the outermost expression; the road class is decided per stop
const STOPS = [[11, 0.4], [13, 1], [15, 2.6], [17, 7], [19, 22]] as const;
const roadWidth = (majorBase: number, minorBase: number, add = 0): ExpressionSpecification => [
  "interpolate", ["exponential", 1.6], ["zoom"],
  ...STOPS.flatMap(([z, k]) => [z, ["match", ["get", "class"], [...major], majorBase * k + add, minorBase * k + add]]),
] as unknown as ExpressionSpecification;

export const style: StyleSpecification = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    omt: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
  },
  layers: [
    { id: "land", type: "background", paint: { "background-color": C.land } },
    { id: "landcover", type: "fill", source: "omt", "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["wood", "grass", "farmland"]]], paint: { "fill-color": C.park, "fill-opacity": 0.8 } },
    { id: "park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": C.park } },
    { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": C.water } },
    { id: "waterway", type: "line", source: "omt", "source-layer": "waterway", paint: { "line-color": C.water, "line-width": 1.5 } },
    { id: "building", type: "fill", source: "omt", "source-layer": "building", minzoom: 14, paint: { "fill-color": C.building } },
    {
      id: "rail", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12,
      filter: ["==", ["get", "class"], "rail"],
      paint: { "line-color": C.rail, "line-width": 1.2, "line-dasharray": [3, 3] },
    },
    {
      id: "path", type: "line", source: "omt", "source-layer": "transportation", minzoom: 14,
      filter: ["in", ["get", "class"], ["literal", paths]],
      paint: { "line-color": C.path, "line-width": ["interpolate", ["linear"], ["zoom"], 14, 0.8, 18, 2.4], "line-dasharray": [2, 2] },
    },
    {
      id: "road-casing", type: "line", source: "omt", "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", [...minor, ...major]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.casing, "line-width": roadWidth(2.2, 1.3, 1.5) },
    },
    {
      id: "road", type: "line", source: "omt", "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", [...minor, ...major]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["match", ["get", "class"], major, C.major, C.street], "line-width": roadWidth(2.2, 1.3) },
    },
    // Invisible, wide lines with street names, used only to find which street was tapped
    {
      id: "road-hit", type: "line", source: "omt", "source-layer": "transportation_name", minzoom: 12, filter: streetsOnly,
      paint: { "line-color": "#000", "line-opacity": 0, "line-width": 18 },
    },
  ],
};

// Labels go on top of the salt layers; added after them
export const labelLayers: StyleSpecification["layers"] = [
  {
    id: "water-name", type: "symbol", source: "omt", "source-layer": "water_name",
    layout: { "text-field": name, "text-font": ["Noto Sans Italic"], "text-size": 14, "text-letter-spacing": 0.08 },
    paint: { "text-color": C.waterInk, "text-halo-color": C.land, "text-halo-width": 1 },
  },
  {
    id: "road-label", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: 13.5, filter: streetsOnly,
    layout: {
      "symbol-placement": "line", "text-field": name, "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11, 18, 14], "symbol-spacing": 320, "text-padding": 4,
    },
    paint: { "text-color": C.label, "text-halo-color": C.land, "text-halo-width": 1.6 },
  },
  {
    id: "place-label", type: "symbol", source: "omt", "source-layer": "place", minzoom: 10,
    filter: ["in", ["get", "class"], ["literal", ["suburb", "quarter", "neighbourhood", "island"]]],
    layout: {
      "text-field": name, "text-font": ["Noto Sans Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 11, 12, 15, 16], "text-max-width": 8,
    },
    paint: { "text-color": C.place, "text-halo-color": C.land, "text-halo-width": 1.5 },
  },
];
