const nf1 = new Intl.NumberFormat("sv-SE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 });
export const fmtDist = (m: number) => (m >= 1000 ? nf1.format(m / 1000) + " km" : nf0.format(Math.round(m / 10) * 10) + " m");
export const fmtLenParts = (m: number): [string, string] => (m >= 1000 ? [nf1.format(m / 1000), "km"] : [nf0.format(Math.round(m / 10) * 10), "m"]);
export const fmtTemp = (t: number) => { const r = Math.round(t) || 0; return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r) + "°"; };
export const fmtDate = (iso?: string) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric" }) : "");
export const CAT_NAME = { both: "Gång- och cykelbana", walk: "Gångbana", bike: "Cykelbana" } as const;
