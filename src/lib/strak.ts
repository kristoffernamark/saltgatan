import type { Feature, LineString, Position } from "geojson";

// A "stråk": a salted path followed the way you'd run it. From one stretch, carry on from each
// end to whichever stretch continues in roughly the same direction (across small gaps and through
// the tiny pieces the city's data has at junctions), then add stretches running right alongside.

type F = Feature<LineString, { cat: string; len: number }>;
type End = { f: number; at: Position; out: number }; // out: heading leaving the stretch at this end, degrees

const KX = 111320 * Math.cos((59.33 * Math.PI) / 180), KY = 110540;
const dist = (p: Position, q: Position) => Math.hypot((p[0] - q[0]) * KX, (p[1] - q[1]) * KY);
const bearing = (p: Position, q: Position) => (Math.atan2((q[0] - p[0]) * KX, (q[1] - p[1]) * KY) * 180) / Math.PI;
const turn = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

const GAP = 40;     // metres between one stretch's end and the next one's start
const TINY = 30;    // stretches shorter than this are junction scraps: pass through them more leniently
const CELL = 50;

export class StrakIndex {
  private feats: F[];
  private ends: End[] = [];
  private grid = new Map<string, number[]>(); // end indices by cell
  private byId = new Map<number, number>();

  constructor(features: F[]) {
    this.feats = features;
    features.forEach((f, i) => {
      this.byId.set(f.id as number, i);
      const c = f.geometry.coordinates;
      if (c.length < 2) return;
      // heading measured ~30 m in from each end; out = pointing away from the stretch
      for (const [at, inner] of [[c[0], walk(c, 30)], [c[c.length - 1], walk([...c].reverse(), 30)]] as const) {
        const e: End = { f: i, at, out: bearing(inner, at) };
        const k = this.ends.push(e) - 1;
        push(this.grid, key(at), k);
      }
    });
  }

  // Ids of the stretches making up the stråk through stretch `id`
  follow(id: number, maxLen = 15000): number[] {
    const i0 = this.byId.get(id);
    if (i0 === undefined) return [id];
    const seen = new Set<number>([i0]);
    let total = this.feats[i0].properties.len;
    for (const e0 of this.ends.filter((e) => e.f === i0)) {
      let end = e0;
      while (total < maxLen) {
        const next = this.next(end, seen);
        if (next === null) break;
        seen.add(next.f);
        total += this.feats[next.f].properties.len;
        // leave the new stretch by its other end
        end = this.ends.find((e) => e.f === next.f && e !== next)!;
        if (!end) break;
      }
    }
    return [...seen].map((i) => this.feats[i].id as number);
  }

  // The end of another stretch that best continues from `end`
  private next(end: End, seen: Set<number>): End | null {
    const tiny = this.feats[end.f].properties.len < TINY;
    let best: End | null = null, bestScore = Infinity;
    const [cx, cy] = cell(end.at);
    for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++)
      for (const k of this.grid.get(gx + "," + gy) || []) {
        const e = this.ends[k];
        if (seen.has(e.f)) continue;
        const gap = dist(end.at, e.at);
        if (gap > GAP) continue;
        const into = (e.out + 180) % 360; // heading entering the candidate from this end
        const small = tiny || this.feats[e.f].properties.len < TINY;
        const ang = turn(end.out, into);
        if (ang > (small ? 65 : 40)) continue;
        // a real gap should also point onward, not sideways
        if (gap > 8 && turn(end.out, bearing(end.at, e.at)) > 60) continue;
        const score = ang + gap * 0.8;
        if (score < bestScore) { bestScore = score; best = e; }
      }
    return best;
  }
}

// The point about `m` metres along a line from its start (or its far end, if shorter)
function walk(c: Position[], m: number): Position {
  let d = 0;
  for (let i = 1; i < c.length; i++) { d += dist(c[i - 1], c[i]); if (d >= m) return c[i]; }
  return c[c.length - 1];
}
const cell = (p: Position) => [Math.floor((p[0] * KX) / CELL), Math.floor((p[1] * KY) / CELL)];
const key = (p: Position) => cell(p).join(",");
function push<K, V>(m: Map<K, V[]>, k: K, v: V) { let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(v); }
