// Builds public/data/salt.geojson from Stockholm's open data on sweep-salted paths.
//
//   node scripts/fetch-salt.mjs                 fetch from the city (needs STOCKHOLM_GEODATA_KEY), else keep the snapshot
//   node scripts/fetch-salt.mjs --from file.json [--date YYYY-MM-DD]  build from a GeoJSON file you downloaded yourself
//
// The city's layer od_gis:Sopsaltningsstrak_gang holds every salted stretch, tagged by
// "Transportsätt": Kombinerad (shared walking and cycling), Gång (walking) or Cykel (cycling).
// We join the short pieces into longer stretches, simplify them and keep only what the app uses.

import { readFile, writeFile, access } from "node:fs/promises";

const OUT = new URL("../public/data/salt.geojson", import.meta.url);
const LAYER = "od_gis:Sopsaltningsstrak_gang";
const CAT = { Kombinerad: "both", "Gång": "walk", Cykel: "bike" };
const AREAS = ["Innerstad", "Söderort", "Västerort"];

async function exists(u) { try { await access(u); return true; } catch { return false; } }

async function load() {
  const i = process.argv.indexOf("--from");
  if (i > 0) return { data: JSON.parse(await readFile(process.argv[i + 1], "utf8")), source: "file" };
  const key = process.env.STOCKHOLM_GEODATA_KEY;
  if (!key) return null;
  const url = `https://openstreetgs.stockholm.se/geoservice/api/${key}/wfs?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=${encodeURIComponent(LAYER)}&outputFormat=application/json&srsName=EPSG:4326`;
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`The city's server answered ${res.status}`);
  return { data: await res.json(), source: "city" };
}

// Local metres around Stockholm, good enough for joining and simplifying
const LAT0 = 59.33, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KY = 110540;
const toXY = ([lon, lat]) => [lon * KX, lat * KY];
const toLL = ([x, y]) => [+(x / KX).toFixed(6), +(y / KY).toFixed(6)];

function rdp(pts, tol) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
  let md = 0, idx = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L;
    if (d > md) { md = d; idx = i; }
  }
  if (md <= tol) return [pts[0], pts[pts.length - 1]];
  return rdp(pts.slice(0, idx + 1), tol).slice(0, -1).concat(rdp(pts.slice(idx), tol));
}
const length = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };

function process_(fc) {
  let lines = [];
  for (const f of fc.features || []) {
    const p = f.properties || {}, g = f.geometry;
    const cat = CAT[String(p["Transportsätt"] || "").trim()];
    if (!cat || !g) continue;
    const prio = String(p["Användningstyp"] || "").startsWith("Prior") ? 1 : 0;
    const area = Math.max(0, AREAS.indexOf(String(p["Område"] || "").trim()));
    const parts = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    for (const c of parts) {
      if (c.length < 2) continue;
      // Some servers answer lat,lon for EPSG:4326; Stockholm's longitude is ~18, latitude ~59
      const ll = c[0][0] > 50 ? c.map(([a, b]) => [b, a]) : c;
      lines.push({ pts: ll.map(toXY), key: `${cat}|${prio}|${area}` });
    }
  }
  // drop exact duplicates
  const seen = new Set();
  lines = lines.filter((l) => { const k = l.pts.map((p) => p.map(Math.round).join(",")).join(";"); if (seen.has(k)) return false; seen.add(k); return true; });

  // join pieces that meet end to end at a node shared by exactly two pieces with the same tags
  const nk = (p) => `${Math.round(p[0])},${Math.round(p[1])}`;
  const ends = new Map();
  lines.forEach((l, i) => { for (const [e, p] of [[0, l.pts[0]], [1, l.pts[l.pts.length - 1]]]) { const k = nk(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([i, e]); } });
  const used = new Array(lines.length).fill(false), out = [];
  const extend = (chain, node, key, from) => {
    for (;;) {
      const at = ends.get(node) || [];
      if (at.length !== 2) return chain;
      const nx = at.find(([j]) => j !== from); if (!nx) return chain;
      const [j, e] = nx;
      if (used[j] || lines[j].key !== key) return chain;
      used[j] = true;
      const pts = e === 0 ? lines[j].pts : [...lines[j].pts].reverse();
      chain.push(...pts.slice(1)); node = nk(pts[pts.length - 1]); from = j;
    }
  };
  lines.forEach((l, i) => {
    if (used[i]) return;
    used[i] = true;
    const fwd = extend([...l.pts], nk(l.pts[l.pts.length - 1]), l.key, i);
    const back = extend([...l.pts].reverse(), nk(l.pts[0]), l.key, i);
    const chain = back.length > l.pts.length ? [...back.reverse().slice(0, -l.pts.length), ...fwd] : fwd;
    out.push({ pts: rdp(chain, 1.2), key: l.key });
  });

  const features = out.map((l, i) => {
    const [cat, prio, area] = l.key.split("|");
    return {
      type: "Feature",
      id: i + 1,
      properties: { cat, prio: +prio, area: AREAS[+area], len: Math.round(length(l.pts)) },
      geometry: { type: "LineString", coordinates: l.pts.map(toLL) },
    };
  });
  const km = { both: 0, walk: 0, bike: 0 };
  for (const f of features) km[f.properties.cat] += f.properties.len / 1000;
  return { features, km };
}

const dateArg = process.argv.indexOf("--date");
const loaded = await load().catch((e) => { console.warn(`Couldn't fetch the salt data (${e.message}). Keeping the snapshot.`); return null; });
if (!loaded) {
  if (await exists(OUT)) { console.log("No new salt data. Using the committed snapshot."); process.exit(0); }
  console.error("No salt data and no snapshot. Set STOCKHOLM_GEODATA_KEY or run with --from <file>.");
  process.exit(1);
}
const { features, km } = process_(loaded.data);
if (features.length < 50) { console.warn(`Only ${features.length} stretches came back; keeping the snapshot.`); process.exit(0); }
const fc = {
  type: "FeatureCollection",
  metadata: {
    source: "Stockholms stad, Sopsaltningsstråk (openstreetgs.stockholm.se)",
    fetchedAt: dateArg > 0 ? process.argv[dateArg + 1] : new Date().toISOString().slice(0, 10),
    km: Object.fromEntries(Object.entries(km).map(([k, v]) => [k, Math.round(v)])),
  },
  features,
};
await writeFile(OUT, JSON.stringify(fc));
console.log(`Salt data: ${features.length} stretches, ${Math.round(km.both + km.walk + km.bike)} km (shared ${Math.round(km.both)}, walking ${Math.round(km.walk)}, cycling ${Math.round(km.bike)}).`);
