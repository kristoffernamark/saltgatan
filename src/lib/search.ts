// Street search through Photon (komoot), limited to Stockholm.
export type Hit = { name: string; area: string; lng: number; lat: number };

export async function searchStreets(q: string, signal: AbortSignal): Promise<Hit[]> {
  const p = new URLSearchParams({ q, limit: "8", lang: "default", bbox: "17.75,59.2,18.3,59.45" });
  p.append("layer", "street");
  const r = await fetch(`https://photon.komoot.io/api/?${p}`, { signal });
  if (!r.ok) throw new Error(String(r.status));
  const j = await r.json();
  const seen = new Set<string>();
  const out: Hit[] = [];
  for (const f of j.features || []) {
    const pr = f.properties || {};
    const name: string = pr.name || pr.street;
    if (!name) continue;
    const area: string = pr.district || pr.locality || pr.city || "";
    const key = name + "|" + area;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, area, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });
  }
  return out;
}
