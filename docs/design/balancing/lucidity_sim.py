"""자각도 경제 시뮬레이터 (4단계 밸런싱)

플레이어 유형별로 5분 웹 슬라이스를 한 판 돌려 자각도 흐름을 계산한다.
실행: python lucidity_sim.py [v1|v2]   → 결과 표 출력 + images/lucidity_<버전>.png 저장
"""
import sys
from pathlib import Path

# ── 수치 세트 ─────────────────────────────────────────────
PARAMS = {
    # v1: 3단계 기획서의 가안 그대로
    "v1": dict(
        MAX=100, START=60, RESTART=50, FLOOR=10,
        GAIN_NOTE=15, GAIN_KEY=10, GAIN_DOOR=10,
        DRAIN_IDLE=0.2, DRAIN_HIDE=0.6, DRAIN_EYES=2.0, EYES_ENTRY=3, HIT=35,
        CLEAR_MIN=70, HAZY_MIN=30, HYST=3, CLEAR_EYES_MUL=0.75,
        STALL=[(0, 1.0), (90, 0.6), (180, 0.3)],
    ),
}
# v2: v1 결과를 보고 조정 (04_밸런싱.md 3절)
PARAMS["v2"] = dict(PARAMS["v1"], DRAIN_IDLE=0.1, DRAIN_HIDE=0.4, RESTART=40)

# ── 5분 슬라이스 가정 (레벨 기획 전 임시) ─────────────────────
# 쪽지 4, 열쇠 3, 잠긴 문 2, 출구 1. 진행 이벤트 시각(초)은 평균형 기준.
BASE_PROGRESS = [
    (30, "note"), (75, "key"), (90, "door"), (120, "note"), (150, "key"),
    (165, "door"), (195, "note"), (225, "key"), (240, "note"), (255, "exit"),
]
BASE_END = 300


def archetype(name):
    """플레이어 유형별 행동 시간표: 진행, 눈 감기(시작, 길이), 숨기(시작, 길이), 피격 시각."""
    if name == "평균형":
        return dict(scale=1.0, stall_after=None,
                    eyes=[(50, 8), (135, 8), (205, 8), (232, 6)],
                    hides=[(100, 8), (180, 8)], hits=[210])
    if name == "신중형":
        return dict(scale=1.2, stall_after=None,
                    eyes=[(40, 6), (100, 6), (160, 6), (230, 6), (275, 6)],
                    hides=[(70, 12), (130, 12), (200, 12), (250, 12)], hits=[])
    if name == "무모형":
        return dict(scale=0.85, stall_after=None,
                    eyes=[(25, 10), (60, 10), (100, 10), (140, 10), (170, 10), (195, 10)],
                    hides=[(120, 5)], hits=[90, 150, 200])
    if name == "막힌형":
        # 열쇠 1 이후 200초 동안 다음 단서를 못 찾음
        return dict(scale=1.0, stall_after=(75, 200),
                    eyes=[(120, 8), (200, 8), (260, 10), (300, 10), (380, 8), (430, 8)],
                    hides=[(150, 10), (340, 8)], hits=[400])
    raise ValueError(name)


def timeline(a):
    prog, end = [], BASE_END * a["scale"]
    for t, kind in BASE_PROGRESS:
        t = t * a["scale"]
        if a["stall_after"] and t > a["stall_after"][0]:
            t += a["stall_after"][1]
        prog.append((t, kind))
    if a["stall_after"]:
        end += a["stall_after"][1]
    return prog, end


def run(p, name, dt=0.5):
    a = archetype(name)
    prog, end = timeline(a)
    final_start = next(t for t, k in prog if k == "exit")
    luc, band, last_progress = p["START"], "흐림", 0.0
    eyes_end, hide_end = -1, -1
    eyes_q, hide_q, hit_q = sorted(a["eyes"]), sorted(a["hides"]), sorted(a["hits"])
    prog_q = list(prog)
    log = dict(t=[], luc=[], band_time={"명료": 0, "흐림": 0, "잠식": 0},
               floor_time=0, fails=0, eyes_used=0.0, eyes_forced=0, eyes_cost=0.0, min_luc=luc)
    t = 0.0
    while t <= end:
        # 1) 증가 (진행 이벤트)
        while prog_q and prog_q[0][0] <= t:
            _, kind = prog_q.pop(0)
            luc = min(p["MAX"], luc + {"note": p["GAIN_NOTE"], "key": p["GAIN_KEY"],
                                       "door": p["GAIN_DOOR"], "exit": 0}[kind])
            last_progress = t
        stall = t - last_progress
        stall_mul = [m for s, m in p["STALL"] if stall >= s][-1]
        in_final = t >= final_start

        # 눈 감기·숨기 시작
        if eyes_q and eyes_q[0][0] <= t:
            s, d = eyes_q.pop(0)
            if not in_final and luc >= p["FLOOR"] + 5:
                eyes_end = t + d
                luc = max(p["FLOOR"], luc - p["EYES_ENTRY"])
                log["eyes_cost"] += p["EYES_ENTRY"]
        if hide_q and hide_q[0][0] <= t:
            s, d = hide_q.pop(0)
            if not in_final:
                hide_end = t + d
        eyes_on, hide_on = t < eyes_end, t < hide_end

        # 2) 지속 감소 (하한선에서 멈춤)
        drain = p["DRAIN_IDLE"] + (p["DRAIN_HIDE"] if hide_on else 0)
        if eyes_on:
            e = p["DRAIN_EYES"] * (p["CLEAR_EYES_MUL"] if band == "명료" else 1.0) * stall_mul
            drain += e
            log["eyes_cost"] += e * dt
            log["eyes_used"] += dt
        if luc > p["FLOOR"]:
            luc = max(p["FLOOR"], luc - drain * dt)
        if luc <= p["FLOOR"]:
            log["floor_time"] += dt
            if eyes_on:
                eyes_end, log["eyes_forced"] = t, log["eyes_forced"] + 1

        # 3) 몬스터 공격 (0까지 가능)
        while hit_q and hit_q[0] <= t:
            hit_q.pop(0)
            luc -= p["HIT"]
            if luc <= 0:
                log["fails"] += 1
                luc = p["RESTART"]

        # 4) 구간 판정 (경계 떨림 방지)
        h = p["HYST"]
        if band == "흐림":
            band = "명료" if luc >= p["CLEAR_MIN"] + h else "잠식" if luc <= p["HAZY_MIN"] - 1 else band
        elif band == "명료" and luc <= p["CLEAR_MIN"] - 1:
            band = "흐림"
        elif band == "잠식" and luc >= p["HAZY_MIN"] + h:
            band = "흐림"
        log["band_time"][band] += dt
        log["min_luc"] = min(log["min_luc"], luc)
        log["t"].append(t)
        log["luc"].append(luc)
        t += dt
    log["end"], log["final_luc"] = end, luc
    return log


def report(version):
    p = PARAMS[version]
    names = ["신중형", "평균형", "무모형", "막힌형"]
    logs = {n: run(p, n) for n in names}
    print(f"== {version} ==")
    print("유형 | 플레이 | 최저 | 끝 | 명료% | 흐림% | 잠식% | 하한선(초) | 실패 | 눈감기(초) | 강제해제 | 눈감기 비용")
    for n, g in logs.items():
        tot = sum(g["band_time"].values())
        pct = {k: round(100 * v / tot) for k, v in g["band_time"].items()}
        print(f"{n} | {g['end']:.0f}s | {g['min_luc']:.0f} | {g['final_luc']:.0f} | {pct['명료']} | {pct['흐림']} | "
              f"{pct['잠식']} | {g['floor_time']:.0f} | {g['fails']} | {g['eyes_used']:.0f} | {g['eyes_forced']} | {g['eyes_cost']:.0f}")
    plot(version, p, logs)


def plot(version, p, logs):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams["font.family"] = "Malgun Gothic"
    plt.rcParams["axes.unicode_minus"] = False
    fig, ax = plt.subplots(figsize=(10, 4.8))
    ax.axhspan(p["CLEAR_MIN"], p["MAX"], color="#dfe9f5", zorder=0)
    ax.axhspan(0, p["HAZY_MIN"], color="#f5dfdf", zorder=0)
    ax.axhline(p["FLOOR"], color="#999", ls="--", lw=1)
    ax.text(2, p["CLEAR_MIN"] + 2, "명료", color="#4a6a90")
    ax.text(2, p["HAZY_MIN"] - 6, "잠식", color="#904a4a")
    ax.text(2, p["FLOOR"] + 1, "하한선", color="#777", fontsize=8)
    colors = {"신중형": "#2b8a3e", "평균형": "#1c5d99", "무모형": "#c92a2a", "막힌형": "#e67700"}
    for n, g in logs.items():
        ax.plot(g["t"], g["luc"], label=n, color=colors[n], lw=1.8)
    ax.set_xlabel("시간 (초)")
    ax.set_ylabel("자각도")
    ax.set_ylim(0, 100)
    ax.set_title(f"자각도 흐름 시뮬레이션 ({version})")
    ax.legend(loc="upper right", ncol=4, frameon=False)
    ax.spines[["top", "right"]].set_visible(False)
    out = Path(__file__).resolve().parent.parent / "images" / f"lucidity_{version}.png"
    out.parent.mkdir(exist_ok=True)
    fig.tight_layout()
    fig.savefig(out, dpi=150)
    print("saved", out)


if __name__ == "__main__":
    report(sys.argv[1] if len(sys.argv) > 1 else "v1")
