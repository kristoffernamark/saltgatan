import type { FeatureCollection, LineString, Position } from "geojson";

// Loop planner on the salted network.
// The graph is the city's salted stretches. Where a stretch ends close to another one without
// touching it, a straight "link" joins them; links are unsalted and cost more, so routes avoid them.
// (A prototype: with OpenStreetMap's full street network, links would follow real streets.)

type Cat = "both" | "walk" | "bike";
export type Kind = Cat | "link";
type Edge = { a: number; b: number; len: number; kind: Kind; coords: Position[]; fid: number };

const LAT0 = 59.33, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KY = 110540;
const toXY = (p: Position): [number, number] => [p[0] * KX, p[1] * KY];
const dist = (p: Position, q: Position) => Math.hypot((p[0] - q[0]) * KX, (p[1] - q[1]) * KY);

// How much each kind of path "costs" per metre when choosing a route
const COST: Record<Kind, number> = { both: 1, walk: 1, bike: 2, link: 4 };
const MERGE_M = 4;     // ends this close are treated as joined
const LINK_M = 90;     // ends this close to another stretch get a link
const CELL = 120;

export type Segment = { kind: Kind; coords: Position[] };
export type Loop = {
  segments: Segment[];
  coords: Position[];   // the whole loop, start to start
  len: number;          // metres
  salted: number;       // share of the length on salted paths, 0–1
  links: number;        // metres on unsalted links
  repeat: number;       // share of the length run twice
  bearing: number;
};

export class SaltGraph {
  nodes: Position[] = [];
  edges: Edge[] = [];
  adj: number[][] = [];
  comp: Int32Array = new Int32Array(0);   // which connected piece each node belongs to
  compLen: number[] = [];                 // metres of path in each piece
  private grid = new Map<string, number[]>();

  constructor(fc: FeatureCollection<LineString, { cat: Cat }>) {
    const feats = fc.features.filter((f) => f.geometry?.coordinates?.length > 1);

    // 1. Where does each stretch's end touch or nearly touch another stretch?
    const segGrid = new Map<string, [number, number][]>();
    feats.forEach((f, fi) => {
      const c = f.geometry.coordinates;
      for (let i = 1; i < c.length; i++) for (const k of cellsOf(c[i - 1], c[i])) push(segGrid, k, [fi, i]);
    });
    const splits = new Map<number, { i: number; t: number; p: Position }[]>(); // per feature
    const joins: { from: Position; to: Position; d: number }[] = [];
    feats.forEach((f, fi) => {
      const c = f.geometry.coordinates;
      for (const end of [c[0], c[c.length - 1]]) {
        let best: { fj: number; i: number; t: number; p: Position; d: number } | null = null;
        const [x, y] = toXY(end);
        for (let gx = Math.floor(x / CELL) - 1; gx <= Math.floor(x / CELL) + 1; gx++)
          for (let gy = Math.floor(y / CELL) - 1; gy <= Math.floor(y / CELL) + 1; gy++)
            for (const [fj, i] of segGrid.get(gx + "," + gy) || []) {
              if (fj === fi) continue;
              const cj = feats[fj].geometry.coordinates;
              const { t, p, d } = project(end, cj[i - 1], cj[i]);
              if (!best || d < best.d) best = { fj, i, t, p, d };
            }
        if (!best || best.d > LINK_M) continue;
        push(splits, best.fj, { i: best.i, t: best.t, p: best.p });
        joins.push({ from: end, to: best.p, d: best.d });
      }
    });

    // 2. Build edges along each stretch, split wherever something joins it
    for (const [fi, f] of feats.entries()) {
      const c = f.geometry.coordinates;
      const sp = (splits.get(fi) || []).sort((a, b) => a.i - b.i || a.t - b.t);
      const pts: Position[] = [];
      const breaks = new Set<number>([0]);
      let s = 0;
      for (let i = 0; i < c.length; i++) {
        if (i > 0) while (s < sp.length && sp[s].i === i) { if (sp[s].t > 0 && sp[s].t < 1) { breaks.add(pts.length); pts.push(sp[s].p); } else breaks.add(sp[s].t <= 0 ? pts.length - 1 : pts.length); s++; }
        pts.push(c[i]);
      }
      breaks.add(pts.length - 1);
      const idx = [...breaks].filter((k) => k >= 0 && k < pts.length).sort((a, b) => a - b);
      for (let k = 1; k < idx.length; k++) {
        const part = pts.slice(idx[k - 1], idx[k] + 1);
        if (part.length < 2) continue;
        this.addEdge(part, f.properties.cat, (f.id as number) ?? fi);
      }
    }

    // 3. Links between stretches that nearly meet
    for (const j of joins) {
      const a = this.node(j.from), b = this.node(j.to);
      if (a !== b && j.d > MERGE_M) this.edges.push({ a, b, len: j.d, kind: "link", coords: [j.from, j.to], fid: -1 });
    }
    this.nodes.forEach((n, i) => { const [x, y] = toXY(n); push(this.grid, key(x, y), i); });
    this.adj = this.nodes.map(() => []);
    this.edges.forEach((e, i) => { this.adj[e.a].push(i); this.adj[e.b].push(i); });

    // Connected pieces: loops have to stay within one
    this.comp = new Int32Array(this.nodes.length).fill(-1);
    for (let i = 0; i < this.nodes.length; i++) {
      if (this.comp[i] >= 0 || !this.adj[i].length) continue;
      const c = this.compLen.length; let len = 0; const stack = [i]; this.comp[i] = c;
      while (stack.length) {
        const u = stack.pop()!;
        for (const ei of this.adj[u]) { const e = this.edges[ei]; const v = e.a === u ? e.b : e.a; if (e.a === u) len += e.len; if (this.comp[v] < 0) { this.comp[v] = c; stack.push(v); } }
      }
      this.compLen.push(len);
    }
  }

  // Nodes within MERGE_M of each other become one
  private nodeIndex = new Map<string, number[]>();
  private node(p: Position): number {
    const [x, y] = toXY(p);
    const gx = Math.floor(x / MERGE_M), gy = Math.floor(y / MERGE_M);
    for (let i = gx - 1; i <= gx + 1; i++) for (let j = gy - 1; j <= gy + 1; j++)
      for (const n of this.nodeIndex.get(i + "," + j) || []) if (dist(this.nodes[n], p) <= MERGE_M) return n;
    this.nodes.push(p);
    push(this.nodeIndex, gx + "," + gy, this.nodes.length - 1);
    return this.nodes.length - 1;
  }

  private addEdge(coords: Position[], kind: Kind, fid: number) {
    let len = 0;
    for (let i = 1; i < coords.length; i++) len += dist(coords[i - 1], coords[i]);
    const a = this.node(coords[0]), b = this.node(coords[coords.length - 1]);
    if (a === b && len < 1) return;
    this.edges.push({ a, b, len, kind, coords, fid });
  }

  // Follow a salted path the way you'd run it: from the given stretch, carry on in both
  // directions, taking the straightest way on at each junction, across short gaps.
  // Returns the ids of the stretches passed.
  follow(fid: number, maxLen = 15000): Set<number> {
    const start = this.edges.map((e, i) => (e.fid === fid ? i : -1)).filter((i) => i >= 0);
    const used = new Set(start);
    const seen = new Set<number>([fid]);
    const count = new Map<number, number>();
    for (const ei of start) for (const n of [this.edges[ei].a, this.edges[ei].b]) count.set(n, (count.get(n) || 0) + 1);
    let total = start.reduce((s, ei) => s + this.edges[ei].len, 0);
    for (const ei0 of start) for (const n0 of [this.edges[ei0].a, this.edges[ei0].b]) {
      if (count.get(n0) !== 1) continue; // only the open ends of the tapped stretch
      let n = n0, inc = ei0;
      while (total < maxLen) {
        const dirIn = heading(this.edges[inc], n, true);
        let best = -1, bestAng = 40; // degrees: anything sharper is a turn onto another path
        for (const ei of this.adj[n]) {
          if (used.has(ei)) continue;
          const e = this.edges[ei];
          if (e.kind === "link" && e.len > 60) continue;
          const ang = turn(dirIn, heading(e, n, false));
          if (ang < bestAng) { bestAng = ang; best = ei; }
        }
        if (best < 0) break;
        used.add(best);
        const e = this.edges[best];
        total += e.len;
        if (e.fid >= 0) seen.add(e.fid);
        n = e.a === n ? e.b : e.a;
        inc = best;
      }
    }
    return seen;
  }

  nearestNode(p: Position, maxM = 2000, ok: (n: number) => boolean = () => true): { n: number; d: number } | null {
    const [x, y] = toXY(p);
    let best = null as { n: number; d: number } | null;
    for (let r = 0; r * CELL <= maxM; r++) {
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let gx = cx - r; gx <= cx + r; gx++) for (let gy = cy - r; gy <= cy + r; gy++) {
        if (Math.max(Math.abs(gx - cx), Math.abs(gy - cy)) !== r) continue;
        for (const n of this.grid.get(gx + "," + gy) || []) {
          if (!this.adj[n].length || !ok(n)) continue;
          const d = dist(this.nodes[n], p);
          if (!best || d < best.d) best = { n, d };
        }
      }
      if (best && best.d <= r * CELL) break;
    }
    return best && best.d <= maxM ? best : null;
  }

  // Cheapest path between two nodes; used edges cost extra so loops don't double back
  path(from: number, to: number, used: Map<number, number>): number[] | null {
    const N = this.nodes.length;
    const cost = new Float64Array(N).fill(Infinity), via = new Int32Array(N).fill(-1);
    cost[from] = 0;
    const heap = new Heap();
    heap.push(from, 0);
    while (heap.size) {
      const [u, cu] = heap.pop();
      if (cu > cost[u]) continue;
      if (u === to) break;
      for (const ei of this.adj[u]) {
        const e = this.edges[ei];
        const v = e.a === u ? e.b : e.a;
        const c = cu + e.len * COST[e.kind] * (used.has(ei) ? 3 : 1);
        if (c < cost[v]) { cost[v] = c; via[v] = ei; heap.push(v, c); }
      }
    }
    if (from !== to && via[to] < 0) return null;
    const out: number[] = [];
    for (let v = to; v !== from;) { const ei = via[v]; out.push(ei); const e = this.edges[ei]; v = e.a === v ? e.b : e.a; }
    return out.reverse();
  }

  // Loops of about `target` metres from `start`, best first
  loops(start: Position, target: number, count = 3): Loop[] {
    // Start on a piece of the network big enough to hold the loop, if one is reasonably close
    const s = this.nearestNode(start, 1500, (n) => this.compLen[this.comp[n]] >= Math.min(15000, target * 1.5)) ?? this.nearestNode(start);
    if (!s) return [];
    const lead = s.d; // straight line from the door to the nearest salted path, both ways
    const found: (Loop & { score: number; set: Set<number> })[] = [];
    for (let bearing = 0; bearing < 360; bearing += 24) {
      let side = Math.max(250, (target - 2 * lead) / 3.5);
      let best: ReturnType<typeof this.tryLoop> = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = this.tryLoop(s.n, side, bearing);
        if (!r) break;
        const total = r.len + 2 * lead;
        if (!best || Math.abs(total - target) < Math.abs(best.len + 2 * lead - target)) best = r;
        if (Math.abs(total - target) / target < 0.05) break;
        side *= Math.min(1.6, Math.max(0.6, (target - 2 * lead) / Math.max(1, r.len)));
      }
      if (!best) continue;
      const loop = this.assemble(best.edges, s.n, start, lead, bearing);
      const err = Math.abs(loop.len - target) / target;
      if (err > 0.2) continue;
      const score = 3 * err + 1.5 * (1 - loop.salted) + 2 * loop.repeat;
      found.push({ ...loop, score, set: new Set(best.edges) });
    }
    found.sort((a, b) => a.score - b.score);
    const out: typeof found = [];
    for (const f of found) {
      if (out.some((o) => overlap(o.set, f.set) > 0.5)) continue;
      out.push(f);
      if (out.length === count) break;
    }
    return out.map(({ score: _s, set: _t, ...l }) => l);
  }

  private tryLoop(s: number, side: number, bearing: number) {
    const at = (deg: number) => {
      const p = this.nodes[s], r = (deg * Math.PI) / 180;
      return this.nearestNode([p[0] + (Math.sin(r) * side) / KX, p[1] + (Math.cos(r) * side) / KY], side, (n) => this.comp[n] === this.comp[s] && this.adj[n].length >= 3);
    };
    const A = at(bearing), B = at(bearing + 60);
    if (!A || !B || A.n === B.n || A.n === s || B.n === s) return null;
    const used = new Map<number, number>();
    const edges: number[] = [];
    for (const [u, v] of [[s, A.n], [A.n, B.n], [B.n, s]]) {
      const p = this.path(u, v, used);
      if (!p) return null;
      for (const ei of p) { used.set(ei, (used.get(ei) || 0) + 1); edges.push(ei); }
    }
    let len = 0;
    for (const ei of edges) len += this.edges[ei].len;
    return { edges, len };
  }

  private assemble(edgeIds: number[], s: number, start: Position, lead: number, bearing: number): Loop {
    const segments: Segment[] = [];
    const add = (kind: Kind, coords: Position[]) => {
      const last = segments[segments.length - 1];
      if (last && last.kind === kind) last.coords.push(...coords.slice(1));
      else segments.push({ kind, coords: [...coords] });
    };
    if (lead > 1) add("link", [start, this.nodes[s]]);
    let at = s, len = 2 * lead, salted = 0, links = 2 * lead, twice = 0;
    const seen = new Set<number>();
    for (const ei of edgeIds) {
      const e = this.edges[ei];
      const forward = e.a === at;
      add(e.kind, forward ? e.coords : [...e.coords].reverse());
      at = forward ? e.b : e.a;
      len += e.len;
      if (e.kind === "link") links += e.len; else salted += e.len;
      if (seen.has(ei)) twice += e.len; else seen.add(ei);
    }
    if (lead > 1) add("link", [this.nodes[s], start]);
    const coords = segments.flatMap((g, i) => (i ? g.coords.slice(1) : g.coords));
    return { segments, coords, len, salted: salted / len, links, repeat: twice / len, bearing };
  }
}

// Direction of an edge at node n, in degrees: arriving at n (inbound) or leaving n, measured over ~20 m
function heading(e: Edge, n: number, inbound: boolean): number {
  const c = e.a === n ? e.coords : [...e.coords].reverse(); // c[0] is at n
  let k = 1;
  while (k < c.length - 1 && dist(c[0], c[k]) < 20) k++;
  const [from, to] = inbound ? [c[k], c[0]] : [c[0], c[k]];
  return (Math.atan2((to[0] - from[0]) * KX, (to[1] - from[1]) * KY) * 180) / Math.PI;
}
function turn(a: number, b: number) { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }

export function toGpx(loop: Loop, name: string): string {
  const pts = loop.coords.map((c) => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Saltgatan" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${esc(name)}</name></metadata><trk><name>${esc(name)}</name><type>running</type><trkseg>${pts}</trkseg></trk></gpx>\n`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const key = (x: number, y: number) => Math.floor(x / CELL) + "," + Math.floor(y / CELL);
function push<K, V>(m: Map<K, V[]>, k: K, v: V) { let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(v); }
function cellsOf(p: Position, q: Position) {
  const [ax, ay] = toXY(p), [bx, by] = toXY(q), out: string[] = [];
  for (let gx = Math.floor(Math.min(ax, bx) / CELL); gx <= Math.floor(Math.max(ax, bx) / CELL); gx++)
    for (let gy = Math.floor(Math.min(ay, by) / CELL); gy <= Math.floor(Math.max(ay, by) / CELL); gy++) out.push(gx + "," + gy);
  return out;
}
function project(p: Position, a: Position, b: Position) {
  const [px, py] = toXY(p), [ax, ay] = toXY(a), [bx, by] = toXY(b);
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  const qx = ax + t * dx, qy = ay + t * dy;
  return { t, p: [qx / KX, qy / KY] as Position, d: Math.hypot(px - qx, py - qy) };
}
function overlap(a: Set<number>, b: Set<number>) {
  let n = 0; for (const x of a) if (b.has(x)) n++;
  return n / Math.min(a.size, b.size);
}

class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (v[p] <= val) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): [number, number] {
    const k = this.k, v = this.v, top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && v[c + 1] < v[c]) c++; if (v[c] >= lv) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}
