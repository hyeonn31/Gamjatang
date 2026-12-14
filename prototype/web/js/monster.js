// 몬스터 AI (03-3): 배회 · 의심 · 추적 · 공격 · 수색 · 이탈
// 단위: 칸 (1칸 = 2m). 데이터의 m, m/s는 m2c()로 바꿔 쓴다
const m2c = (m) => m / 2;
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export class Monster {
  constructor(g, start) {
    this.g = g;
    this.B = g.T.monster_behavior.MON_DEFAULT;
    this.x = start[0] + 0.5; this.y = start[1] + 0.5;
    this.dir = 0;
    this.alert = 0;
    this.lastStim = null;
    this.lastStimT = -99;
    this.sensing = false;
    this.restUntil = 0;
    this.stepClock = 0;
    this.visible = true;
    this.enter('patrol');
  }

  get cx() { return Math.floor(this.x); }
  get cy() { return Math.floor(this.y); }
  distToPlayer() { return Math.hypot(this.g.p.x - this.x, this.g.p.y - this.y); }

  stimulate(amount, x, y) {
    this.alert = Math.min(100, Math.max(0, this.alert + amount));
    this.lastStim = { x, y };
    this.lastStimT = this.g.time;
  }

  enter(state, extra = {}) {
    const prev = this.state;
    this.state = state;
    this.t = 0;
    this.phase = extra.phase || 'start';
    this.path = null;
    this.wait = 0;
    this.repathT = 0;
    this.stuck = { t: 0, x: this.x, y: this.y, n: 0 };
    if (state === 'chase') this.chaseT = 0;
    if (prev && prev !== state) {
      this.g.log.ev('monster_state', { from: prev, to: state, alert: Math.round(this.alert) });
      const pan = this.g.panTo(this.x, this.y), d = this.distToPlayer();
      const vol = Math.max(0.15, 1 - d / 14);
      if (state === 'investigate') this.g.sfx.growl(vol, pan);
      if (state === 'chase' && prev !== 'attack') this.g.sfx.scream(pan);
      if (prev === 'investigate' && state === 'patrol') this.g.log.ev('suspicion_escape', {});
    }
  }

  // ── 이동 ──────────────────────────────────────────
  goTo(tx, ty) {
    const w = this.g.world;
    tx = Math.floor(tx); ty = Math.floor(ty);
    if (w.blocksMonster(tx, ty)) {                 // 목표가 못 가는 곳이면 가장 가까운 갈 수 있는 칸
      let best = null, bd = 1e9;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const nx = tx + dx, ny = ty + dy;
        if (!w.blocksMonster(nx, ny) && Math.abs(dx) + Math.abs(dy) < bd) { bd = Math.abs(dx) + Math.abs(dy); best = [nx, ny]; }
      }
      if (!best) return false;
      [tx, ty] = best;
    }
    this.path = w.path(this.cx, this.cy, tx, ty);
    this.goal = [tx, ty];
    return this.path !== null;
  }

  // 경로를 따라 움직임. 도착하면 true
  follow(speedMs, dt) {
    if (!this.path) return true;
    if (this.doorWait > 0) {
      this.doorWait -= dt;
      if (this.doorWait <= 0) { this.doorTarget.open = true; this.g.noiseAt('SND_DOOR', this.doorTarget.x + 0.5, this.doorTarget.y + 0.5, false); this.g.sfx.door(); }
      return false;
    }
    if (this.path.length === 0) return true;
    const [nx, ny] = this.path[0];
    const d = this.g.world.door(nx, ny);
    if (d && !d.open && d.kind === 'closable') {       // 문 여는 데 1초 (03-3 X3)
      this.doorWait = this.B.DoorOpenSec; this.doorTarget = d;
      return false;
    }
    const tx = nx + 0.5, ty = ny + 0.5;
    const dx = tx - this.x, dy = ty - this.y, dist = Math.hypot(dx, dy);
    const step = m2c(speedMs) * dt;
    this.dir = Math.atan2(dy, dx);
    if (dist <= step) { this.x = tx; this.y = ty; this.path.shift(); }
    else { this.x += dx / dist * step; this.y += dy / dist * step; }
    // 발소리
    this.stepClock += dt * speedMs / 1.3;
    if (this.stepClock >= 1) { this.stepClock = 0; this.g.monsterStepSound(); }
    // 끼임 (03-3 X1)
    this.stuck.t += dt;
    if (this.stuck.t >= 4) {
      if (Math.hypot(this.x - this.stuck.x, this.y - this.stuck.y) < m2c(0.5)) {
        this.stuck.n++;
        if (this.stuck.n >= 2) { this.teleportOutOfSight(0); this.g.log.ev('monster_stuck', {}); }
        else if (this.goal) this.goTo(this.goal[0] + 0.5, this.goal[1] + 0.5);
      }
      this.stuck.t = 0; this.stuck.x = this.x; this.stuck.y = this.y;
    }
    return this.path.length === 0;
  }

  patrolPoints() { return Object.values(this.g.lvl.patrol); }

  teleportOutOfSight(minDistM) {
    const p = this.g.p, w = this.g.world;
    const cands = this.patrolPoints()
      .map(([x, y]) => ({ x: x + 0.5, y: y + 0.5, d: Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) }))
      .filter((c) => c.d >= m2c(minDistM) && !w.los(p.x, p.y, c.x, c.y))
      .sort((a, b) => a.d - b.d);
    const c = cands[0] || this.patrolPoints().map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 }))[0];
    this.x = c.x; this.y = c.y; this.path = null;
  }

  pickPatrol() {
    const p = this.g.p;
    const pts = this.patrolPoints().map(([x, y]) => ({ x, y, d: Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) * 2 }))
      .filter((c) => !(c.x === this.cx && c.y === this.cy));
    let pool = pts;
    if (this.g.time < this.restUntil) {          // 휴식 구간: 25m 이상인 지점만
      pool = pts.filter((c) => c.d >= this.B.RestMinDist);
      if (!pool.length) pool = [pts.sort((a, b) => b.d - a.d)[0]];
    }
    const wts = pool.map((c) => (c.d >= this.B.PreferMinDist && c.d <= this.B.PreferMaxDist ? this.B.PreferWeight : 1));
    let r = Math.random() * wts.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { r -= wts[i]; if (r <= 0) return pool[i]; }
    return pool[0];
  }

  // ── 매 프레임 ────────────────────────────────────
  update(dt) {
    const g = this.g, B = this.B;
    this.t += dt;
    // 경계도 감소 (감지 모델 3-4)
    const P = g.T.monster_perception.MON_DEFAULT;
    if (!g.final && g.time - this.lastStimT > P.DecayDelay) this.alert = Math.max(0, this.alert - P.DecayRate * dt);

    // 상태 전이 (우선순위: 공격 > 추적 > 수색 > 의심 > 이탈 > 배회)
    if (this.state !== 'attack') {
      if (this.alert >= 100 && this.state !== 'chase') this.enter('chase');
      else if (this.state === 'chase' && !this.sensing && this.alert < B.ChaseExitAlert) this.enter('search');
      else if ((this.state === 'patrol' || this.state === 'retreat') && this.alert >= 30) this.enter('investigate');
      else if (this.state === 'investigate' && this.alert < 30) this.enter('patrol');
    }
    this[this.state](dt);
  }

  patrol(dt) {
    if (this.phase === 'start' || (!this.path && this.wait <= 0)) {
      const c = this.pickPatrol();
      this.goTo(c.x + 0.5, c.y + 0.5);
      this.phase = 'walk';
    }
    if (this.wait > 0) { this.wait -= dt; this.dir += Math.sin(this.g.time * 0.8) * dt * 0.6; return; }
    if (this.follow(this.B.PatrolSpeed, dt)) {
      this.path = null;
      this.wait = this.B.WaitMinSec + Math.random() * (this.B.WaitMaxSec - this.B.WaitMinSec);
    }
  }

  investigate(dt) {
    const s = this.lastStim;
    if (this.phase === 'start') {                       // ① 1초 멈추고 고개 돌림
      if (s) this.dir = Math.atan2(s.y - this.y, s.x - this.x);
      if (this.t >= 1) { this.phase = 'walk'; this.stimAt = { ...s }; this.goTo(s.x, s.y); }
      return;
    }
    if (this.phase === 'walk') {                         // ② 천천히 걸어감
      if (s && (Math.abs(s.x - this.stimAt.x) + Math.abs(s.y - this.stimAt.y) > 1.5)) { this.stimAt = { ...s }; this.goTo(s.x, s.y); }
      if (this.follow(this.B.InvestigateSpeed, dt)) { this.phase = 'look'; this.t = 0; }
      return;
    }
    this.dir += dt * 1.6;                               // ③ 4초 둘러봄
    if (this.t >= 4) this.enter('patrol');
  }

  chase(dt) {
    const g = this.g, p = g.p;
    this.chaseT += dt;
    if (!g.final && this.chaseT > this.B.ChaseMaxSec) {  // X7: 90초 제한 (각성 시도 제외)
      this.alert = 69; g.log.ev('chase_timeout', {});
      this.enter('search'); return;
    }
    const tgt = this.sensing ? { x: p.x, y: p.y } : this.lastStim;
    this.repathT -= dt;
    if (this.repathT <= 0 || !this.path) {
      this.repathT = 0.3;
      if (!this.goTo(tgt.x, tgt.y)) { this.enter('search', { phase: 'look' }); return; }   // X2 단순화
    }
    this.follow(this.B.ChaseSpeed, dt);
    if (this.sensing && this.distToPlayer() <= m2c(this.B.AttackRange) && !p.hide) {
      this.attackDir = Math.atan2(p.y - this.y, p.x - this.x);
      this.enter('attack');
    }
  }

  attack(dt) {
    this.dir = this.attackDir;
    if (this.phase === 'start' && this.t >= this.B.WindupSec) {
      const p = this.g.p;
      const d = this.distToPlayer();
      const a = Math.abs(angDiff(Math.atan2(p.y - this.y, p.x - this.x), this.attackDir));
      const hit = d <= m2c(this.B.AttackRange) && a <= (this.B.AttackAngle / 2) * Math.PI / 180;
      this.g.log.ev('attack', { hit, dist_m: +(d * 2).toFixed(2) });
      if (hit) this.g.onHit();
      this.phase = 'recover';
    }
    if (this.phase === 'recover' && this.t >= this.B.WindupSec + this.B.RecoverSec) {
      this.enter(this.alert >= 100 ? 'chase' : 'search');
    }
  }

  search(dt) {
    const g = this.g, B = this.B;
    if (this.phase === 'start') {
      const s = this.lastStim || { x: this.x, y: this.y };
      this.searchAt = { ...s };
      this.goTo(s.x, s.y) ? (this.phase = 'goto') : (this.phase = 'look', this.t = 0);
      return;
    }
    if (this.phase === 'goto') {
      if (this.follow(B.SearchSpeed, dt)) {
        const s = this.searchAt;
        this.queue = g.hideSpots
          .map((h) => ({ h, d: Math.hypot(h.x + 0.5 - s.x, h.y + 0.5 - s.y) }))
          .filter((o) => o.d <= m2c(B.SearchRadius))
          .sort((a, b) => a.d - b.d).slice(0, B.MaxHideSpots).map((o) => o.h);
        this.phase = 'next';
      }
      return;
    }
    if (this.phase === 'next') {
      this.cur = this.queue.shift();
      if (!this.cur) { this.phase = 'look'; this.t = 0; return; }
      this.goTo(this.cur.x + 0.5, this.cur.y + 0.5);
      this.phase = 'gotoHide';
      return;
    }
    if (this.phase === 'gotoHide') {
      if (this.follow(B.SearchSpeed, dt)) { this.phase = 'check'; this.t = 0; this.dir = Math.atan2(this.cur.cy - this.y, this.cur.cx - this.x); }
      return;
    }
    if (this.phase === 'check') {                       // 숨을 곳 앞 2초
      if (this.t >= B.CheckSec) {
        const found = g.checkHide(this.cur);
        g.log.ev('hide_checked', { spot: this.cur.id, found });
        this.phase = found ? 'found' : 'next';           // 발견: 끌어낼 때까지 대기, 이후 game이 추적으로 바꿈
      }
      return;
    }
    if (this.phase === 'found') return;
    this.dir += dt * 1.4;                               // 둘러봄
    if (this.t >= B.LookAroundSec) this.enter('retreat');
  }

  retreat(dt) {
    if (this.phase === 'start') {
      const p = this.g.p;
      const far = this.patrolPoints().filter(([x, y]) => Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) * 2 >= this.B.RestMinDist);
      const c = far.length ? far[Math.floor(Math.random() * far.length)] : this.patrolPoints()[0];
      this.goTo(c[0] + 0.5, c[1] + 0.5);
      this.phase = 'walk';
    }
    if (this.follow(this.B.PatrolSpeed, dt)) {
      this.restUntil = this.g.time + this.B.RestSec;
      this.enter('patrol');
    }
  }
}
