import maplibregl, { type Map as MLMap, type MapGeoJSONFeature, type ExpressionSpecification } from "maplibre-gl";
import type { Feature, FeatureCollection, LineString, Position } from "geojson";
import { style, labelLayers, C } from "./style";
import { addBadgeImages } from "./badges";
import { SaltIndex } from "../lib/geo";

export type Cat = "both" | "walk" | "bike";
export type SaltProps = { cat: Cat; prio: number; area: string; len: number };
export type SaltData = FeatureCollection<LineString, SaltProps> & { metadata?: { fetchedAt?: string; km?: Record<Cat, number> } };

export type Picked =
  | { kind: "salt"; name: string | null; props: SaltProps; feature: Feature<LineString, SaltProps> }
  | { kind: "street"; name: string; no?: string; nearest: { d: number; at: Position; feature: Feature<LineString, SaltProps> } | null; geometry: Feature["geometry"] };

const CATS: Cat[] = ["both", "walk", "bike"];
const SALT_LAYERS = ["salt-casing", "salt-walk", "salt-bike", "salt-both-walk", "salt-both-bike"] as const;
const BADGES = ["badge-both", "badge-walk", "badge-bike"] as const;
const layerCat: Record<string, Cat | null> = { "salt-casing": null, "salt-walk": "walk", "salt-bike": "bike", "salt-both-walk": "both", "salt-both-bike": "both", "badge-both": "both", "badge-walk": "walk", "badge-bike": "bike" };

const w = (k: number, add = 0): ExpressionSpecification => ["interpolate", ["exponential", 1.5], ["zoom"], 10, 1.6 * k + add, 13, 3.4 * k + add, 15, 6.5 * k + add, 17, 12 * k + add, 19, 22 * k + add];
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class MapController {
  map: MLMap;
  index: SaltIndex<SaltProps> | null = null;
  data: SaltData | null = null;
  private focus: Cat | null = null;
  private cold = false;
  private sweep = reduceMotion() ? 1 : 0;
  private routeOn = false;
  private ready: Promise<void>;
  onPick: (p: Picked | null) => void = () => {};
  onZoom: (z: number) => void = () => {};

  constructor(container: HTMLElement, opts: { center: [number, number]; zoom: number }) {
    this.map = new maplibregl.Map({
      container,
      style,
      center: opts.center,
      zoom: opts.zoom,
      minZoom: 9,
      maxZoom: 19,
      maxBounds: [[17.55, 59.1], [18.55, 59.56]],
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: 150,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.ready = new Promise((resolve) => this.map.once("load", () => resolve()));
    this.map.on("zoom", () => this.onZoom(this.map.getZoom()));
    this.map.on("click", (e) => this.pickAt(e.point.x, e.point.y));
    this.map.on("mousemove", (e) => {
      const hit = this.map.queryRenderedFeatures(box(e.point.x, e.point.y, 8), { layers: this.hitLayers() });
      this.map.getCanvas().style.cursor = hit.length ? "pointer" : "";
    });
  }

  private hitLayers() { return ["salt-casing", "road-hit"].filter((l) => this.map.getLayer(l)); }

  async load(url: string) {
    const [data] = await Promise.all([fetch(url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<SaltData>; }), this.ready]);
    this.data = data;
    this.index = new SaltIndex<SaltProps>(data);
    const m = this.map;
    addBadgeImages(m);
    m.addSource("salt", { type: "geojson", data, lineMetrics: true });
    m.addSource("sel", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    m.addSource("me", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const line = { "line-cap": "round", "line-join": "round" } as const;
    m.addLayer({ id: "sel-glow", type: "line", source: "sel", layout: line, paint: { "line-color": C.ink, "line-opacity": 0.28, "line-width": w(1, 12) } });
    m.addLayer({ id: "salt-casing", type: "line", source: "salt", layout: line, paint: { "line-color": C.casing, "line-width": w(1, 3) } });
    m.addLayer({ id: "salt-walk", type: "line", source: "salt", filter: ["==", ["get", "cat"], "walk"], layout: line, paint: { "line-color": C.walk, "line-width": w(1) } });
    m.addLayer({ id: "salt-bike", type: "line", source: "salt", filter: ["==", ["get", "cat"], "bike"], layout: line, paint: { "line-color": C.bike, "line-width": w(1) } });
    // Shared paths: walking and cycling colours side by side
    m.addLayer({ id: "salt-both-walk", type: "line", source: "salt", filter: ["==", ["get", "cat"], "both"], layout: line, paint: { "line-color": C.walk, "line-width": w(0.5, 0.4), "line-offset": w(-0.25) } });
    m.addLayer({ id: "salt-both-bike", type: "line", source: "salt", filter: ["==", ["get", "cat"], "both"], layout: line, paint: { "line-color": C.bike, "line-width": w(0.5, 0.4), "line-offset": w(0.25) } });
    for (const l of labelLayers ?? []) m.addLayer(l);
    for (const [id, cat] of [["badge-both", "both"], ["badge-walk", "walk"], ["badge-bike", "bike"]] as const) {
      m.addLayer({
        id, type: "symbol", source: "salt", minzoom: 13.5, filter: ["==", ["get", "cat"], cat],
        layout: {
          "symbol-placement": "line", "symbol-spacing": 420, "icon-image": id, "icon-rotation-alignment": "viewport",
          "icon-padding": 24, "icon-allow-overlap": false,
        },
        paint: { "icon-opacity": 0 },
      });
    }
    // A planned loop: its own salted stretches drawn bright over a dimmed network, unsalted links dashed
    m.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const isK = (k: string) => ["==", ["get", "kind"], k] as ExpressionSpecification;
    m.addLayer({ id: "route-halo", type: "line", source: "route", layout: line, paint: { "line-color": C.ink, "line-opacity": 0.9, "line-width": w(1, 8) } });
    m.addLayer({ id: "route-casing", type: "line", source: "route", layout: line, paint: { "line-color": C.casing, "line-width": w(1, 3) } });
    m.addLayer({ id: "route-walk", type: "line", source: "route", filter: isK("walk"), layout: line, paint: { "line-color": C.walk, "line-width": w(1) } });
    m.addLayer({ id: "route-bike", type: "line", source: "route", filter: isK("bike"), layout: line, paint: { "line-color": C.bike, "line-width": w(1) } });
    m.addLayer({ id: "route-both-walk", type: "line", source: "route", filter: isK("both"), layout: line, paint: { "line-color": C.walk, "line-width": w(0.5, 0.4), "line-offset": w(-0.25) } });
    m.addLayer({ id: "route-both-bike", type: "line", source: "route", filter: isK("both"), layout: line, paint: { "line-color": C.bike, "line-width": w(0.5, 0.4), "line-offset": w(0.25) } });
    m.addLayer({ id: "route-link", type: "line", source: "route", filter: isK("link"), layout: { "line-cap": "butt", "line-join": "round" }, paint: { "line-color": C.ink, "line-width": w(0.6), "line-dasharray": [1.2, 1.2] } });
    // A marker for a searched address
    m.addSource("pin", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    m.addLayer({ id: "pin", type: "circle", source: "pin", paint: { "circle-radius": 7, "circle-color": "#f3f3ef", "circle-stroke-color": "#0b1015", "circle-stroke-width": 3 } });
    m.addLayer({ id: "me-halo", type: "circle", source: "me", paint: { "circle-radius": 14, "circle-color": C.bike, "circle-opacity": 0.2 } });
    m.addLayer({ id: "me", type: "circle", source: "me", paint: { "circle-radius": 6, "circle-color": C.bike, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });
    this.applyOpacity();
    this.runSweep();
    return data;
  }

  // The network draws itself out along the streets once, as if the sweepers just passed
  private runSweep() {
    const colors: Record<string, string> = { "salt-casing": C.casing, "salt-walk": C.walk, "salt-bike": C.bike, "salt-both-walk": C.walk, "salt-both-bike": C.bike };
    const setT = (t: number) => {
      for (const id of SALT_LAYERS) {
        this.map.setPaintProperty(id, "line-gradient", ["step", ["line-progress"], colors[id], Math.min(1.0001, t), "rgba(0,0,0,0)"]);
      }
    };
    if (this.sweep >= 1) { setT(1.0001); this.applyOpacity(); return; }
    setT(0);
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 1300);
      this.sweep = 1 - Math.pow(1 - k, 3);
      setT(this.sweep < 1 ? this.sweep : 1.0001);
      if (k < 1) requestAnimationFrame(tick); else this.applyOpacity();
    };
    requestAnimationFrame(tick);
  }

  private applyOpacity() {
    if (!this.map.getLayer("salt-casing")) return;
    const base = (this.cold ? 0.3 : 1) * (this.routeOn ? 0.28 : 1);
    for (const id of [...SALT_LAYERS, ...BADGES]) {
      const cat = layerCat[id];
      const dim = this.focus && cat && cat !== this.focus ? 0.12 : 1;
      const casingDim = id === "salt-casing" && this.focus ? 0.5 : 1;
      if (id.startsWith("badge")) this.map.setPaintProperty(id, "icon-opacity", this.sweep < 1 ? 0 : base * dim);
      else this.map.setPaintProperty(id, "line-opacity", base * dim * casingDim);
    }
  }

  // Show a planned loop (segments with a kind), or clear it
  setRoute(segments: { kind: string; coords: Position[] }[] | null, padding?: maplibregl.PaddingOptions) {
    const src = this.map.getSource("route") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    this.routeOn = !!segments;
    src.setData({ type: "FeatureCollection", features: (segments || []).map((g) => ({ type: "Feature", properties: { kind: g.kind }, geometry: { type: "LineString", coordinates: g.coords } })) });
    this.applyOpacity();
    if (!segments?.length) return;
    const b = new maplibregl.LngLatBounds();
    for (const g of segments) for (const c of g.coords) b.extend(c as [number, number]);
    this.map.fitBounds(b, { padding: padding ?? 60, maxZoom: 16, duration: reduceMotion() ? 0 : 700 });
  }

  setFocus(cat: Cat | null) { this.focus = cat; this.applyOpacity(); }
  setCold(cold: boolean) { this.cold = cold; this.applyOpacity(); }

  pickAt(x: number, y: number) {
    const m = this.map;
    const salt = m.queryRenderedFeatures(box(x, y, 10), { layers: m.getLayer("salt-casing") ? ["salt-casing"] : [] });
    const roads = m.queryRenderedFeatures(box(x, y, 14), { layers: m.getLayer("road-hit") ? ["road-hit"] : [] });
    const roadName = nameOf(roads[0]);
    if (salt.length && this.data) {
      const id = salt[0].id as number;
      const f = this.data.features.find((g) => g.id === id) || (salt[0] as unknown as Feature<LineString, SaltProps>);
      this.highlight(f.geometry);
      this.onPick({ kind: "salt", name: roadName, props: f.properties, feature: f });
      return;
    }
    if (roads.length && roadName) {
      const at = m.unproject([x, y]);
      const nearest = this.index?.nearest(at.lng, at.lat) ?? null;
      this.highlight(roads[0].geometry);
      this.onPick({ kind: "street", name: roadName, nearest, geometry: roads[0].geometry });
      return;
    }
    this.highlight(null);
    this.onPick(null);
  }

  // After flying to a search result, open whatever is under the centre of the map
  pickCenter(fallbackName: string) {
    const c = this.map.project(this.map.getCenter());
    const before = this.onPick;
    let picked = false;
    this.onPick = (p) => { picked = !!p; before(p); };
    this.pickAt(c.x, c.y);
    this.onPick = before;
    if (!picked) {
      const at = this.map.getCenter();
      const nearest = this.index?.nearest(at.lng, at.lat) ?? null;
      this.onPick({ kind: "street", name: fallbackName, nearest, geometry: { type: "Point", coordinates: [at.lng, at.lat] } });
    }
  }

  highlight(geom: Feature["geometry"] | null) {
    const src = this.map.getSource("sel") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({ type: "FeatureCollection", features: geom ? [{ type: "Feature", properties: {}, geometry: geom }] : [] });
    if (!geom || reduceMotion()) { this.map.setPaintProperty("sel-glow", "line-opacity", 0.28); return; }
    // a soft pulse along what you tapped
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 700);
      this.map.setPaintProperty("sel-glow", "line-opacity", 0.28 + (1 - k) * 0.4);
      this.map.setPaintProperty("sel-glow", "line-width", w(1, 12 + (1 - k) * 14));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  showFeature(f: Feature<LineString, SaltProps>, padding: maplibregl.PaddingOptions) {
    const b = new maplibregl.LngLatBounds();
    for (const c of f.geometry.coordinates) b.extend(c as [number, number]);
    this.map.fitBounds(b, { padding, maxZoom: 16.5, duration: reduceMotion() ? 0 : 700 });
    this.highlight(f.geometry);
  }

  flyTo(lng: number, lat: number, zoom = 16.5) {
    this.map.flyTo({ center: [lng, lat], zoom, duration: reduceMotion() ? 0 : 900 });
    return new Promise<void>((resolve) => this.map.once("moveend", () => resolve()));
  }

  setPin(at: [number, number] | null) {
    (this.map.getSource("pin") as maplibregl.GeoJSONSource | undefined)?.setData(
      at ? { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: at } } : { type: "FeatureCollection", features: [] },
    );
  }

  setMe(lng: number, lat: number) {
    (this.map.getSource("me") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lng, lat] } });
  }

  zoomBy(d: number) { this.map.easeTo({ zoom: this.map.getZoom() + d, duration: reduceMotion() ? 0 : 250 }); }
  destroy() { this.map.remove(); }
}

function box(x: number, y: number, r: number): [[number, number], [number, number]] { return [[x - r, y - r], [x + r, y + r]]; }
function nameOf(f?: MapGeoJSONFeature) { const p = f?.properties; return (p?.["name:sv"] || p?.name || null) as string | null; }
export { CATS };
