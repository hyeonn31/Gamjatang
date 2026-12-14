// 플레이 로그 (06 문서 5절). 시각은 게임 시간(일시정지 제외, 초)
export class Logger {
  constructor(g, meta) {
    this.g = g;
    this.id = new Date().toISOString().replace(/[:.]/g, '-') + '_' + Math.random().toString(36).slice(2, 6);
    this.data = { session_id: this.id, meta, events: [], samples: [], survey: null, outcome: null };
  }
  ev(type, data = {}) {
    this.data.events.push({ t: +this.g.time.toFixed(2), type, ...data });
    if (this.g.debug) console.log('[log]', type, data);
  }
  sample(obj) { this.data.samples.push({ t: +this.g.time.toFixed(1), ...obj }); }
  save() {
    try { localStorage.setItem('tud_session_' + this.id, JSON.stringify(this.data)); } catch (e) { /* 용량 초과 시 무시 */ }
  }
  download() {
    this.save();
    const blob = new Blob([JSON.stringify(this.data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const tester = (this.data.meta.tester || '').replace(/[^\w-]/g, '');   // 파일 이름에 테스터 번호 (받는 쪽 정리용)
    a.download = `session_${tester ? tester + '_' : ''}${this.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
