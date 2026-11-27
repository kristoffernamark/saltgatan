import type { Feature, FeatureCollection, LineString, Position } from "geojson";

// Finds the nearest salted stretch to a point, in metres, using a coarse grid.
const LAT0 = 59.33, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KY = 110540, CELL = 300;
const xy = (p: Position) => [p[0] * KX, p[1] * KY];

export class SaltIndex<P = unknown> {
  private grid = new Map<string, [number, number][]>();
  constructor(private fc: FeatureCollection<LineString, P>) {
    fc.features.forEach((f, fi) => {
      const c = f.geometry.coordinates;
      for (let i = 1; i < c.length; i++) {
        const [ax, ay] = xy(c[i - 1]), [bx, by] = xy(c[i]);
        for (let gx = Math.floor(Math.min(ax, bx) / CELL); gx <= Math.floor(Math.max(ax, bx) / CELL); gx++)
          for (let gy = Math.floor(Math.min(ay, by) / CELL); gy <= Math.floor(Math.max(ay, by) / CELL); gy++) {
            const k = gx + "," + gy;
            let a = this.grid.get(k); if (!a) this.grid.set(k, (a = []));
            a.push([fi, i]);
          }
      }
    });
  }
  nearest(lng: number, lat: number, maxM = 3000): { d: number; at: Position; feature: Feature<LineString, P> } | null {
    const [px, py] = xy([lng, lat]);
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
    type Hit = { d: number; at: Position; feature: Feature<LineString, P> };
    let best = null as Hit | null;
    for (let r = 0; r * CELL <= maxM; r++) {
      for (let gx = cx - r; gx <= cx + r; gx++) for (let gy = cy - r; gy <= cy + r; gy++) {
        if (Math.max(Math.abs(gx - cx), Math.abs(gy - cy)) !== r) continue;
        for (const [fi, i] of this.grid.get(gx + "," + gy) || []) {
          const c = this.fc.features[fi].geometry.coordinates;
          const [ax, ay] = xy(c[i - 1]), [bx, by] = xy(c[i]);
          const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
          const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
          const qx = ax + t * dx, qy = ay + t * dy, d = Math.hypot(px - qx, py - qy);
          if (!best || d < best.d) best = { d, at: [qx / KX, qy / KY], feature: this.fc.features[fi] };
        }
      }
      // anything in a later ring is at least r*CELL away
      if (best && best.d <= r * CELL) break;
    }
    return best && best.d <= maxM ? best : null;
  }
}
