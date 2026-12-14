// 합성음. 정식 사운드 대신, 규칙을 알리는 신호(의심·추적·심장·숨소리)만 구분되게 만든다
export class Sfx {
  init() {
    if (this.ctx) return;
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(ctx.destination);
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // 배경 웅웅거림 (흐림 구간에서 커짐)
    this.hum = this.loopTone(55, 'sine', 0);
    this.drone = this.loopNoise(180, 0.02);
    this.chaseGain = 0;
  }
  get t() { return this.ctx.currentTime; }

  out(gain = 1, pan = 0) {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.master);
    return g;
  }
  loopTone(freq, type, gain) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const g = this.out(gain);
    o.connect(g); o.start();
    return g;
  }
  loopNoise(freq, gain) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf; s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = freq;
    const g = this.out(gain);
    s.connect(f).connect(g); s.start();
    return g;
  }
  noise({ dur = 0.1, freq = 800, q = 1, gain = 0.3, pan = 0, type = 'bandpass', attack = 0.005, slide = null }) {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.5 + Math.random();
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    if (slide) f.frequency.exponentialRampToValueAtTime(slide, this.t + dur);
    const g = this.out(0, pan);
    g.gain.setValueAtTime(0, this.t);
    g.gain.linearRampToValueAtTime(gain, this.t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, this.t + dur);
    s.connect(f).connect(g);
    s.start(this.t, Math.random() * 0.5, dur + 0.05);
  }
  tone({ freq = 440, dur = 0.2, type = 'sine', gain = 0.2, pan = 0, slide = null, attack = 0.01 }) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, this.t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, this.t + dur);
    const g = this.out(0, pan);
    g.gain.setValueAtTime(0, this.t);
    g.gain.linearRampToValueAtTime(gain, this.t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, this.t + dur);
    o.connect(g); o.start(); o.stop(this.t + dur + 0.05);
  }

  step(mode) {
    const g = { MOVE_RUN: 0.35, MOVE_WALK: 0.16, MOVE_CROUCH: 0.06, MOVE_EYES: 0.04 }[mode] ?? 0.1;
    this.noise({ dur: 0.08, freq: 300 + Math.random() * 200, q: 0.8, gain: g });
  }
  monsterStep(gain, pan) { this.noise({ dur: 0.16, freq: 120, q: 1.5, gain, pan, type: 'lowpass' }); }
  growl(gain = 0.5, pan = 0) {       // 의심 신호
    this.tone({ freq: 70, dur: 1.4, type: 'sawtooth', gain: gain * 0.35, pan, slide: 52, attack: 0.2 });
    this.noise({ dur: 1.2, freq: 220, q: 3, gain: gain * 0.25, pan, attack: 0.2 });
  }
  scream(pan = 0) {                   // 추적 신호
    this.tone({ freq: 900, dur: 0.9, type: 'sawtooth', gain: 0.22, pan, slide: 300, attack: 0.02 });
    this.noise({ dur: 0.9, freq: 2500, q: 2, gain: 0.35, pan, slide: 700 });
  }
  thump(gain = 0.5) { this.tone({ freq: 60, dur: 0.25, type: 'sine', gain, slide: 35, attack: 0.005 }); }
  heartbeat(gain = 0.45) {
    this.thump(gain);
    setTimeout(() => this.thump(gain * 0.7), 140);
  }
  breath(gain = 0.25) { this.noise({ dur: 0.9, freq: 900, q: 0.6, gain, attack: 0.3 }); }
  pickup() { this.tone({ freq: 660, dur: 0.25, gain: 0.12 }); setTimeout(() => this.tone({ freq: 990, dur: 0.35, gain: 0.1 }), 90); }
  gain() { this.tone({ freq: 520, dur: 0.6, type: 'triangle', gain: 0.1, slide: 780 }); }
  door() { this.noise({ dur: 0.7, freq: 500, q: 6, gain: 0.25, slide: 260 }); }
  locked() { for (let i = 0; i < 3; i++) setTimeout(() => this.noise({ dur: 0.06, freq: 1800, q: 4, gain: 0.25 }), i * 90); }
  cabinet() { this.noise({ dur: 0.35, freq: 700, q: 3, gain: 0.3, slide: 400 }); }
  click() { this.noise({ dur: 0.03, freq: 3000, q: 2, gain: 0.15 }); }
  tick() { this.noise({ dur: 0.04, freq: 4000, q: 8, gain: 0.2 }); setTimeout(() => this.noise({ dur: 0.04, freq: 3500, q: 8, gain: 0.15 }), 500); }
  rumble() { this.noise({ dur: 2.5, freq: 80, q: 1, gain: 0.7, type: 'lowpass', attack: 0.4 }); }
  echo() { for (let i = 0; i < 4; i++) setTimeout(() => this.noise({ dur: 0.3, freq: 400, q: 2, gain: 0.25 / (i + 1) }), i * 250); }
  hit() { this.noise({ dur: 0.6, freq: 200, q: 0.5, gain: 0.9, type: 'lowpass' }); this.tone({ freq: 140, dur: 0.5, type: 'square', gain: 0.2, slide: 40 }); }
  rewind() { this.tone({ freq: 200, dur: 2.4, type: 'sawtooth', gain: 0.08, slide: 1600 }); this.noise({ dur: 2.4, freq: 3000, q: 0.5, gain: 0.15 }); }

  setHum(level) { if (this.ctx) this.hum.gain.setTargetAtTime(level, this.t, 0.5); }
  setChase(on, dt) {
    if (!this.ctx) return;
    this.chaseClock = (this.chaseClock || 0) + dt;
    if (on && this.chaseClock > 0.42) { this.chaseClock = 0; this.thump(0.6); }
  }
}
