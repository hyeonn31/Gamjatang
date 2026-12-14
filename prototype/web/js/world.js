// 격자 세계: level_slice.json을 slice.py와 같은 규칙으로 판다 (방이 먼저, 복도는 빈 칸만)
export function segCells(pts) {
  const out = [];
  const seen = new Set();
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++)
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
        const k = x + ',' + y;
        if (!seen.has(k)) { seen.add(k); out.push([x, y]); }
      }
  }
  return out;
}

export class World {
  constructor(lvl) {
    this.lvl = lvl;
    this.W = lvl.width;
    this.H = lvl.height;
    this.variant = {};
    for (const [k, vs] of Object.entries(lvl.shift_zones)) this.variant[k] = vs[0];
    this.found = new Set();            // 발견한 숨은 길 (복도 ID)
    this.doors = {};
    for (const [id, o] of Object.entries(lvl.objects)) {
      if (o.kind === 'locked_door' || o.kind === 'exit_door')
        this.doors[id] = { id, x: o.pos[0], y: o.pos[1], kind: o.kind, open: false, requires: o.requires };
    }
    const hb = lvl.objects.HOME_BACK.pos;
    this.doors.HOME_BACK = { id: 'HOME_BACK', x: hb[0], y: hb[1], kind: 'home', open: false, requires: [] };
    for (const [id, p] of Object.entries(lvl.closable_doors))
      this.doors[id] = { id, x: p[0], y: p[1], kind: 'closable', open: true, requires: [] };
    this.build();
  }

  idx(x, y) { return y * this.W + x; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H; }

  corridorPts(cid) {
    const c = this.lvl.corridors[cid];
    return c.variants ? c.variants[this.variant[cid]] : c.pts;
  }
  corridorCells(cid) { return segCells(this.corridorPts(cid)); }

  build() {
    const { W, H, lvl } = this;
    this.floor = new Uint8Array(W * H);
    this.secret = new Array(W * H).fill(null);   // 숨은 길 칸 → 복도 ID
    this.owner = new Array(W * H).fill(null);    // 방 ID 또는 복도 ID
    this.zone = new Array(W * H).fill(null);     // Z0, Z1, ...
    for (const [rid, r] of Object.entries(lvl.rooms)) {
      const [x, y, w, h] = r.rect;
      for (let yy = y; yy < y + h; yy++)
        for (let xx = x; xx < x + w; xx++) {
          const k = this.idx(xx, yy);
          this.floor[k] = 1; this.owner[k] = rid; this.zone[k] = r.zone;
        }
    }
    for (const [cid, c] of Object.entries(lvl.corridors)) {
      const pts = this.corridorPts(cid);
      const first = pts[0], last = pts[pts.length - 1];
      for (const [x, y] of segCells(pts)) {
        const k = this.idx(x, y);
        if (this.floor[k]) continue;
        this.floor[k] = 1; this.owner[k] = cid; this.zone[k] = c.zone;
        const end = (x === first[0] && y === first[1]) || (x === last[0] && y === last[1]);
        if (c.hidden && !end) this.secret[k] = cid;
      }
    }
    this.doorAt = new Map();
    for (const d of Object.values(this.doors)) this.doorAt.set(this.idx(d.x, d.y), d);
  }

  isFloor(x, y) {
    if (!this.inside(x, y)) return false;
    const k = this.idx(x, y);
    if (!this.floor[k]) return false;
    const s = this.secret[k];
    return !(s && !this.found.has(s));
  }
  door(x, y) { return this.inside(x, y) ? this.doorAt.get(this.idx(x, y)) : undefined; }
  blocksView(x, y) {
    if (!this.isFloor(x, y)) return true;
    const d = this.door(x, y);
    return !!(d && !d.open);
  }
  blocksPlayer(x, y) { return this.blocksView(x, y); }
  // 몬스터: 집·숨은 길·잠긴 문은 못 지나감. 닫을 수 있는 문은 지나가되 여는 데 시간이 듦
  blocksMonster(x, y) {
    if (!this.isFloor(x, y)) return true;
    const k = this.idx(x, y);
    if (this.owner[k] === 'HOME' || this.secret[k]) return true;
    const d = this.door(x, y);
    return !!(d && !d.open && d.kind !== 'closable');
  }
  zoneAt(x, y) { return this.inside(x, y) ? this.zone[this.idx(x, y)] : null; }
  ownerAt(x, y) { return this.inside(x, y) ? this.owner[this.idx(x, y)] : null; }
  litAt(x, y) {
    const o = this.ownerAt(x, y);
    return o === 'PG' || o === 'HOME';
  }

  // 시선: 0.05칸 간격으로 샘플링. 양 끝 칸은 검사하지 않음
  los(ax, ay, bx, by, blocks = (x, y) => this.blocksView(x, y)) {
    const dx = bx - ax, dy = by - ay;
    const n = Math.ceil(Math.hypot(dx, dy) / 0.05);
    const sa = (ax | 0) + ',' + (ay | 0), sb = (bx | 0) + ',' + (by | 0);
    for (let i = 1; i < n; i++) {
      const x = ax + dx * i / n, y = ay + dy * i / n;
      const cx = Math.floor(x), cy = Math.floor(y);
      const key = cx + ',' + cy;
      if (key === sa || key === sb) continue;
      if (blocks(cx, cy)) return false;
    }
    return true;
  }

  // 너비 우선 탐색. 경로(칸 목록, 시작 칸 제외) 또는 null
  path(sx, sy, tx, ty, blocks = (x, y) => this.blocksMonster(x, y)) {
    if (sx === tx && sy === ty) return [];
    const prev = new Int32Array(this.W * this.H).fill(-1);
    const start = this.idx(sx, sy), goal = this.idx(tx, ty);
    prev[start] = start;
    const q = [start];
    for (let h = 0; h < q.length; h++) {
      const k = q[h];
      if (k === goal) break;
      const x = k % this.W, y = (k / this.W) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!this.inside(nx, ny)) continue;
        const nk = this.idx(nx, ny);
        if (prev[nk] !== -1) continue;
        if (nk !== goal && blocks(nx, ny)) continue;
        prev[nk] = k;
        q.push(nk);
      }
    }
    if (prev[goal] === -1) return null;
    const out = [];
    for (let k = goal; k !== start; k = prev[k]) out.push([k % this.W, (k / this.W) | 0]);
    return out.reverse();
  }

  // 플레이어가 지나갈 수 있는 거리 (칸)
  walkDist(sx, sy, tx, ty) {
    const p = this.path(sx, sy, tx, ty, (x, y) => this.blocksPlayer(x, y));
    return p ? p.length : Infinity;
  }
}
