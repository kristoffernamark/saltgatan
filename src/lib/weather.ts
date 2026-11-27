export type Weather = { t: number; minNext6h: number; validTime: string };

// Temperature from SMHI through our own small server function.
// For testing, ?temp=-10 in the address overrides it.
export async function getWeather(): Promise<Weather | null> {
  const o = new URLSearchParams(location.search).get("temp");
  if (o !== null && o.trim() !== "" && Number.isFinite(+o)) return { t: +o, minNext6h: +o, validTime: new Date().toISOString() };
  try {
    const r = await fetch("/api/weather");
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.t === "number" ? j : null;
  } catch {
    return null;
  }
}

export function verdict(t: number) {
  if (t <= -8) return { cold: true, short: "För kallt för salt", long: "Under −8 °C plogar staden i stället för att salta. Räkna med is även på saltade stråk." };
  if (t >= 3) return { cold: false, short: "Ingen is väntas", long: "Plusgrader. Alla gator bör gå bra." };
  return { cold: false, short: "Saltet verkar", long: "Saltade stråk bör vara isfria. Räkna med is på övriga gator." };
}
