// 1인칭 레이캐스팅. 320×180 버퍼에 그린 뒤 화면 크기로 확대하고 VHS·자각도 효과를 얹는다
export const RW = 320, RH = 180;
const PAL = {
  Z0: { w: [176, 150, 110], f: [92, 66, 46], c: [58, 50, 42] },
  Z1: { w: [196, 178, 92], f: [118, 104, 58], c: [88, 82, 54] },
  Z2: { w: [118, 148, 176], f: [64, 76, 92], c: [46, 54, 64] },
  Z3: { w: [178, 124, 128], f: [112, 98, 82], c: [34, 28, 40] },
  ZF: { w: [146, 124, 176], f: [66, 58, 82], c: [36, 32, 46] },
};
const DOORC = { locked_door: [112, 52, 40], exit_door: [96, 44, 128], home: [150, 112, 72], closable: [124, 84, 52] };
const GLOW = { Monster: [255, 40, 40], Note: [255, 190, 110], Key: [255, 210, 90], HiddenPath: [110, 170, 255], HideSpot: [120, 200, 255], NextObjective: [255, 255, 255] };

const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.buf = document.createElement('canvas');
    this.buf.width = RW; this.buf.height = RH;
    this.bctx = this.buf.getContext('2d');
    this.img = this.bctx.createImageData(RW, RH);
    this.px = new Uint32Array(this.img.data.buffer);
    this.zb = new Float32Array(RW);
    this.pl = Math.tan(33 * Math.PI / 180);
    this.camX = new Float32Array(RW); this.colAng = new Float32Array(RW); this.cone = new Float32Array(RW); this.rlen = new Float32Array(RW);
    for (let x = 0; x < RW; x++) {
      const c = 2 * (x + 0.5) / RW - 1;
      this.camX[x] = c; this.colAng[x] = Math.atan(c * this.pl);
      this.cone[x] = smooth(0.38, 0.14, Math.abs(this.colAng[x]));
      this.rlen[x] = Math.hypot(1, c * this.pl);
    }
    this.noiseCv = document.createElement('canvas');
    this.noiseCv.width = 160; this.noiseCv.height = 90;
    this.nctx = this.noiseCv.getContext('2d');
    this.nimg = this.nctx.createImageData(160, 90);
    this.npx = new Uint32Array(this.nimg.data.buffer);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const s = Math.min(w / 16, h / 9);
    this.cv.width = Math.floor(16 * s); this.cv.height = Math.floor(9 * s);
  }

  light(lit, dist, cone, flash) {
    const amb = lit ? 0.62 * Math.max(0, 1 - dist / 22) : 0.16 * Math.max(0, 1 - dist / 4.5);
    const fl = flash > 0 ? flash * (cone * 1.25 + 0.1) * Math.pow(Math.max(0, 1 - dist / 9), 1.25) : 0;
    return Math.min(1.25, amb + fl);
  }

  // ── 세계 ───────────────────────────────────────────
  drawWorld(g, view) {
    const { px, zb } = this;
    const w = g.world;
    const ox = view.x, oy = view.y;
    const dirX = Math.cos(view.dir), dirY = Math.sin(view.dir);
    const plX = -dirY * this.pl, plY = dirX * this.pl;
    const flash = g.flashIntensity();
    const half = RH / 2;
    const hz = half + (view.pitch || 0);           // 수평선: 위를 보면 내려가고 아래를 보면 올라감
    // 바닥·천장
    for (let y = 0; y < RH; y++) {
      const off = y + 0.5 - hz;
      if (Math.abs(off) < 0.5) { for (let x = 0; x < RW; x++) px[y * RW + x] = 0xff000000; continue; }
      const floor = off > 0;
      const rowDist = half / Math.abs(off);
      for (let x = 0; x < RW; x++) {
        const rdx = dirX + plX * this.camX[x], rdy = dirY + plY * this.camX[x];
        const fx = ox + rowDist * rdx, fy = oy + rowDist * rdy;
        const cx = Math.floor(fx), cyy = Math.floor(fy);
        const zone = w.zoneAt(cx, cyy) || 'Z1';
        const pal = PAL[zone];
        const dist = rowDist * this.rlen[x];
        const L = this.light(w.litAt(cx, cyy), dist, this.cone[x], flash);
        const chk = ((Math.floor(fx * 2) + Math.floor(fy * 2)) & 1) ? 0.9 : 1;
        if (floor) { const f = pal.f; px[y * RW + x] = rgb(f[0] * L * chk, f[1] * L * chk, f[2] * L * chk); }
        else { const c = pal.c, Lc = L * 0.75; px[y * RW + x] = rgb(c[0] * Lc, c[1] * Lc, c[2] * Lc); }
      }
    }
    // 벽 (DDA)
    for (let x = 0; x < RW; x++) {
      const rdx = dirX + plX * this.camX[x], rdy = dirY + plY * this.camX[x];
      let mx = Math.floor(ox), my = Math.floor(oy);
      const ddx = Math.abs(1 / rdx), ddy = Math.abs(1 / rdy);
      let sx, sy, sdx, sdy;
      if (rdx < 0) { sx = -1; sdx = (ox - mx) * ddx; } else { sx = 1; sdx = (mx + 1 - ox) * ddx; }
      if (rdy < 0) { sy = -1; sdy = (oy - my) * ddy; } else { sy = 1; sdy = (my + 1 - oy) * ddy; }
      let side = 0, hit = false, pmx = mx, pmy = my;
      for (let i = 0; i < 64; i++) {
        pmx = mx; pmy = my;
        if (sdx < sdy) { sdx += ddx; mx += sx; side = 0; } else { sdy += ddy; my += sy; side = 1; }
        if (w.blocksView(mx, my)) { hit = true; break; }
      }
      if (!hit) { zb[x] = 1e9; continue; }
      const perp = side === 0 ? sdx - ddx : sdy - ddy;
      zb[x] = perp;
      const lineH = RH / perp;
      const y0 = Math.max(0, Math.floor(hz - lineH / 2)), y1 = Math.min(RH - 1, Math.floor(hz + lineH / 2));
      let wx = side === 0 ? oy + perp * rdy : ox + perp * rdx;
      wx -= Math.floor(wx);
      const door = w.door(mx, my);
      const zone = w.zoneAt(pmx, pmy) || 'Z1';
      const base = door ? DOORC[door.kind] : PAL[zone].w;
      const dist = perp * this.rlen[x];
      let L = this.light(w.litAt(pmx, pmy), dist, this.cone[x], flash) * (side ? 0.82 : 1);
      if (!door && zone === 'Z1' && (Math.floor(wx * 10) & 1)) L *= 0.93;      // 노란 벽지 줄무늬
      for (let y = y0; y <= y1; y++) {
        let k = L;
        if (door) {
          const v = (y - (hz - lineH / 2)) / lineH;
          if (wx < 0.08 || wx > 0.92 || v < 0.06) k *= 0.6;                     // 문틀
          else if (wx > 0.75 && wx < 0.82 && v > 0.48 && v < 0.54) k *= 1.6;   // 손잡이
        }
        px[y * RW + x] = rgb(base[0] * k, base[1] * k, base[2] * k);
      }
    }
    // 스프라이트
    const inv = 1 / (plX * dirY - dirX * plY);
    const list = g.sprites().map((s) => {
      const sx = s.x - ox, sy = s.y - oy;
      return { s, tx: inv * (dirY * sx - dirX * sy), ty: inv * (-plY * sx + plX * sy), d: sx * sx + sy * sy };
    }).filter((o) => o.ty > 0.08).sort((a, b) => b.d - a.d);
    for (const { s, tx, ty } of list) {
      const scrX = (RW / 2) * (1 + tx / ty);
      const scale = RH / ty;
      const hp = s.h * scale, wp = s.w * scale;
      const floorY = hz + scale / 2 - (s.lift || 0) * scale;
      const top = floorY - hp, left = scrX - wp / 2;
      const ang = Math.atan2(s.y - oy, s.x - ox) - view.dir;
      const coneS = smooth(0.38, 0.14, Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))));
      const L = this.light(w.litAt(Math.floor(s.x), Math.floor(s.y)), Math.sqrt((s.x - ox) ** 2 + (s.y - oy) ** 2), coneS, flash);
      const xa = Math.max(0, Math.floor(left)), xb = Math.min(RW - 1, Math.floor(left + wp));
      const ya = Math.max(0, Math.floor(top)), yb = Math.min(RH - 1, Math.floor(floorY));
      for (let x = xa; x <= xb; x++) {
        if (ty >= zb[x]) continue;
        const u = (x - left) / wp;
        for (let y = ya; y <= yb; y++) {
          const c = shape(s.kind, u, (y - top) / hp, g.time);
          if (!c) continue;
          const k = c[3] ? Math.max(L, c[3]) : L;
          px[y * RW + x] = rgb(c[0] * k, c[1] * k, c[2] * k);
        }
      }
    }
  }

  project(view, x, y) {
    const dirX = Math.cos(view.dir), dirY = Math.sin(view.dir);
    const plX = -dirY * this.pl, plY = dirX * this.pl;
    const inv = 1 / (plX * dirY - dirX * plY);
    const sx = x - view.x, sy = y - view.y;
    const tx = inv * (dirY * sx - dirX * sy), ty = inv * (-plY * sx + plX * sy);
    if (ty <= 0.1) return null;
    return { x: (RW / 2) * (1 + tx / ty), y: RH / 2 + (view.pitch || 0) + (RH / ty) * 0.15, s: RH / ty, ty };
  }

  // 이면의 빛 (눈 감기, 잔상): 벽을 무시하고 그림
  drawGlows(view, items, alpha) {
    const b = this.bctx;
    b.save();
    b.globalCompositeOperation = 'lighter';
    for (const it of items) {
      const pr = this.project(view, it.x, it.y);
      if (!pr) continue;
      const r = Math.max(3, Math.min(60, pr.s * (it.type === 'Monster' ? 0.45 : 0.22)));
      const c = GLOW[it.type] || [255, 255, 255];
      const a = alpha * (it.a ?? 1) * (0.75 + 0.25 * Math.sin(performance.now() / 180 + it.x));
      const grd = b.createRadialGradient(pr.x, pr.y, 0, pr.x, pr.y, r);
      grd.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${a})`);
      grd.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
      b.fillStyle = grd;
      if (it.type === 'Monster') b.fillRect(pr.x - r, pr.y - r * 2.2, r * 2, r * 3.2);
      else b.fillRect(pr.x - r, pr.y - r, r * 2, r * 2);
    }
    b.restore();
  }

  // ── 한 프레임 ──────────────────────────────────────
  render(g) {
    const v = g.view();
    const eyes = g.p.eyes;
    let dark = 0;                                  // 눈 감는 정도 0~1
    if (eyes === 'closing') dark = Math.min(1, g.p.eyesT / 0.5);
    else if (eyes === 'closed') dark = 1;
    else if (eyes === 'opening') dark = 1 - Math.min(1, g.p.eyesT / 0.3);

    if (dark < 1) this.drawWorld(g, v);
    else this.px.fill(0xff000000);
    this.bctx.putImageData(this.img, 0, 0);
    const b = this.bctx;
    if (dark > 0 && dark < 1) { b.fillStyle = `rgba(0,0,0,${dark})`; b.fillRect(0, 0, RW, RH); }
    if (eyes === 'closed') this.drawGlows(v, g.reveals, 1);
    if (dark < 1 && g.afterimages.length) this.drawGlows(v, g.afterimages, 0.55 * (1 - dark));
    if (dark < 0.6 && !g.p.hide && !(g.fail && g.fail.phase !== 'wake')) this.drawHands(g, 1 - dark / 0.6);
    if (g.p.hide && g.p.hide.phase !== 'enter') {        // 캐비닛 문틈
      const sw = RW * 0.46, sx0 = (RW - sw) / 2;
      b.fillStyle = '#000';
      b.fillRect(0, 0, sx0, RH); b.fillRect(sx0 + sw, 0, RW - sx0 - sw, RH);
      b.fillStyle = 'rgba(0,0,0,0.8)';
      for (let y = 0; y < RH; y += 12) b.fillRect(sx0, y, sw, 3);
    }
    this.post(g);
  }

  // 1인칭 팔 (원작처럼 화면 아래에 보임). 걷기·달리기에 맞춰 흔들리고, 손전등을 들면 오른손에 쥠
  drawHands(g, alpha) {
    const b = this.bctx, p = g.p;
    const run = p.mode === 'MOVE_RUN' && p.moving;
    const amp = !p.moving ? 0 : run ? 1 : p.mode === 'MOVE_CROUCH' ? 0.35 : 0.5;
    const ph = p.bob;
    const sway = g.sway;
    const reach = g.reachT > 0 ? Math.sin((1 - g.reachT / 0.35) * Math.PI) : 0;
    const lit = g.world.litAt(Math.floor(p.x), Math.floor(p.y));
    const L = Math.max(0.22, this.light(lit, 0.4, 1, g.flashIntensity()) * 0.85);
    const col = (c, k = 1) => `rgb(${(c[0] * L * k) | 0},${(c[1] * L * k) | 0},${(c[2] * L * k) | 0})`;
    const SLEEVE = [64, 72, 88], SKIN = [196, 150, 120], TORCH = [70, 70, 76];
    b.save();
    b.globalAlpha = alpha;
    const arm = (side, wx, wy, holding) => {
      // side: 1 오른쪽, -1 왼쪽. (wx, wy) = 손목 위치
      const bx = side > 0 ? RW + 10 : -10, by = RH + 12;
      const nx = -(wy - by), ny = wx - bx, nl = Math.hypot(nx, ny) || 1;
      const t0 = 17, t1 = 9;
      b.fillStyle = col(SLEEVE);
      b.beginPath();
      b.moveTo(bx + nx / nl * t0, by + ny / nl * t0);
      b.lineTo(wx + nx / nl * t1, wy + ny / nl * t1);
      b.lineTo(wx - nx / nl * t1, wy - ny / nl * t1);
      b.lineTo(bx - nx / nl * t0, by - ny / nl * t0);
      b.closePath(); b.fill();
      b.fillStyle = col(SLEEVE, 0.7);                   // 소매 끝
      b.beginPath(); b.ellipse(wx, wy, 9.5, 7, Math.atan2(wy - by, wx - bx), 0, 7); b.fill();
      if (holding) {                                    // 손전등: 화면 가운데 쪽을 향함
        const ang = Math.atan2(RH * 0.45 - wy, RW * 0.5 - wx);
        b.save(); b.translate(wx - side * 4, wy - 6); b.rotate(ang);
        b.fillStyle = col(TORCH); b.fillRect(-4, -5, 34, 10);
        b.fillStyle = col(TORCH, 1.3); b.fillRect(26, -7, 9, 14);
        if (g.flashIntensity() > 0) { b.fillStyle = 'rgba(255,245,210,0.9)'; b.fillRect(34, -6, 2, 12); }
        b.restore();
      }
      b.fillStyle = col(SKIN);                          // 손 (주먹)
      b.beginPath(); b.ellipse(wx - side * 3, wy - 7, 8, 7, 0, 0, 7); b.fill();
      b.fillStyle = col(SKIN, 0.8);
      b.beginPath(); b.ellipse(wx - side * 7, wy - 10, 4, 3, 0.4 * side, 0, 7); b.fill();
    };
    // 오른팔: 걸으면 살짝 흔들리고, 달리면 크게 앞뒤로 흔듦
    const rx = RW * 0.76 - sway - reach * 30 + Math.cos(ph) * 4 * amp;
    const ry = RH * 0.86 + Math.abs(Math.sin(ph)) * 6 * amp - (run ? Math.sin(ph) * 26 : 0) - reach * 22;
    arm(1, rx, ry, p.hasLight);
    if (run) {                                          // 달릴 때만 왼팔이 반대 박자로 보임
      const lx = RW * 0.22 - sway + Math.cos(ph) * 4;
      const ly = RH * 0.9 + Math.sin(ph) * 26;
      if (ly < RH + 4) arm(-1, lx, ly, false);
    }
    b.restore();
  }

  post(g) {
    const { ctx, cv } = this;
    const W = cv.width, H = cv.height;
    const band = g.p.band;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (g.shake > 0) ctx.translate((Math.random() - 0.5) * g.shake * W * 0.03, (Math.random() - 0.5) * g.shake * H * 0.03);
    ctx.filter = band === 'CONSUMED' ? 'saturate(0.35) contrast(1.1)' : band === 'HAZY' ? 'saturate(0.85)' : 'none';
    ctx.drawImage(this.buf, 0, 0, W, H);
    ctx.filter = 'none';
    ctx.restore();
    // 불안정도 3단계: 붉은 빛
    if (g.stage >= 3) { ctx.fillStyle = 'rgba(110,0,0,0.12)'; ctx.fillRect(0, 0, W, H); }
    // 획득 시 잠깐 또렷해짐
    if (g.gainFlash > 0) { ctx.fillStyle = `rgba(255,255,240,${g.gainFlash * 0.18})`; ctx.fillRect(0, 0, W, H); }
    // VHS 노이즈 (자각도 구간별)
    let na = { CLEAR: 0.035, HAZY: 0.08, CONSUMED: 0.17 }[band];
    if (g.p.eyes === 'closed') na = Math.max(na, 0.06);
    if (g.fail) na = g.fail.phase === 'rewind' ? 0.5 : 0.35;
    this.drawNoise(na);
    // 주사선
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    // 가장자리 어둡게
    const vig = { CLEAR: 0.35, HAZY: 0.5, CONSUMED: 0.85 }[band];
    const grd = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.85);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, `rgba(0,0,0,${vig})`);
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    // VHS 표시
    ctx.font = `${Math.round(H * 0.035)}px monospace`;
    ctx.fillStyle = 'rgba(230,230,230,0.7)';
    const label = g.fail ? (g.fail.phase === 'rewind' ? '◀◀ REW' : g.fail.phase === 'wake' ? '▶ PLAY' : '■ ') : '▶ PLAY';
    ctx.fillText(label, W * 0.04, H * 0.08);
    if (g.fail && g.fail.phase === 'rewind') {
      for (let i = 0; i < 6; i++) {
        const y = Math.random() * H;
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(0, y, W, H * 0.01 + Math.random() * H * 0.02);
      }
    }
    if (g.fail && g.fail.phase === 'hit') { ctx.fillStyle = 'rgba(120,0,0,0.35)'; ctx.fillRect(0, 0, W, H); }
    if (g.fail && g.fail.phase === 'wake') { ctx.fillStyle = `rgba(0,0,0,${1 - g.fail.t / g.C.restart.wake_sec})`; ctx.fillRect(0, 0, W, H); }
  }

  drawNoise(alpha) {
    const n = this.npx;
    for (let i = 0; i < n.length; i++) { const v = (Math.random() * 255) | 0; n[i] = (255 << 24) | (v << 16) | (v << 8) | v; }
    this.nctx.putImageData(this.nimg, 0, 0);
    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.globalCompositeOperation = 'overlay';
    this.ctx.drawImage(this.noiseCv, 0, 0, this.cv.width, this.cv.height);
    this.ctx.restore();
  }
}

function rgb(r, g, b) {
  r = r > 255 ? 255 : r | 0; g = g > 255 ? 255 : g | 0; b = b > 255 ? 255 : b | 0;
  return (255 << 24) | (b << 16) | (g << 8) | r;
}

// 스프라이트 모양: u, v는 0~1. [r, g, b, 자체발광] 또는 null
function shape(kind, u, v, t) {
  const du = u - 0.5;
  switch (kind) {
    case 'monster': {
      const sway = Math.sin(t * 3 + v * 4) * 0.015;
      const x = du + sway;
      if (Math.hypot(x / 0.11, (v - 0.13) / 0.1) < 1) {
        if (Math.hypot(x + 0.045, v - 0.13) < 0.022 || Math.hypot(x - 0.045, v - 0.13) < 0.022) return [255, 40, 30, 1];
        return [26, 20, 22];
      }
      if (v > 0.22 && Math.abs(x) < 0.16 + (v - 0.22) * 0.08) return [22, 18, 20];
      if (v > 0.24 && v < 0.82 && Math.abs(Math.abs(x) - 0.25 - (v - 0.24) * 0.06) < 0.035) return [30, 24, 26];
      return null;
    }
    case 'cabinet': {
      if (Math.abs(du) > 0.48 || v < 0.02) return null;
      if (Math.abs(du) > 0.44 || v < 0.06 || v > 0.96) return [70, 48, 30];
      if (v > 0.12 && v < 0.5 && Math.floor(v * 30) % 2) return [50, 34, 22];
      if (Math.abs(du - 0.3) < 0.03 && v > 0.52 && v < 0.6) return [190, 170, 120];
      return [96, 66, 42];
    }
    case 'note': return Math.abs(du) < 0.45 ? (v < 0.12 || Math.abs(du) > 0.4 ? [200, 195, 175] : [232, 228, 210]) : null;
    case 'key': {
      if (Math.hypot(u - 0.3, v - 0.5) < 0.28 && Math.hypot(u - 0.3, v - 0.5) > 0.12) return [220, 180, 70, 0.35];
      if (u > 0.45 && u < 0.95 && Math.abs(v - 0.5) < 0.1) return [220, 180, 70, 0.35];
      if (u > 0.8 && u < 0.9 && v > 0.5 && v < 0.85) return [220, 180, 70, 0.35];
      return null;
    }
    case 'battery': return Math.abs(du) < 0.3 ? (v < 0.12 ? (Math.abs(du) < 0.12 ? [200, 200, 200] : null) : [70, 170, 90]) : null;
    case 'flashlight': return Math.abs(du) < 0.48 && v > 0.25 ? (u > 0.75 ? [200, 200, 180, 0.3] : [120, 120, 125]) : null;
    default: return [255, 0, 255];
  }
}
