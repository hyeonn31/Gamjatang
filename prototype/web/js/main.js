// The Unwaking Dream — 웹 프로토타입 ① (06 문서)
// 수치는 data/balance.json, 공간은 level/level_slice.json에서 읽는다. 코드 안에 밸런스 숫자를 두지 않는다.
import { World } from './world.js';
import { Monster } from './monster.js';
import { Renderer } from './render.js';
import { Sfx } from './audio.js';
import { Logger } from './log.js';

const DEBUG = new URLSearchParams(location.search).has('debug');
const DEG = Math.PI / 180;
const m2c = (m) => m / 2;
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const $ = (id) => document.getElementById(id);

const NOTES = {
  NOTE_1: '또 같은 꿈이다. 노란 복도, 끝나지 않는 방들.\n\n누군가 벽에 적어 두었다. "열쇠 세 개. 그러면 깨어날 수 있어."\n\n그 아래 다른 글씨: "눈을 감으면 보이지 않던 것이 보인다. 너무 오래 감고 있지는 마."',
  NOTE_2: '아래쪽 좁은 복도 끝, 막다른 방에서 무언가 반짝였다.\n\n열쇠를 하나 주울 때마다 꿈이 조금씩 무너진다. 방은 그대로인데 복도가 바뀐다.\n\n지나온 길을 믿지 마.',
  NOTE_3: '그것은 소리를 듣고 온다. 달리면 멀리까지 들린다.\n\n숨는 건 잠깐뿐이다. 오래 숨어 있으면 그것이 문을 연다.\n\n숨은 채로 눈을 감으면, 그것도 나를 느낀다.',
  NOTE_4: '마지막 문을 열면 꿈이 알아챈다.\n\n뒤돌아보지 말고 집까지 달려.\n\n숨을 곳은 없다.',
};
const ITEM_LABEL = { note: '쪽지 읽기', key: '열쇠 줍기', battery: '배터리 줍기', flashlight: '손전등 줍기' };

class Game {
  constructor(bal, lvl) {
    this.bal = bal; this.lvl = lvl;
    this.C = bal.config; this.T = bal.tables;
    this.debug = DEBUG;
    this.sfx = new Sfx();
    this.renderer = new Renderer($('screen'));
    this.keys = new Set();
    this.mouseDX = 0; this.mouseDY = 0;
    this.eyesMouse = false;
    this.running = false; this.paused = false; this.ended = false;
    this.time = 0;
    this.reset();
  }

  reset() {
    const { C, lvl } = this;
    this.world = new World(lvl);
    const [sx, sy] = lvl.start;
    this.p = {
      x: sx + 0.5, y: sy + 0.5, dir: 0, pitch: 0, bob: 0, moving: false,
      luc: C.lucidity.start, band: 'HAZY',
      stamina: C.stamina.max_sec, exhausted: false,
      battery: C.flashlight.battery_max_sec, hasLight: false, lightOn: false,
      eyes: 'open', eyesT: 0, closedT: 0, eyesCooldown: 0,
      hide: null, invT: 0, reading: null, readStart: 0,
      stall: 0, stepAcc: 0, visited: new Set(),
    };
    this.p.band = this.rawBand(this.p.luc);
    this.keysHeld = new Set();          // 가진 열쇠 ID
    this.taken = new Set();
    this.gained = new Set();
    this.done = new Set();              // 진행 완료 ID
    this.items = Object.entries(lvl.objects)
      .filter(([, o]) => ['note', 'key', 'item'].includes(o.kind))
      .map(([id, o]) => ({ id, kind: o.kind === 'item' ? id.toLowerCase() : o.kind, x: o.pos[0], y: o.pos[1] }));
    this.hideSpots = Object.entries(lvl.hide_spots).map(([id, [x, y]]) => this.makeHide(id, x, y));
    this.monster = new Monster(this, lvl.patrol.P2);
    this.checkpoint = 'CP_START';
    this.failsAt = 0;
    this.stage = 0;
    this.final = null; this.fail = null; this.shiftQ = null; this.eject = 0;
    this.flickerT = 0; this.flickerPhase = null; this.flickerClock = 0;
    this.protectT = 0; this.gainFlash = 0; this.shake = 0;
    this.reveals = []; this.afterimages = [];
    this.lastEyesOpen = null; this.eyesSession = null;
    this.zone = null; this.sampleT = 0; this.beatT = 0; this.breathT = 0;
    this.msgT = 0; this.lastHide = null; this.ghost = false;
    this.stats = { fails: 0, hits: 0 };
    this.sway = 0; this.reachT = 0;
    this.hintsShown = new Set(); this.hintT = 0; this.lastEyesClose = -999; this.stallHintAt = 0;
  }

  makeHide(id, x, y) {
    const w = this.world;
    let dx = 0, dy = 0;
    for (const [ax, ay] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      if (!w.isFloor(x + ax, y + ay) && !w.door(x + ax, y + ay)) { dx = ax; dy = ay; break; }
    }
    return { id, x, y, cx: x + 0.5 + dx * 0.36, cy: y + 0.5 + dy * 0.36, face: Math.atan2(-dy, -dx) };
  }

  start(tester) {
    this.log = new Logger(this, {
      tester: tester || null,
      balance_version: this.bal.version,
      started_at: new Date().toISOString(),
      screen: `${window.innerWidth}x${window.innerHeight}`,
      debug: DEBUG,
    });
    this.log.ev('session_start', {});
    this.running = true;
  }

  // ── 조회 ───────────────────────────────────────────
  view() { return { x: this.p.x, y: this.p.y, dir: this.p.dir, pitch: this.p.pitch }; }
  rawBand(v) { return v >= 70 ? 'CLEAR' : v >= 30 ? 'HAZY' : 'CONSUMED'; }
  bandRow() { return this.T.lucidity_band[this.p.band]; }
  stallRow() { return this.T.stall_discount.filter((r) => this.p.stall >= r.StallSecMin).pop(); }
  instRow() { return this.T.instability_stage['INST_' + this.stage]; }
  flashIntensity() {
    const p = this.p;
    if (!p.lightOn || p.battery <= 0) return 0;
    if (this.flickerPhase === 'warn') return Math.random() < 0.5 ? 0 : 1;
    if (this.flickerPhase === 'off') return 0;
    const low = this.C.flashlight.battery_max_sec * 0.2;
    return p.battery < low ? 0.45 + 0.55 * (p.battery / low) : 1;
  }
  exposure() {
    const p = this.p;
    if (p.hide && p.hide.phase === 'in') return this.T.exposure.HIDDEN;
    if (this.flashIntensity() > 0) return this.T.exposure.FLASHLIGHT;
    if (this.world.litAt(Math.floor(p.x), Math.floor(p.y))) return this.T.exposure.LIT;
    return this.T.exposure.DARK;
  }
  detectMul(sound) {
    const inst = sound ? this.instRow().NoiseRangeMul : 1;
    return Math.min(this.C.detection.max_range_mul, this.bandRow().DetectRangeMul * inst);
  }
  panTo(x, y) { return Math.sin(angDiff(Math.atan2(y - this.p.y, x - this.p.x), this.p.dir)); }
  moveMode() {
    const p = this.p;
    if (p.eyes !== 'open') return 'MOVE_EYES';
    if (this.keys.has('KeyC')) return 'MOVE_CROUCH';
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) {
      if (!p.exhausted && p.stamina > 0 && this.keys.has('KeyW')) return 'MOVE_RUN';
    }
    return 'MOVE_WALK';
  }
  nextObjective() {
    for (const id of this.lvl.progress_order) if (!this.done.has(id)) return id;
    return null;
  }
  sprites() {
    const out = [];
    for (const it of this.items) {
      if (this.taken.has(it.id)) continue;
      const size = { note: [0.22, 0.06], key: [0.16, 0.08], battery: [0.1, 0.12], flashlight: [0.22, 0.07] }[it.kind];
      out.push({ x: it.x + 0.5, y: it.y + 0.5, kind: it.kind, w: size[0], h: size[1] });
    }
    for (const h of this.hideSpots) out.push({ x: h.cx, y: h.cy, kind: 'cabinet', w: 0.42, h: 0.82 });
    const m = this.monster;
    if (m.visible && !(this.final && !this.final.spawned)) out.push({ x: m.x, y: m.y, kind: 'monster', w: 0.5, h: 0.95 });
    return out;
  }

  // ── 자각도 ─────────────────────────────────────────
  drain(amount) {
    const f = this.C.lucidity.floor;
    if (this.p.luc > f) this.p.luc = Math.max(f, this.p.luc - amount);
  }
  gain(eventId, src) {
    if (src && this.gained.has(src)) return;
    if (src) this.gained.add(src);
    const a = this.T.lucidity_event[eventId].Amount;
    this.p.luc = Math.min(this.C.lucidity.max, this.p.luc + a);
    this.gainFlash = 1;
    this.sfx.gain();
    this.log.ev('lucidity_gain', { event: eventId, src, amount: a, luc: +this.p.luc.toFixed(1) });
  }
  progress(id) {
    if (this.done.has(id)) return;
    this.done.add(id);
    this.log.ev('progress', {
      id, stall_sec: +this.p.stall.toFixed(1),
      since_eyes_sec: this.lastEyesOpen === null ? null : +(this.time - this.lastEyesOpen).toFixed(1),
    });
    this.p.stall = 0;
  }
  updateBand() {
    const p = this.p, h = this.C.lucidity.hysteresis, order = ['CONSUMED', 'HAZY', 'CLEAR'];
    const raw = this.rawBand(p.luc);
    if (raw === p.band) return;
    const i = order.indexOf(p.band);
    let next = p.band;
    if (order.indexOf(raw) > i) { if (p.luc >= this.T.lucidity_band[order[i + 1]].Min + h) next = order[i + 1]; }
    else if (p.luc <= this.T.lucidity_band[p.band].Min - h) next = order[i - 1];
    if (next !== p.band) { this.log.ev('band_change', { from: p.band, to: next, luc: +p.luc.toFixed(1) }); p.band = next; }
  }

  // ── 소리·감지 ──────────────────────────────────────
  noiseAt(id, x = this.p.x, y = this.p.y, stim = true) {
    if (!stim || this.protectT > 0 || this.ghost || this.final) return;
    const m = this.monster;
    const r = this.T.noise_source[id].Radius * this.detectMul(true);
    const dm = Math.hypot(m.x - x, m.y - y) * 2;
    if (dm > r) return;
    const occ = this.world.los(x, y, m.x, m.y) ? 1 : 0.5;
    m.stimulate(this.C.detection.noise_base * (1 - dm / r) * occ, x, y);
  }
  sense(dt) {
    const m = this.monster, p = this.p, P = this.T.monster_perception.MON_DEFAULT;
    m.sensing = false;
    if (this.final) {
      if (this.final.spawned) { m.alert = 100; m.lastStim = { x: p.x, y: p.y }; m.lastStimT = this.time; m.sensing = true; }
      return;
    }
    if (this.protectT > 0 || this.ghost || this.eject > 0) return;
    const dm = Math.hypot(p.x - m.x, p.y - m.y) * 2;
    const inside = p.hide && p.hide.phase === 'in';
    if (!inside && dm <= P.ProximityRange) { m.stimulate(100, p.x, p.y); m.sensing = true; }
    const ex = this.exposure();
    if (ex.Exposure > 0) {
      const range = P.SightRange * ex.SightRangeMul * this.bandRow().DetectRangeMul;
      if (dm <= range && Math.abs(angDiff(Math.atan2(p.y - m.y, p.x - m.x), m.dir)) <= P.FOV / 2 * DEG
          && this.world.los(m.x, m.y, p.x, p.y)) {
        m.stimulate(P.SightRate * (1 - dm / range) * ex.Exposure * dt, p.x, p.y);
        m.sensing = true;
      }
    }
    if ((p.eyes === 'closed' || p.eyes === 'closing') && dm <= P.DreamRadius)   // 꿈 자극: 벽·숨기 무시
      m.stimulate(P.DreamRate * dt, p.x, p.y);
  }

  // ── 이동 ───────────────────────────────────────────
  blocked(x, y) {
    const r = 0.22, w = this.world;
    return w.blocksPlayer(Math.floor(x - r), Math.floor(y - r)) || w.blocksPlayer(Math.floor(x + r), Math.floor(y - r))
      || w.blocksPlayer(Math.floor(x - r), Math.floor(y + r)) || w.blocksPlayer(Math.floor(x + r), Math.floor(y + r));
  }
  updateMove(dt) {
    const p = this.p, C = this.C;
    // 시점
    const turn = (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0);
    const dTurn = this.mouseDX * 0.0025 + turn * 2.2 * dt;
    p.dir += dTurn;
    const swayTarget = Math.max(-4, Math.min(4, dTurn / Math.max(dt, 1e-3))) * 5;   // 돌리는 쪽 반대로 팔이 살짝 밀림 (px)
    this.sway += (swayTarget - this.sway) * Math.min(1, dt * 10);
    // 위아래 시선: 수평선을 위아래로 옮김 (버퍼 픽셀, ±72 ≈ ±35°)
    const look = (this.keys.has('ArrowDown') ? 1 : 0) - (this.keys.has('ArrowUp') ? 1 : 0);
    p.pitch = Math.max(-72, Math.min(72, p.pitch - this.mouseDY * 0.3 - look * 90 * dt));
    this.mouseDX = 0; this.mouseDY = 0;
    if (p.hide) {                                   // 캐비닛 안: 문틈 각도만
      const lim = this.T.hide_spot_type.HIDE_CABINET.ViewYaw / 2 * DEG;
      const d = angDiff(p.dir, p.hide.spot.face);
      p.dir = p.hide.spot.face + Math.max(-lim, Math.min(lim, d));
      return;
    }
    if (p.reading || this.eject > 0) return;
    p.moving = false;
    const f = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const s = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const mode = this.moveMode();
    const mv = this.T.player_move[mode];
    let running = false;
    if (f || s) {
      const len = Math.hypot(f, s);
      const vx = (Math.cos(p.dir) * f + Math.cos(p.dir + Math.PI / 2) * s) / len;
      const vy = (Math.sin(p.dir) * f + Math.sin(p.dir + Math.PI / 2) * s) / len;
      const step = m2c(mv.Speed) * dt;
      const ox = p.x, oy = p.y;
      if (!this.blocked(p.x + vx * step, p.y)) p.x += vx * step;
      if (!this.blocked(p.x, p.y + vy * step)) p.y += vy * step;
      const moved = Math.hypot(p.x - ox, p.y - oy) * 2;   // m
      p.moving = moved > 0.001;
      if (p.moving) p.bob += dt * mv.StepsPerSec * Math.PI;
      if (moved > 0.001) {
        running = mode === 'MOVE_RUN';
        p.stepAcc += moved;
        const stepLen = mv.Speed / mv.StepsPerSec;
        if (p.stepAcc >= stepLen) { p.stepAcc -= stepLen; this.noiseAt(mv.NoiseID); this.sfx.step(mode); }
      }
    }
    // 스태미나 (4-2)
    const st = C.stamina;
    if (running) {
      p.stamina = Math.max(0, p.stamina - dt);
      if (p.stamina <= 0) { p.exhausted = true; this.log.ev('stamina_empty', {}); }
    } else {
      p.stamina = Math.min(st.max_sec, p.stamina + st.max_sec / st.refill_sec * this.instRow().StaminaRegenMul * dt);
      if (p.exhausted && p.stamina >= st.max_sec * st.relock_pct) p.exhausted = false;
    }
    p.mode = mode === 'MOVE_RUN' && !running ? 'MOVE_WALK' : mode;
  }

  // ── 눈 감기 (03-4) ─────────────────────────────────
  canCloseEyes() {
    const p = this.p;
    return p.luc >= this.C.lucidity.floor + this.C.look_within.min_above_floor && !p.reading && !this.fail
      && this.monster.alert < 100 && p.eyesCooldown <= 0 && this.eject <= 0 && !(p.hide && p.hide.phase !== 'in');
  }
  eyesHeld() { return this.keys.has('KeyQ') || this.eyesMouse; }
  openEyes(forced) {
    const p = this.p;
    if (p.eyes === 'closed') {
      const until = this.time + this.C.look_within.afterimage_sec;
      this.afterimages = this.reveals.filter((r) => this.T.reveal_type[r.type]?.Afterimage).map((r) => ({ ...r, until }));
    }
    p.eyes = 'opening'; p.eyesT = 0;
    if (forced) p.eyesCooldown = this.C.look_within.forced_open_cooldown;
    const s = this.eyesSession;
    this.log.ev('eyes_open', { dur: +(this.time - s.start).toFixed(2), cost: +s.cost.toFixed(1), seen: [...s.seen], forced: !!forced, luc: +p.luc.toFixed(1) });
    this.lastEyesOpen = this.time;
    this.reveals = [];
  }
  updateEyes(dt) {
    const p = this.p, L = this.C.look_within;
    p.eyesCooldown = Math.max(0, p.eyesCooldown - dt);
    const held = this.eyesHeld();
    if (p.eyes === 'open') {
      if (held && this.canCloseEyes()) {
        p.eyes = 'closing'; p.eyesT = 0;
        const before = p.luc;
        this.drain(this.T.lucidity_event.DRAIN_EYES_ENTRY.Amount);
        this.eyesSession = { start: this.time, cost: before - p.luc, seen: new Set() };
        this.log.ev('eyes_close', { luc: +before.toFixed(1), band: p.band, stall_sec: +p.stall.toFixed(1), hidden: !!p.hide });
      }
      return;
    }
    p.eyesT += dt;
    if (p.eyes === 'opening') { if (p.eyesT >= L.open_sec) p.eyes = 'open'; return; }
    const forced = p.luc <= this.C.lucidity.floor || this.monster.alert >= 100;
    if (forced || !held) { this.openEyes(forced); return; }
    if (p.eyes === 'closing') {
      if (p.eyesT >= L.close_sec) { p.eyes = 'closed'; p.closedT = 0; }
      return;
    }
    p.closedT += dt;
    const before = p.luc;
    this.drain(this.T.lucidity_event.DRAIN_EYES.Amount * this.bandRow().EyesCostMul * this.stallRow().EyesCostMul * dt);
    this.eyesSession.cost += before - p.luc;
    this.updateReveal();
  }
  updateReveal() {
    const p = this.p, w = this.world;
    const rows = this.T.look_within_stage;
    const row = rows.filter((r) => p.closedT >= r.StartSec).pop();
    const r = m2c(row.Radius), types = new Set(row.RevealTypes);
    const near = (x, y) => Math.hypot(x - p.x, y - p.y) <= r;
    const out = [];
    const m = this.monster;
    if (types.has('Monster') && near(m.x, m.y) && !(this.final && !this.final.spawned)) out.push({ type: 'Monster', x: m.x, y: m.y });
    for (const it of this.items) {
      if (this.taken.has(it.id)) continue;
      const t = it.kind === 'note' ? 'Note' : it.kind === 'key' ? 'Key' : null;
      if (t && types.has(t) && near(it.x + 0.5, it.y + 0.5)) out.push({ type: t, x: it.x + 0.5, y: it.y + 0.5 });
    }
    if (types.has('HiddenPath')) {
      for (let k = 0; k < w.secret.length; k++) {
        const cid = w.secret[k];
        if (!cid) continue;
        const x = k % w.W + 0.5, y = Math.floor(k / w.W) + 0.5;
        if (!near(x, y)) continue;
        out.push({ type: 'HiddenPath', x, y });
        if (!w.found.has(cid)) { w.found.add(cid); this.log.ev('hidden_path_found', { id: cid, closed_sec: +p.closedT.toFixed(2) }); }
      }
    }
    if (types.has('HideSpot')) for (const h of this.hideSpots) if (near(h.cx, h.cy)) out.push({ type: 'HideSpot', x: h.cx, y: h.cy });
    if (this.stallRow().HighlightNextClue) {
      const id = this.nextObjective();
      const o = id && this.lvl.objects[id];
      if (o) out.push({ type: 'NextObjective', x: o.pos[0] + 0.5, y: o.pos[1] + 0.5 });
    }
    this.reveals = out;
    for (const o of out) this.eyesSession.seen.add(o.type);
  }

  // ── 숨기 (03-5) ────────────────────────────────────
  enterHide(h) {
    const p = this.p;
    const carry = this.lastHide && this.time - this.lastHide.t <= this.C.hide.reenter_carry_sec ? this.lastHide.hiddenT : 0;
    p.hide = { id: h.id, spot: h, phase: 'enter', t: 0, hiddenT: carry, saw: this.monster.sensing, warned: false };
    p.x = h.cx; p.y = h.cy; p.dir = h.face;
    this.sfx.cabinet();
    this.noiseAt('SND_CABINET');
    this.log.ev('hide_enter', { spot: h.id, carry_sec: +carry.toFixed(1), seen_by_monster: p.hide.saw });
  }
  exitHide() {
    const p = this.p;
    p.hide.phase = 'exit'; p.hide.t = 0;
    this.sfx.cabinet();
    this.noiseAt('SND_CABINET');
    this.log.ev('hide_exit', { spot: p.hide.id, hidden_sec: +p.hide.hiddenT.toFixed(1) });
  }
  updateHide(dt) {
    const p = this.p, h = p.hide, HT = this.T.hide_spot_type.HIDE_CABINET;
    if (!h) return;
    h.t += dt;
    if (h.phase === 'enter' && h.t >= HT.EnterSec) h.phase = 'in';
    else if (h.phase === 'in') {
      h.hiddenT += dt;
      this.drain(this.T.lucidity_event.DRAIN_HIDE.Amount * dt);
      if (h.hiddenT >= this.C.hide.warn_after_sec) {
        if (!h.warned) { h.warned = true; this.log.ev('hide_warn', { spot: h.id }); }
        this.breathT -= dt;
        if (this.breathT <= 0) { this.breathT = 1.8; this.sfx.breath(0.3); }
      }
    } else if (h.phase === 'exit' && h.t >= HT.ExitSec) this.leaveCabinet();
  }
  leaveCabinet() {
    const p = this.p, h = p.hide;
    this.lastHide = { t: this.time, hiddenT: h.hiddenT };
    p.x = h.spot.x + 0.5; p.y = h.spot.y + 0.5;
    p.hide = null;
  }
  // 몬스터가 숨을 곳 앞에서 2초 멈춘 뒤 호출 (03-3 수색)
  checkHide(spot) {
    const p = this.p, h = p.hide;
    if (this.eject > 0) return true;
    if (!h || h.id !== spot.id || h.phase !== 'in') return false;
    const reasons = [];
    if (h.hiddenT >= this.C.hide.found_after_sec) reasons.push('long');
    if (p.luc <= this.C.lucidity.floor) reasons.push('floor');
    if (p.eyes === 'closed' || p.eyes === 'closing') reasons.push('eyes');
    if (h.saw) reasons.push('seen');
    if (!reasons.length) return false;
    this.log.ev('hide_found', { spot: h.id, hidden_sec: +h.hiddenT.toFixed(1), reasons });
    this.eject = this.C.hide.found_eject_delay;
    this.sfx.cabinet();
    return true;
  }

  // ── 상호작용 ───────────────────────────────────────
  findTarget() {
    const p = this.p, w = this.world;
    const c = [];
    for (const it of this.items) if (!this.taken.has(it.id)) c.push({ type: 'item', ref: it, x: it.x + 0.5, y: it.y + 0.5, r: 1.1 });
    for (const h of this.hideSpots) c.push({ type: 'hide', ref: h, x: h.cx, y: h.cy, r: 1.0 });
    for (const d of Object.values(w.doors)) if (!d.open || d.kind === 'closable') c.push({ type: 'door', ref: d, x: d.x + 0.5, y: d.y + 0.5, r: 1.3 });
    let best = null, bd = 1e9;
    for (const o of c) {
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d > o.r) continue;
      if (d > 0.45 && Math.abs(angDiff(Math.atan2(o.y - p.y, o.x - p.x), p.dir)) > 0.9) continue;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
  promptText() {
    const p = this.p;
    if (this.fail || !this.running) return '';
    if (p.reading) return '[E] 닫기';
    if (p.hide) return p.hide.phase === 'in' ? '[E] 나가기' : '';
    if (p.eyes !== 'open') return '';
    const t = this.target = this.findTarget();
    if (!t) return '';
    if (t.type === 'item') return '[E] ' + ITEM_LABEL[t.ref.kind];
    if (t.type === 'hide') return '[E] 숨기';
    const d = t.ref;
    if (d.kind === 'closable') return d.open ? '[E] 문 닫기' : '[E] 문 열기';
    if (d.kind === 'exit_door') return '[E] 출구 열기';
    if (d.kind === 'home') return '[E] 뒷문';
    return '[E] 문 열기';
  }
  interact() {
    const p = this.p;
    if (this.fail || this.eject > 0) return;
    if (p.reading) { this.closeNote(); return; }
    if (p.hide) { if (p.hide.phase === 'in') this.exitHide(); return; }
    if (p.eyes !== 'open') return;
    const t = this.findTarget();
    if (!t) return;
    this.reachT = 0.35;                                  // 손 뻗는 동작
    if (t.type === 'item') this.pickup(t.ref);
    else if (t.type === 'hide') {
      if (this.final) { this.sfx.locked(); this.msg('열리지 않는다'); return; }
      this.enterHide(t.ref);
    } else this.useDoor(t.ref);
  }
  pickup(it) {
    const p = this.p;
    if (it.kind === 'note') { this.openNote(it.id); return; }
    this.taken.add(it.id);
    this.sfx.pickup();
    this.noiseAt('SND_PICKUP');
    this.log.ev('pickup', { id: it.id });
    if (it.kind === 'key') {
      this.keysHeld.add(it.id);
      this.gain('GAIN_KEY', it.id);
      this.progress(it.id);
      this.msg(`열쇠 (${this.keysHeld.size}/3)`);
      this.setStage(this.keysHeld.size);
    } else if (it.kind === 'battery') {
      p.battery = Math.min(this.C.flashlight.battery_max_sec, p.battery + this.C.flashlight.battery_pickup_sec);
      this.msg('배터리');
    } else if (it.kind === 'flashlight') {
      p.hasLight = true;
      this.msg('손전등을 주웠다');
      this.hint('light', '[F] 손전등 켜기·끄기 — 빛은 그것의 눈에도 잘 띈다');
    }
  }
  useDoor(d) {
    const p = this.p;
    if (d.kind === 'closable') {
      const pc = [Math.floor(p.x), Math.floor(p.y)], mc = [this.monster.cx, this.monster.cy];
      if ((pc[0] === d.x && pc[1] === d.y) || (mc[0] === d.x && mc[1] === d.y)) return;
      d.open = !d.open;
      this.sfx.door(); this.noiseAt('SND_DOOR');
      this.log.ev('door_toggle', { id: d.id, open: d.open });
      return;
    }
    if (d.kind === 'home') { this.sfx.locked(); this.msg('안에서는 열리지 않는다'); return; }
    const ok = d.requires.every((k) => this.keysHeld.has(k));
    if (!ok) {
      this.sfx.locked(); this.noiseAt('SND_LOCKED');
      this.msg(d.kind === 'exit_door' ? `열쇠 구멍이 세 개 있다 (${this.keysHeld.size}/3)` : '잠겨 있다 — 다른 열쇠가 필요하다');
      if (d.kind !== 'exit_door') this.hint('locked', '아직 가 보지 않은 길이 있다. [Q]로 눈을 감으면 열쇠가 주황빛으로 보인다');
      this.log.ev('door_locked', { id: d.id });
      return;
    }
    d.open = true;
    this.sfx.door(); this.noiseAt('SND_DOOR');
    this.gain('GAIN_DOOR', d.id);
    this.log.ev('door_open', { id: d.id });
    if (d.kind === 'exit_door') { this.progress('EXIT'); this.startFinal(); }
    else this.progress(d.id);
  }
  openNote(id) {
    const p = this.p;
    p.reading = id; p.readStart = this.time;
    $('note-text').textContent = NOTES[id] || '';
    $('note').classList.remove('hidden');
    const first = !this.gained.has(id);
    this.log.ev('note_read', { id, first });
    if (first) { this.gain('GAIN_NOTE', id); this.progress(id); }
  }
  closeNote(auto) {
    const p = this.p;
    if (!p.reading) return;
    this.log.ev('note_close', { id: p.reading, read_sec: +(this.time - p.readStart).toFixed(1), auto: !!auto });
    const was = p.reading;
    p.reading = null;
    if (was === 'NOTE_1') { this.hint('goal', '목표: 열쇠 3개를 모아 깨어나기'); this.queueHint('eyes', '[Q]를 누르고 있으면 눈을 감는다 — 단서가 빛나 보인다. 대신 자각도를 쓴다', 6); }
    $('note').classList.add('hidden');
  }
  toggleLight() {
    const p = this.p;
    if (!p.hasLight || p.hide || this.fail) return;
    if (p.battery <= 0) { this.msg('배터리가 없다'); return; }
    p.lightOn = !p.lightOn;
    this.sfx.click();
    this.log.ev('flashlight', { on: p.lightOn, battery: +p.battery.toFixed(1) });
  }

  // ── 불안정도 (03-7) ────────────────────────────────
  setStage(n) {
    if (n === this.stage) return;
    this.stage = n;
    const st = this.instRow();
    this.log.ev('stage_change', { stage: st.StageID });
    if (st.SignalFx === 'FX_Echo') this.sfx.echo();
    if (st.SignalFx === 'FX_WallRumble' || st.SignalFx === 'FX_RedLight') this.sfx.rumble();
    if (st.ShiftZonesOnEnter > 0) this.shiftQ = { zone: this.lvl.instability_shift_zone, since: this.time, tries: 0 };
    if (st.Flicker && this.flickerT <= 0) this.flickerT = this.randFlicker();
  }
  randFlicker() { const I = this.C.instability; return I.flicker_interval_min + Math.random() * (I.flicker_interval_max - I.flicker_interval_min); }
  passedZones() {
    return Object.keys(this.lvl.shift_zones).filter((z) =>
      this.world.corridorCells(z).some(([x, y]) => this.p.visited.has(this.world.idx(x, y))));
  }
  applyShift(zone, cause, wait) {
    const w = this.world, vs = this.lvl.shift_zones[zone];
    const from = w.variant[zone];
    w.variant[zone] = vs[(vs.indexOf(from) + 1) % vs.length];   // 현재와 다른 변형 (05 X2)
    w.build();
    const m = this.monster;
    if (w.blocksMonster(m.cx, m.cy)) m.teleportOutOfSight(0);
    m.path = null;
    this.sfx.rumble();
    this.log.ev('shift_applied', { zone, from, to: w.variant[zone], cause, wait_sec: wait === undefined ? null : +wait.toFixed(1) });
  }
  updateShiftQueue() {
    const q = this.shiftQ;
    if (!q) return;
    const p = this.p, w = this.world, m = this.monster;
    const cells = w.corridorCells(q.zone);
    const pcx = Math.floor(p.x), pcy = Math.floor(p.y);
    const inZone = cells.some(([x, y]) => x === pcx && y === pcy);
    // 시야 밖 = 화면에 보이지 않음 (시선이 닿고 + 시야각 안). 시선만 보면 방 안에서 입구가 늘 보여
    // 플레이어가 구역을 지나간 뒤에야 바뀐다 → LV5가 무력화됨 (06 문서 7절)
    const seen = cells.some(([x, y]) => Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) < 10
      && Math.abs(angDiff(Math.atan2(y + 0.5 - p.y, x + 0.5 - p.x), p.dir)) < 50 * DEG
      && w.los(p.x, p.y, x + 0.5, y + 0.5));
    const chasing = m.state === 'chase' || m.state === 'attack';
    if (!inZone && !seen && !chasing) { this.applyShift(q.zone, 'instability', this.time - q.since); this.shiftQ = null; return; }
    if (this.time - q.since > this.C.instability.shift_wait_max_sec) {     // 03-7 X3
      const other = this.passedZones().filter((z) => z !== q.zone);
      if (q.tries === 0 && other.length) { this.log.ev('shift_retarget', { from: q.zone, to: other[0] }); q.zone = other[0]; q.since = this.time; q.tries = 1; }
      else { this.log.ev('shift_skipped', { zone: q.zone }); this.shiftQ = null; }
    }
  }
  updateFlicker(dt) {
    if (!this.instRow().Flicker) { this.flickerPhase = null; return; }
    const I = this.C.instability;
    if (!this.flickerPhase) {
      this.flickerT -= dt;
      if (this.flickerT <= 0) { this.flickerPhase = 'warn'; this.flickerClock = 0; if (this.p.lightOn) this.log.ev('flicker', {}); }
      return;
    }
    this.flickerClock += dt;
    if (this.flickerPhase === 'warn' && this.flickerClock >= I.flicker_warn_sec) { this.flickerPhase = 'off'; this.flickerClock = 0; }
    else if (this.flickerPhase === 'off' && this.flickerClock >= I.flicker_off_sec) { this.flickerPhase = null; this.flickerT = this.randFlicker(); }
  }

  // ── 각성 시도 ─────────────────────────────────────
  startFinal() {
    this.final = { t: 0, spawned: false };
    this.closeNote(true);
    this.sfx.rumble();
    this.log.ev('final_start', { luc: +this.p.luc.toFixed(1), stamina: +this.p.stamina.toFixed(1) });
  }
  updateFinal(dt) {
    const f = this.final, p = this.p, F = this.C.final_chase;
    if (!f) return;
    f.t += dt;
    if (!f.spawned && f.t >= F.intro_sec) {
      // 출구 뒤쪽 놀이터에서 20m 떨어진 칸에 나타남
      const w = this.world, ex = this.lvl.objects.EXIT.pos;
      let best = null, bd = 1e9;
      for (let y = 0; y < w.H; y++) for (let x = 0; x < w.W; x++) {
        if (w.ownerAt(x, y) !== 'PG') continue;
        const d = w.path(ex[0], ex[1], x, y);
        if (!d) continue;
        const diff = Math.abs(d.length - m2c(F.spawn_behind));
        if (diff < bd) { bd = diff; best = [x, y]; }
      }
      const m = this.monster;
      m.x = best[0] + 0.5; m.y = best[1] + 0.5;
      m.alert = 100; m.lastStim = { x: p.x, y: p.y };
      m.enter('chase');
      f.spawned = true;
      this.log.ev('final_spawn', { dist_m: +(Math.hypot(m.x - p.x, m.y - p.y) * 2).toFixed(1) });
    }
    const hb = this.lvl.objects.HOME_BACK.pos;
    if (Math.hypot(hb[0] + 0.5 - p.x, hb[1] + 0.5 - p.y) <= 1.0) this.finish('escape');
  }

  // ── 실패·재시작 (03-6) ─────────────────────────────
  onHit() {
    const p = this.p;
    if (p.invT > 0 || this.fail) return;
    p.luc -= this.T.lucidity_event.HIT_MONSTER.Amount;
    p.invT = this.C.lucidity.hit_invincible_sec;
    this.shake = 1;
    this.stats.hits++;
    this.sfx.hit();
    this.closeNote(true);
    this.log.ev('hit', { luc: +p.luc.toFixed(1), zone: this.zone, x: +p.x.toFixed(1), y: +p.y.toFixed(1), final: !!this.final });
    if (p.luc <= 0) { p.luc = 0; this.startFail(); }
  }
  startFail() {
    this.fail = { phase: 'hit', t: 0 };
    this.stats.fails++;
    if (this.p.eyes !== 'open') this.p.eyes = 'open';
    this.log.ev('fail', { zone: this.zone, checkpoint: this.checkpoint, final: !!this.final, x: +this.p.x.toFixed(1), y: +this.p.y.toFixed(1) });
  }
  updateFail(dt) {
    const f = this.fail, R = this.C.restart;
    f.t += dt;
    this.shake = Math.max(0, this.shake - dt);
    if (f.phase === 'hit' && f.t >= R.hit_fx_sec) { f.phase = 'rewind'; f.t = 0; this.sfx.rewind(); }
    else if (f.phase === 'rewind' && f.t >= R.rewind_sec) { this.restart(); f.phase = 'wake'; f.t = 0; }
    else if (f.phase === 'wake' && f.t >= R.wake_sec) this.fail = null;
  }
  restart() {
    const p = this.p, C = this.C, w = this.world, m = this.monster;
    this.failsAt++;
    const assist = this.T.fail_assist.filter((r) => this.failsAt >= r.ConsecutiveFails).pop();
    const [cx, cy] = this.lvl.checkpoints[this.checkpoint];
    p.x = cx + 0.5; p.y = cy + 0.5;
    p.luc = assist.RestartLucidity; p.band = this.rawBand(p.luc);
    p.battery = Math.max(p.battery, C.flashlight.battery_max_sec * C.restart.min_battery_pct);
    p.stamina = C.stamina.max_sec; p.exhausted = false;
    p.eyes = 'open'; p.hide = null; p.invT = 0; this.eject = 0;
    this.closeNote(true);
    this.reveals = []; this.afterimages = [];
    w.found.clear();                                    // 숨은 길은 다시 닫힘
    if (this.final) { this.final = null; w.doors.EXIT.open = false; }
    for (const d of Object.values(w.doors)) if (d.kind === 'closable') d.open = true;
    const shifted = [];
    if (!assist.DisableShift) {
      const zones = this.passedZones().map((z) => {
        const cs = w.corridorCells(z);
        return { z, d: Math.min(...cs.map(([x, y]) => Math.hypot(x - cx, y - cy))) };
      }).sort((a, b) => a.d - b.d).slice(0, C.restart.max_shift_zones);
      for (const { z } of zones) { this.applyShift(z, 'restart'); shifted.push(z); }
    }
    m.alert = 0; m.lastStim = null; m.sensing = false;
    m.teleportOutOfSight(this.T.monster_behavior.MON_DEFAULT.RestMinDist);
    m.restUntil = this.time + assist.MonsterRestSec;
    m.enter('patrol');
    this.protectT = C.restart.protect_sec;
    this.log.ev('restart', { checkpoint: this.checkpoint, consecutive: this.failsAt, luc: p.luc, shifted, monster_rest_sec: assist.MonsterRestSec });
  }

  // ── 체크포인트·구역 ─────────────────────────────────
  updatePlace() {
    const p = this.p, w = this.world, m = this.monster;
    const cx = Math.floor(p.x), cy = Math.floor(p.y);
    p.visited.add(w.idx(cx, cy));
    const z = w.zoneAt(cx, cy);
    if (z && z !== this.zone) { this.zone = z; this.log.ev('zone_enter', { zone: z, owner: w.ownerAt(cx, cy) }); }
    if (!this.final && m.state !== 'chase' && m.state !== 'attack') {
      for (const [id, [x, y]] of Object.entries(this.lvl.checkpoints)) {
        if (id !== this.checkpoint && Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) < 1.0) {
          this.checkpoint = id; this.failsAt = 0;
          this.sfx.tick();
          this.log.ev('checkpoint', { id });
        }
      }
    }
  }

  // ── 소리 분위기 ────────────────────────────────────
  monsterStepSound() {
    const m = this.monster, p = this.p;
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    if (d > 9) return;
    const occ = this.world.los(p.x, p.y, m.x, m.y) ? 1 : 0.45;
    this.sfx.monsterStep((1 - d / 9) * 0.55 * occ, this.panTo(m.x, m.y));
  }
  updateAudio(dt) {
    const p = this.p, s = this.sfx;
    s.setHum(p.band === 'HAZY' ? 0.035 : p.band === 'CONSUMED' ? 0.06 : 0);
    s.setChase(['chase', 'attack'].includes(this.monster.state), dt);
    if (p.band === 'CONSUMED') {
      this.beatT -= dt;
      if (this.beatT <= 0) { this.beatT = 0.45 + (p.luc / 30) * 0.55; s.heartbeat(0.4); }
    }
    if (p.exhausted && !p.hide) {
      this.breathT -= dt;
      if (this.breathT <= 0) { this.breathT = 1.3; s.breath(0.14); }
    }
  }

  // 안내 문구 (06 문서 8절): 상황마다 한 번만, 화면 위쪽에 잠깐
  hint(id, text, sec = 6) {
    if (this.hintsShown.has(id)) return;
    this.hintsShown.add(id);
    $('hint').textContent = text; $('hint').classList.add('show'); this.hintT = sec;
    this.log.ev('hint_shown', { id });
  }
  queueHint(id, text, delay) { setTimeout(() => { if (this.running && !this.ended) this.hint(id, text); }, delay * 1000); }
  updateHints(dt) {
    const p = this.p, m = this.monster;
    this.hintT -= dt;
    if (this.hintT <= 0) $('hint').classList.remove('show');
    if (this.time > 1.5) this.hint('start', '꿈속의 집이다. 주변을 둘러보자 — 바닥에 무언가 있다');
    if (p.eyes === 'closed' && p.closedT > 0.6) {
      this.lastEyesClose = this.time;
      this.hint('legend', '주황 = 쪽지·열쇠   파랑 = 숨은 길·숨을 곳   빨강 = 그것', 5);
    }
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    if (m.state === 'investigate' && d < 9) this.hint('suspect', '무언가 소리를 들었다 — 멈추거나, 불을 끄거나, 숨자', 5);
    if (m.state === 'chase' && !this.final) this.hint('chase', '들켰다! [Shift]로 달려 시야를 끊고, 캐비닛에 [E]로 숨자', 5);
    if (this.final && this.final.t > 0.5) this.hint('final', '집까지 달려라 — 숨을 곳은 없다', 5);
    // 막힌 플레이어: 60초 동안 진행도 눈 감기도 없으면 (90초마다 다시)
    if (p.stall >= 60 && this.time - this.lastEyesClose > 60 && this.time >= this.stallHintAt) {
      this.stallHintAt = this.time + 90;
      this.hintsShown.delete('stall');
      this.hint('stall', '막혔다면 [Q]를 누르고 있어 보자 — 다음 단서가 빛난다');
    }
  }
  objectiveText() {
    const n = this.keysHeld.size;
    if (this.final) return '목표: 집 뒷문까지 달려라';
    if (n >= 3) return '목표: 놀이터의 출구 열기';
    return `목표: 열쇠 찾기 (${n}/3)` + (this.p.hasLight ? '' : ' · 손전등은 집 안 바닥에');
  }
  msg(text, sec = 2.5) { $('msg').textContent = text; this.msgT = sec; }

  // ── 매 프레임 ──────────────────────────────────────
  update(dt) {
    this.time += dt;
    if (this.fail) { this.updateFail(dt); return; }
    const p = this.p, C = this.C;
    p.invT = Math.max(0, p.invT - dt);
    this.protectT = Math.max(0, this.protectT - dt);
    this.gainFlash = Math.max(0, this.gainFlash - dt * 2);
    this.reachT = Math.max(0, this.reachT - dt);
    this.shake = Math.max(0, this.shake - dt * 2);
    this.msgT -= dt;
    if (this.msgT <= 0) $('msg').textContent = '';
    this.afterimages = this.afterimages.filter((a) => a.until > this.time);
    for (const a of this.afterimages) a.a = (a.until - this.time) / C.look_within.afterimage_sec;
    if (this.eject > 0) {
      this.eject -= dt;
      if (this.eject <= 0 && p.hide) {
        this.leaveCabinet();
        const m = this.monster;
        m.stimulate(100, p.x, p.y); m.sensing = true;
        if (m.state !== 'chase') m.enter('chase');
      }
    }

    this.updateMove(dt);
    this.updateEyes(dt);
    this.updateHide(dt);
    if (p.lightOn) {
      p.battery = Math.max(0, p.battery - dt * this.instRow().BatteryDrainMul);
      if (p.battery <= 0) { p.lightOn = false; this.log.ev('battery_empty', {}); this.msg('손전등이 꺼졌다'); }
    }
    this.updateFlicker(dt);
    this.drain(this.T.lucidity_event.DRAIN_IDLE.Amount * dt);
    p.stall += dt;
    this.updateBand();
    this.sense(dt);
    if (p.reading && this.monster.alert >= 100) this.closeNote(true);   // 03-3 X4
    this.monster.update(dt);
    this.updatePlace();
    this.updateShiftQueue();
    this.updateFinal(dt);
    this.updateAudio(dt);
    this.updateHints(dt);

    this.sampleT -= dt;
    if (this.sampleT <= 0) {
      this.sampleT = 1;
      const m = this.monster;
      this.log.sample({
        x: +p.x.toFixed(2), y: +p.y.toFixed(2), zone: this.zone, luc: +p.luc.toFixed(1), band: p.band, stage: this.stage,
        move: p.mode, light: p.lightOn && this.flashIntensity() > 0, eyes: p.eyes, hide: p.hide ? p.hide.phase : null,
        m_state: m.state, alert: Math.round(m.alert), m_dist: +(Math.hypot(m.x - p.x, m.y - p.y) * 2).toFixed(1),
        stamina: +p.stamina.toFixed(1), battery: +p.battery.toFixed(0), stall: Math.round(p.stall), final: !!this.final,
      });
    }
    if (Math.floor(this.time) % 15 === 0 && Math.floor(this.time - dt) % 15 !== 0) this.log.save();
  }

  finish(outcome) {
    if (this.ended) return;
    this.ended = true; this.running = false;
    this.log.data.outcome = outcome;
    this.log.ev('finish', { outcome, fails: this.stats.fails, hits: this.stats.hits, keys: this.keysHeld.size });
    this.log.save();
    document.exitPointerLock?.();
    $('end-title').textContent = outcome === 'escape' ? '깨어났다' : '꿈에서 빠져나왔다 (중단)';
    const t = Math.round(this.time);
    $('end-stats').textContent = `플레이 시간 ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} · 열쇠 ${this.keysHeld.size}/3 · 꿈의 재시작 ${this.stats.fails}회`;
    $('pause').classList.add('hidden');
    $('end').classList.remove('hidden');
  }
}

// ── UI·입력 ───────────────────────────────────────────
let game;
const lock = (cv) => { try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 미리보기 창 등 */ } };
async function boot() {
  const [bal, lvl] = await Promise.all([
    fetch('../../docs/design/data/balance.json').then((r) => r.json()),
    fetch('../../docs/design/level/level_slice.json').then((r) => r.json()),
  ]);
  game = window.game = new Game(bal, lvl);
  const cv = $('screen');
  game.renderer.resize();
  window.addEventListener('resize', () => game.renderer.resize());

  $('start').onclick = () => {
    game.sfx.init();
    game.start($('tester').value.trim());
    $('title').classList.add('hidden');
    lock(cv);
  };
  cv.addEventListener('click', () => { if (game.running && !game.ended) lock(cv); });
  $('objective').textContent = '';
  $('resume').onclick = () => { lock(cv); if (!document.pointerLockElement) { game.paused = false; $('pause').classList.add('hidden'); } };
  $('quit').onclick = () => game.finish('quit');
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === cv;
    if (game.running && !game.ended) {
      game.paused = !locked;
      $('objective').textContent = game.objectiveText();
      $('pause').classList.toggle('hidden', locked);
      if (!locked) game.log.ev('pause', {}); else game.log.ev('resume', {});
    }
  });
  // 포인터 잠금이 안 되는 환경(앱 미리보기 창 등)에서는 왼쪽 버튼을 누른 채 끌어서 둘러보기
  let dragX = null, dragY = 0;
  cv.addEventListener('mousedown', (e) => { if (e.button === 0) { dragX = e.clientX; dragY = e.clientY; } });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) dragX = null; });
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === cv) { game.mouseDX += e.movementX; game.mouseDY += e.movementY; }
    else if (dragX !== null) {
      game.mouseDX += (e.clientX - dragX) * 1.5; game.mouseDY += (e.clientY - dragY) * 1.5;
      dragX = e.clientX; dragY = e.clientY;
    }
  });
  cv.addEventListener('mousedown', (e) => { if (e.button === 2) game.eyesMouse = true; });
  window.addEventListener('mouseup', (e) => { if (e.button === 2) game.eyesMouse = false; });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    if (['Tab', 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    game.keys.add(e.code);
    if (e.code === 'Escape' && game.running && !game.ended && !document.pointerLockElement) {   // 포인터 잠금이 없는 창
      game.paused = !game.paused;
      $('objective').textContent = game.objectiveText();
      $('pause').classList.toggle('hidden', !game.paused);
      return;
    }
    if (!game.running || game.paused) return;
    if (e.code === 'KeyE') game.interact();
    if (e.code === 'KeyF') game.toggleLight();
    if (DEBUG) debugKey(e.code);
  });
  window.addEventListener('keyup', (e) => game.keys.delete(e.code));
  window.addEventListener('blur', () => { game.keys.clear(); game.eyesMouse = false; });
  window.addEventListener('beforeunload', () => {
    if (game.running && !game.ended) { game.log.ev('quit', { reason: 'unload' }); game.log.data.outcome = 'quit'; game.log.save(); }
  });

  $('save').onclick = () => {
    const survey = {};
    for (const q of document.querySelectorAll('.q')) {
      const v = q.querySelector('input:checked');
      survey[q.dataset.key] = v ? Number(v.value) : null;
    }
    survey.comment = $('comment').value.trim();
    game.log.data.survey = survey;
    game.log.download();
    $('saved').textContent = '저장했습니다. 파일을 기획자에게 보내 주세요.';
  };
  $('again').onclick = () => location.reload();

  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (game.running && !game.paused && !game.ended) game.update(dt);
    game.renderer.render(game);
    hud();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function hud() {
  const g = game, p = g.p;
  $('prompt').textContent = g.promptText();
  const showGauge = p.eyes === 'closed' || p.eyes === 'closing';
  $('gauge').classList.toggle('hidden', !showGauge);
  if (showGauge) { $('gauge-fill').style.width = p.luc + '%'; $('gauge-num').textContent = Math.round(p.luc); }
  if (DEBUG && !$('debug').classList.contains('hidden')) {
    const m = g.monster;
    $('debug').textContent = [
      `t ${g.time.toFixed(1)}  zone ${g.zone}  cp ${g.checkpoint} (fails ${g.failsAt})`,
      `luc ${p.luc.toFixed(1)} ${p.band}  stall ${p.stall.toFixed(0)}  stage ${g.stage}`,
      `move ${p.mode}  stamina ${p.stamina.toFixed(1)}${p.exhausted ? ' X' : ''}  battery ${p.battery.toFixed(0)}  light ${p.lightOn}`,
      `eyes ${p.eyes} ${p.closedT.toFixed(1)}  hide ${p.hide ? p.hide.phase + ' ' + p.hide.hiddenT.toFixed(1) : '-'}`,
      `monster ${m.state}/${m.phase}  alert ${m.alert.toFixed(0)}  sensing ${m.sensing}  dist ${(Math.hypot(m.x - p.x, m.y - p.y) * 2).toFixed(1)}m`,
      `variants ${JSON.stringify(g.world.variant)}  found ${[...g.world.found]}  shiftQ ${g.shiftQ ? g.shiftQ.zone : '-'}`,
      `final ${g.final ? g.final.t.toFixed(1) : '-'}  ghost ${g.ghost}`,
    ].join('\n');
  }
  if (DEBUG && !$('map').classList.contains('hidden')) drawMap();
}

function drawMap() {
  const g = game, w = g.world, cv = $('map'), c = cv.getContext('2d'), s = 7;
  cv.width = w.W * s; cv.height = w.H * s;
  for (let y = 0; y < w.H; y++) for (let x = 0; x < w.W; x++) {
    const k = w.idx(x, y);
    c.fillStyle = !w.floor[k] ? '#222' : w.secret[k] && !w.found.has(w.secret[k]) ? '#335' : w.litAt(x, y) ? '#776' : '#555';
    const d = w.door(x, y);
    if (d) c.fillStyle = d.open ? '#6a6' : '#a44';
    c.fillRect(x * s, y * s, s, s);
  }
  for (const h of g.hideSpots) { c.fillStyle = '#58f'; c.fillRect(h.cx * s - 2, h.cy * s - 2, 4, 4); }
  for (const it of g.items) if (!g.taken.has(it.id)) { c.fillStyle = it.kind === 'key' ? '#fd4' : '#fff'; c.fillRect(it.x * s + 2, it.y * s + 2, 3, 3); }
  const m = g.monster, p = g.p;
  if (m.lastStim) { c.strokeStyle = '#f80'; c.strokeRect(m.lastStim.x * s - 3, m.lastStim.y * s - 3, 6, 6); }
  c.fillStyle = { patrol: '#a00', investigate: '#f80', chase: '#f00', attack: '#f0f', search: '#fa0', retreat: '#800' }[m.state];
  c.beginPath(); c.arc(m.x * s, m.y * s, 4, 0, 7); c.fill();
  c.fillStyle = '#0f0';
  c.beginPath(); c.arc(p.x * s, p.y * s, 3, 0, 7); c.fill();
  c.strokeStyle = '#0f0'; c.beginPath(); c.moveTo(p.x * s, p.y * s); c.lineTo((p.x + Math.cos(p.dir)) * s, (p.y + Math.sin(p.dir)) * s); c.stroke();
}

function debugKey(code) {
  const g = game, p = g.p;
  if (code === 'Tab') $('map').classList.toggle('hidden');
  if (code === 'Backquote') $('debug').classList.toggle('hidden');
  if (code === 'Digit1') {
    const k = g.items.find((it) => it.kind === 'key' && !g.taken.has(it.id));
    if (k) g.pickup(k);
  }
  if (code === 'Digit2') p.luc = Math.min(100, p.luc + 20);
  if (code === 'Digit3') p.luc = Math.max(1, p.luc - 20);
  if (code === 'Digit4') { g.ghost = !g.ghost; g.msg('ghost ' + g.ghost); }
  if (code === 'Digit5') {
    const id = g.nextObjective(), o = id && g.lvl.objects[id];
    if (o) {
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]])
        if (!g.world.blocksPlayer(o.pos[0] + dx, o.pos[1] + dy)) { p.x = o.pos[0] + dx + 0.5; p.y = o.pos[1] + dy + 0.5; p.dir = Math.atan2(-dy, -dx); break; }
    }
  }
}

boot().catch((e) => { document.body.innerHTML = `<pre style="color:#f88">데이터를 읽지 못했습니다. 저장소 루트에서 서버를 실행했는지 확인하세요.\n\n${e}</pre>`; });
