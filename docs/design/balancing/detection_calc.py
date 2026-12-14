"""감지 시간 계산기 (4-2)

감지 모델(03-2) 수식으로 "몇 초 만에 의심(30)·발견(100)에 닿는가"를 계산한다.
실행: python detection_calc.py
"""

NOISE_BASE = 25          # 발걸음당 소리 기본값
SIGHT_RATE = 60          # 시각 초당 기본값
SIGHT_RANGE = 10         # 기본 시야 거리
SUSPECT, DETECT = 30, 100
STAGE_MUL = {"0단계": 1.0, "균열 이후": 1.25, "균열+잠식": 1.5}   # 상한 1.5

# 행동: (소리 반경, 초당 발걸음 수)
# v1(3단계 가안): 웅크리기 1.5m, 걷기 3m → 웅크리기가 의미 없어서 조정 (04_밸런싱.md 5-2)
MOVES = {"웅크리기": (2, 1.5), "걷기": (4, 2.0), "달리기": (12, 2.8), "눈 감고 이동": (1, 1.0)}
# 노출: (노출도, 시야 거리 배율)
EXPOSURE = {"어둠": (0.4, 1.0), "조명": (0.8, 1.3), "손전등": (1.0, 1.6)}


def sound_rate(move, dist, mul=1.0, wall=1.0):
    radius, steps = MOVES[move]
    r = radius * mul
    if dist >= r:
        return 0.0
    return NOISE_BASE * (1 - dist / r) * wall * steps


def sight_rate(exp, dist, mul=1.0):
    e, range_mul = EXPOSURE[exp]
    r = SIGHT_RANGE * range_mul * mul
    if dist >= r:
        return 0.0
    return SIGHT_RATE * (1 - dist / r) * e


def secs(rate, target):
    return float("inf") if rate <= 0 else target / rate


def fmt(x):
    return "—" if x == float("inf") else f"{x:.1f}"


def table_sound(stage):
    mul = STAGE_MUL[stage]
    dists = [2, 4, 6, 8, 10, 12, 14]
    print(f"\n소리만으로 발견까지 (초), {stage} ×{mul}")
    print("| 행동 | " + " | ".join(f"{d}m" for d in dists) + " |")
    print("|---|" + "---|" * len(dists))
    for m in MOVES:
        print(f"| {m} | " + " | ".join(fmt(secs(sound_rate(m, d, mul), DETECT)) for d in dists) + " |")


def table_sight(stage):
    mul = STAGE_MUL[stage]
    dists = [3, 5, 8, 10, 12, 15]
    print(f"\n시야 안에서 발견까지 (초), 멈춰 있을 때, {stage} ×{mul}")
    print("| 노출 | " + " | ".join(f"{d}m" for d in dists) + " |")
    print("|---|" + "---|" * len(dists))
    for x in EXPOSURE:
        print(f"| {x} | " + " | ".join(fmt(secs(sight_rate(x, d, mul), DETECT)) for d in dists) + " |")


def reaction_window():
    """의심(30)에서 발견(100)까지 걸리는 시간 = 플레이어가 대응할 수 있는 시간."""
    print("\n의심 → 발견 사이 대응 시간 (초)")
    print("| 상황 | 의심까지 | 발견까지 | 대응 시간 |")
    print("|---|---|---|---|")
    cases = [
        ("달리기 8m", sound_rate("달리기", 8)),
        ("달리기 8m, 균열 이후", sound_rate("달리기", 8, 1.25)),
        ("달리기 4m", sound_rate("달리기", 4)),
        ("손전등 8m", sight_rate("손전등", 8)),
        ("손전등 12m", sight_rate("손전등", 12)),
        ("조명 6m", sight_rate("조명", 6)),
        ("어둠 5m", sight_rate("어둠", 5)),
        ("손전등 8m + 걷기 2m", sight_rate("손전등", 8) + sound_rate("걷기", 2)),
    ]
    for name, r in cases:
        a, b = secs(r, SUSPECT), secs(r, DETECT)
        print(f"| {name} | {fmt(a)} | {fmt(b)} | {fmt(b - a)} |")


if __name__ == "__main__":
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    for st in STAGE_MUL:
        table_sound(st)
    table_sight("0단계")
    reaction_window()
