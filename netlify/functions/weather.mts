// Current temperature for Stockholm from SMHI's open point forecast (CC BY 4.0).
// Returns { t, minNext6h, validTime, source } or 502 when SMHI can't be reached.
import type { Config } from "@netlify/functions";

const LON = 18.07, LAT = 59.33;
// SMHI is moving its point forecast to a new product; try it first, then the established one.
const URLS = [
  `https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${LON}/lat/${LAT}/data.json`,
  `https://opendata-download-metfcst.smhi.se/api/category/pmp3g/version/2/geotype/point/lon/${LON}/lat/${LAT}/data.json`,
];

type Entry = { validTime?: string; time?: string; parameters?: { name: string; values: number[] }[]; data?: Record<string, number> };

function tempOf(e: Entry): number | null {
  const p = e.parameters?.find((x) => x.name === "t");
  if (p && typeof p.values?.[0] === "number") return p.values[0];
  const d = e.data?.air_temperature;
  return typeof d === "number" ? d : null;
}

export default async () => {
  for (const url of URLS) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const json = (await res.json()) as { timeSeries?: Entry[] };
      const now = Date.now();
      const series = (json.timeSeries || [])
        .map((e) => ({ at: Date.parse(e.validTime || e.time || ""), t: tempOf(e) }))
        .filter((x): x is { at: number; t: number } => Number.isFinite(x.at) && x.t !== null)
        .sort((a, b) => a.at - b.at);
      if (!series.length) continue;
      const current = series.find((x) => x.at >= now - 30 * 60_000) || series[0];
      const next6 = series.filter((x) => x.at >= now && x.at <= now + 6 * 3600_000);
      const minNext6h = next6.length ? Math.min(...next6.map((x) => x.t)) : current.t;
      return Response.json(
        { t: current.t, minNext6h, validTime: new Date(current.at).toISOString(), source: "SMHI" },
        { headers: { "Cache-Control": "public, max-age=900" } },
      );
    } catch {
      // try the next product
    }
  }
  return Response.json({ error: "SMHI svarar inte just nu." }, { status: 502 });
};

export const config: Config = { path: "/api/weather" };
