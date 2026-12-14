"""웹 프로토타입 장면 캡처 → 기획서 그림

    python docs/portfolio/capture.py            # 전부
    python docs/portfolio/capture.py sys_eyes   # 이름에 sys_eyes가 들어간 장면만

헤드리스 크롬으로 prototype/web을 열고, 장면마다 게임 상태(위치·시선·몬스터·눈 감기 등)를
코드로 맞춘 뒤 찍는다. 화면 속 대상에 붙는 설명(번호·이름표)은 게임의 투영 함수로
위치를 구해 그리므로, 맵이나 수치가 바뀌어도 다시 돌리면 그림이 따라온다.
"""
import base64
import functools
import http.server
import sys
import threading
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / "images"
W, H = 1280, 720
FONT = "C:/Windows/Fonts/malgunbd.ttf"
DEG = "Math.PI/180"

# ── 장면 공통 도구 (페이지 안에서 실행) ─────────────────────
PRELUDE = r"""
window.__marks = [];
const g = game, p = g.p, m = g.monster;
g.start('capture');
document.getElementById('title').classList.add('hidden');
g.ghost = true;                                  // 감지 끔: 장면을 코드로만 만든다
const realHint = g.hint.bind(g);
g.hint = () => {};                               // 자동 안내는 끄고, 필요한 장면에서만 띄움
g.queueHint = () => {};
m.update = () => {};                             // 몬스터는 장면에서 정한 자세로 고정
m.visible = false;
const S = {
  at(x, y, deg, pitch = 0) { p.x = x; p.y = y; p.dir = deg * Math.PI / 180; p.pitch = pitch; },
  step(sec) { for (let i = 0; i < sec * 60; i++) g.update(1 / 60); },
  light(on = true) { p.hasLight = true; p.lightOn = on; },
  walk(mode = 'MOVE_WALK', bob = 0.6) { p.moving = true; p.mode = mode; p.bob = bob; },
  mon(x, y, state = 'patrol', phase = 'walk') {
    m.visible = true; m.x = x; m.y = y; m.state = state; m.phase = phase; m.t = 0;
    m.dir = Math.atan2(p.y - y, p.x - x);
  },
  hint(id, text) { g.hintsShown.delete(id); realHint(id, text); },
  luc(v) { p.luc = v; p.band = g.rawBand(v); },
  // 화면 속 대상에 이름표: 세계 좌표 (칸), up = 바닥에서 위로 (화면 높이 비율)
  mark(n, label, x, y, up = 0) {
    const pr = g.renderer.project(g.view(), x, y);
    if (!pr) return;
    const r = document.getElementById('screen').getBoundingClientRect();
    const fy = 90 + (p.pitch || 0) + pr.s * (0.5 - up);          // 바닥 높이 = 수평선 + s/2 (render.js 스프라이트와 같음)
    __marks.push({ n, label, x: r.left + pr.x / 320 * r.width, y: r.top + fy / 180 * r.height });
  },
  // 눈 감기로 보인 것마다 이름표 하나 (종류별로 화면 가운데에 가장 가까운 것)
  markReveals(list) {
    const name = { Note: '쪽지', Key: '열쇠', Monster: '그것', HiddenPath: '숨은 길 (벽 너머)', HideSpot: '숨을 곳' };
    const best = {};
    for (const r of list) {
      const pr = g.renderer.project(g.view(), r.x, r.y);
      if (!pr || pr.x < 10 || pr.x > 310) continue;
      const d = Math.abs(pr.x - 160);
      if (!best[r.type] || d < best[r.type].d) best[r.type] = { r, d };
    }
    for (const { r } of Object.values(best)) S.mark(0, name[r.type], r.x, r.y, 0.35);   // 빛은 바닥보다 조금 위 (render.js project)
  },
  // 화면 고정 위치 이름표: 비율 좌표
  pin(n, label, fx, fy) { __marks.push({ n, label, x: fx * innerWidth, y: fy * innerHeight, pin: true }); },
  done() { g.paused = true; },
  hideAt(id) { return g.hideSpots.find((h) => h.id === id); },
  // 위에서 본 지도 (칸 x0~x1, y0~x1). hi = 강조할 변동 구역, tags = [[글자, x, y]]
  map(x0, y0, x1, y1, hi, tags = []) {
    const w = g.world, c = 34, cv = document.createElement('canvas');
    cv.width = (x1 - x0) * c; cv.height = (y1 - y0) * c;
    const b = cv.getContext('2d');
    b.fillStyle = '#151515'; b.fillRect(0, 0, cv.width, cv.height);
    const hot = new Set((hi ? w.corridorCells(hi) : []).map(([x, y]) => x + ',' + y));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = w.idx(x, y);
      if (!w.floor[k] || (w.secret[k] && !w.found.has(w.secret[k]))) continue;
      b.fillStyle = hot.has(x + ',' + y) ? '#c9a54a' : '#5a5a52';
      b.fillRect((x - x0) * c + 1, (y - y0) * c + 1, c - 2, c - 2);
    }
    b.font = 'bold 15px Malgun Gothic'; b.textAlign = 'center'; b.textBaseline = 'middle';
    for (const [t, x, y] of tags) {
      b.fillStyle = 'rgba(0,0,0,.65)'; const tw = b.measureText(t).width + 10;
      b.fillRect((x - x0 + .5) * c - tw / 2, (y - y0 + .5) * c - 11, tw, 22);
      b.fillStyle = '#f3e7c4'; b.fillText(t, (x - x0 + .5) * c, (y - y0 + .5) * c);
    }
    window.__png = cv.toDataURL();
  },
};
"""

# 이름 → (설명, 장면 코드). 좌표는 level_slice.json 칸 좌표, 각도 0 = 동쪽, 90 = 남쪽
SCENES = {
    # ── 시스템 ──
    "sys_overview": ("노란 복도, 손전등", r"""
        S.at(10.5, 16.5, 0); S.light(); S.walk(); S.luc(60);
        const h = S.hideAt('HIDE_2'); S.mark(1, '숨을 곳 (캐비닛)', h.cx, h.cy, 0.5);
        S.pin(2, '손전등을 쥔 팔', 0.84, 0.84);
        S.pin(3, 'VHS 노이즈 · 비네팅 = 자각도 구간 표현', 0.13, 0.12);
    """),
    "sys_band_clear": ("명료 (자각도 70+)", "S.at(10.5, 16.5, 0); S.light(); S.luc(85);"),
    "sys_band_hazy": ("흐림 (30~69)", "S.at(10.5, 16.5, 0); S.light(); S.luc(50);"),
    "sys_band_consumed": ("잠식 (1~29)", "S.at(10.5, 16.5, 0); S.light(); S.luc(15);"),
    "sys_detect_investigate": ("의심", r"""
        S.at(10.5, 16.5, 0); S.light(); S.mon(13.9, 16.5, 'investigate', 'look');
        S.mark(1, '그것 · 의심 (경계도 30+): 소리 난 곳을 보러 옴', 13.9, 16.5, 0.8);
        S.pin(2, '손전등 = 노출 1.0, 시야 ×1.6', 0.62, 0.62);
    """),
    "sys_detect_chase": ("추적", r"""
        S.at(10.5, 16.5, 0); S.light(); S.walk('MOVE_RUN', 1.6); S.mon(12.0, 16.5, 'chase', 'run');
        S.mark(1, '그것 · 추적 (경계도 100): 4.8 m/s', 12.0, 16.5, 0.8);
        S.pin(2, '달리기 5.5 m/s · 스태미나 10초', 0.2, 0.72);
    """),
    "sys_eyes_1": ("눈 감기 0~2초: 반경 10m", r"""
        S.luc(60); S.at(26.5, 23.9, -78);
        p.eyes = 'closed'; p.closedT = 0.8; g.eyesSession = { start: 0, cost: 0, seen: new Set() }; g.updateReveal();
        S.markReveals(g.reveals);
        S.pin(1, '자각도 게이지: 눈을 감았을 때만 보임', 0.5, 0.9);
    """),
    "sys_eyes_2": ("2초 이후: 반경 20m, 숨은 길이 보임", r"""
        S.luc(60); S.at(26.5, 23.9, -78);
        p.eyes = 'closed'; p.closedT = 2.5; g.eyesSession = { start: 0, cost: 0, seen: new Set() }; g.updateReveal();
        S.markReveals(g.reveals);
    """),
    "sys_afterimage": ("눈을 뜬 뒤 5초 잔상", r"""
        S.luc(60); S.at(26.5, 23.9, -78); S.light();
        p.eyes = 'closed'; p.closedT = 2.5; g.eyesSession = { start: 0, cost: 0, seen: new Set() }; g.updateReveal();
        g.log.ev = () => {}; g.openEyes(false); p.eyes = 'open';
        for (const a of g.afterimages) a.a = 0.8;
        S.mark(1, '잔상: 본 것을 5초 동안 기억', 28.5, 19.5, 0.35);
    """),
    "sys_hide": ("캐비닛 안: 문틈 시야", r"""
        S.luc(55); S.light(); const h = S.hideAt('HIDE_3'); g.enterHide(h); S.step(1.2);
        S.mon(h.cx + Math.cos(h.face) * 1.6, h.cy + Math.sin(h.face) * 1.6, 'search', 'check');
        m.dir = h.face + 1.4;
        S.mark(1, '수색 중인 그것', m.x, m.y, 0.8);
        S.pin(2, '문틈 시야 ±15°', 0.5, 0.06);
        S.pin(3, '숨어 있는 동안 자각도 -0.4/초', 0.16, 0.5);
    """),
    "sys_fail_rewind": ("되감기 (2.5초)", r"""
        S.at(10.5, 16.5, 180); S.luc(20); g.startFail(); S.step(2.0);
    """),
    "sys_fail_wake": ("체크포인트에서 깨어남", r"""
        S.at(10.5, 16.5, 0); S.luc(20); g.startFail(); S.step(3.8); g.fail.t = 0.7; p.dir = -40 * Math.PI / 180;
        S.pin(1, '체크포인트 · 자각도 40 · 3초 보호', 0.2, 0.3);
    """),
    "sys_shift_a": ("변동 구역 S2: 변형 A", r"""
        g.world.variant.S2 = 'S2_A'; g.world.build();
        S.map(23, 20, 37, 30, 'S2', [['아이 방 A', 26, 23], ['아이 방 B (열쇠 2)', 32, 26]]);
    """),
    "sys_shift_b": ("같은 자리, 변형 B", r"""
        g.world.variant.S2 = 'S2_B'; g.world.build();
        S.map(23, 20, 37, 30, 'S2', [['아이 방 A', 26, 23], ['아이 방 B (열쇠 2)', 32, 26]]);
    """),
    "sys_stage3": ("붕괴 직전: 붉은 빛", r"""
        g.stage = 3; S.at(10.5, 16.5, 0); S.light(); S.luc(60);
        S.pin(1, '붉은 빛 = 붕괴 직전 (배터리 ×1.5, 스태미나 회복 ×0.7)', 0.12, 0.12);
    """),
    "sys_final": ("각성 시도", r"""
        S.luc(55); S.at(21.5, 4.5, 0); S.light(); S.walk('MOVE_RUN', 1.6); g.stage = 3;
        g.final = { t: 3, spawned: true };
        S.mon(25.0, 4.8, 'chase', 'run');
        S.hint('final', '집까지 달려라 — 숨을 곳은 없다');
        S.mark(1, '출구 뒤 20m에서 나타나 추격', 25.0, 4.8, 0.8);
    """),
    # ── 컨텐츠 ──
    "con_title": ("타이틀", "TITLE"),
    "con_home": ("집: 시작", r"""
        S.at(3.5, 23.5, -45); S.luc(60);
        S.hint('start', '꿈속의 집이다. 주변을 둘러보자 — 바닥에 무언가 있다');
        S.mark(1, '쪽지 1', 5.5, 21.5);
    """),
    "con_note": ("쪽지 1", r"""
        S.at(4.6, 22.0, -45); S.luc(60); g.openNote('NOTE_1');
    """),
    "con_flashlight": ("손전등 줍기", r"""
        S.at(3.3, 23.4, 150, -30); S.luc(60);
        S.mark(1, '손전등', 2.5, 24.5);
    """),
    "con_office": ("빈 사무실: 열쇠 1", r"""
        S.at(18.6, 17.7, 45, -14); S.light(); S.luc(60);
        S.mark(1, '열쇠 1', 20.5, 19.5);
    """),
    "con_kidsroom": ("아이 방 A: 쪽지 2", r"""
        S.at(25.4, 24.4, -50, -8); S.light(); S.luc(60);
        S.mark(1, '쪽지 2', 27.5, 22.5);
    """),
    "con_deadend": ("아이 방 B (막다른 방): 열쇠 2", r"""
        S.at(31.4, 26.4, -12, -12); S.light(); S.luc(60);
        S.mark(1, '열쇠 2', 33.5, 25.5);
    """),
    "con_locked": ("잠긴 문 B", r"""
        S.at(31.5, 13.8, -90); S.light(); S.luc(60);
        g.msg('잠겨 있다 — 다른 열쇠가 필요하다', 99);
        S.hint('locked', '아직 가 보지 않은 길이 있다. [Q]로 눈을 감으면 열쇠가 주황빛으로 보인다');
    """),
    "con_playground": ("놀이터", r"""
        S.at(24.5, 6.5, -25); S.light(); S.luc(60);
        S.mark(1, '열쇠 3', 33.5, 2.5);
    """),
    "con_exit": ("출구: 열쇠 구멍 셋", r"""
        S.at(23.0, 3.5, 180); S.light(); S.luc(60);
        S.mark(1, '출구 문', 19.5, 3.5, 0.5);
        g.msg('열쇠 구멍이 세 개 있다 (2/3)', 99);
    """),
    "con_homeback": ("집 뒷문", r"""
        S.at(4.5, 16.8, 90); S.light(); S.walk('MOVE_RUN', 1.6); g.stage = 3; S.luc(40);
        S.mark(1, '집 뒷문 (최종 목표)', 4.5, 20.5);
    """),
    "con_pause": ("일시정지: 목표 확인", r"""
        S.at(7.5, 18.5, 0); S.light(); g.keysHeld.add('KEY_1');
        document.getElementById('objective').textContent = g.objectiveText();
        document.getElementById('pause').classList.remove('hidden');
    """),
    "con_end": ("끝: 설문", r"""
        g.time = 287; g.keysHeld = new Set(['KEY_1', 'KEY_2', 'KEY_3']); g.stats.fails = 1; g.finish('escape');
    """),
}


def font(size):
    return ImageFont.truetype(FONT, size)


def annotate(path, marks):
    """번호 원 + 이름표. n=0이면 번호 없이 이름표만."""
    if not marks:
        return
    im = Image.open(path).convert("RGB")
    d = ImageDraw.Draw(im)
    f = font(19)
    for mk in marks:
        x, y, n, label = mk["x"], mk["y"], mk["n"], mk["label"]
        if not (0 <= x <= W and 0 <= y <= H):
            continue
        text = f"{n}  {label}" if n else label
        tw = d.textlength(text, font=f)
        if mk.get("pin"):                       # 화면 고정 설명: 상자만, 가운데 정렬
            tx, ty = max(6, min(W - tw - 22, x - tw / 2 - 8)), max(6, min(H - 36, y - 15))
        else:                                   # 대상 설명: 점 + 선 + 상자
            d.ellipse([x - 7, y - 7, x + 7, y + 7], outline=(255, 214, 102), width=3)
            tx, ty = x + 16, y - 40
            if tx + tw + 16 > W:
                tx = x - 16 - tw - 16
            ty = max(6, min(H - 36, ty))
            d.line([x, y, tx + (0 if tx > x else tw + 16), ty + 15], fill=(255, 214, 102), width=2)
        d.rounded_rectangle([tx, ty, tx + tw + 16, ty + 31], radius=5, fill=(20, 20, 20), outline=(255, 214, 102), width=2)
        d.text((tx + 8, ty + 4), text, font=f, fill=(255, 240, 200))
    im.save(path)


def combine(name, parts, cols=None):
    """여러 장면을 한 장으로 (위에 제목)."""
    ims = [Image.open(OUT / f"{p}.png").convert("RGB") for p in parts]
    cols = cols or len(ims)
    rows = (len(ims) + cols - 1) // cols
    tw, th = W // 2, H // 2
    cap = 44
    sheet = Image.new("RGB", (cols * tw + (cols - 1) * 8, rows * (th + cap) + (rows - 1) * 8), (14, 14, 14))
    d = ImageDraw.Draw(sheet)
    for i, (p, im) in enumerate(zip(parts, ims)):
        c, r = i % cols, i // cols
        x, y = c * (tw + 8), r * (th + cap + 8)
        d.text((x + 10, y + 8), SCENES[p][0], font=font(22), fill=(232, 220, 184))
        im.thumbnail((tw, th), Image.LANCZOS)
        sheet.paste(im, (x + (tw - im.width) // 2, y + cap + (th - im.height) // 2))
    sheet.save(OUT / f"{name}.png")
    print("  →", name)


COMBOS = {
    "sys_bands": ["sys_band_clear", "sys_band_hazy", "sys_band_consumed"],
    "sys_detect": ["sys_detect_investigate", "sys_detect_chase"],
    "sys_eyes": ["sys_eyes_1", "sys_eyes_2"],
    "sys_fail": ["sys_fail_rewind", "sys_fail_wake"],
    "sys_shift": ["sys_shift_a", "sys_shift_b"],
}


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    h = functools.partial(Quiet, directory=str(ROOT))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    want = sys.argv[1:]
    OUT.mkdir(exist_ok=True)
    srv = serve()
    url = f"http://127.0.0.1:{srv.server_address[1]}/prototype/web/"
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel="chrome")
        page = br.new_page(viewport={"width": W, "height": H})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for name, (title, code) in SCENES.items():
            if want and not any(w in name for w in want):
                continue
            page.goto(url)
            page.wait_for_function("window.game && game.renderer")
            if code != "TITLE":
                page.evaluate("() => {" + PRELUDE + code + "\nS.done(); }")
            page.wait_for_timeout(250)
            path = OUT / f"{name}.png"
            png = page.evaluate("window.__png || null")
            if png:
                path.write_bytes(base64.b64decode(png.split(",", 1)[1]))
            else:
                page.screenshot(path=str(path))
                annotate(path, page.evaluate("window.__marks || []"))
            print(name, "-", title)
        br.close()
    srv.shutdown()
    for name, parts in COMBOS.items():
        if all((OUT / f"{p}.png").exists() for p in parts):
            combine(name, parts, cols=3 if len(parts) == 3 else 2)
    if errors:
        print("페이지 오류:", *errors, sep="\n  ")
        sys.exit(1)


if __name__ == "__main__":
    main()
