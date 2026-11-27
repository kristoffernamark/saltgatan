// Street and address search through Photon (komoot), limited to Stockholm.
// An address keeps its street and house number apart, so the card can show the number like a real sign.
export type Hit = { name: string; street: string; housenumber: string | null; area: string; lng: number; lat: number };

export async function searchStreets(q: string, signal: AbortSignal): Promise<Hit[]> {
  const p = new URLSearchParams({ q, limit: "8", lang: "default", bbox: "17.75,59.2,18.3,59.45" });
  p.append("layer", "street");
  p.append("layer", "house");
  const r = await fetch(`https://photon.komoot.io/api/?${p}`, { signal });
  if (!r.ok) throw new Error(String(r.status));
  const j = await r.json();
  const seen = new Set<string>();
  const out: Hit[] = [];
  for (const f of j.features || []) {
    const pr = f.properties || {};
    const housenumber: string | null = pr.housenumber || null;
    const street: string = housenumber ? pr.street : pr.name || pr.street;
    if (!street) continue;
    const name = housenumber ? `${street} ${housenumber}` : street;
    const area: string = pr.district || pr.locality || pr.city || "";
    const key = name + "|" + area;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, street, housenumber, area, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });
  }
  return out;
}
