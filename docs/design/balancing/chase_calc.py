"""추격 계산기 (4-2)

복도 하나를 1차원으로 단순화해서 "이 조건이면 도망칠 수 있는가"를 계산한다.
- 일반 추격: 몬스터는 자극(소리·시야)이 있는 동안 플레이어를 쫓고, 자극이 끊기면
  마지막 자극 위치로 간다. 자극이 6초(여운 3초 + 감소 3초) 없으면 추적이 끝난다.
- 각성 시도: 몬스터가 항상 플레이어 위치를 안다. 출구까지 거리 L을 버티는지 본다.
실행: python chase_calc.py
"""
import sys

RUN, WALK, CROUCH, MON = 5.5, 2.5, 1.2, 4.8
ATTACK = 1.8
RUN_R, WALK_R, CROUCH_R = 12, 4, 2
SIGHT_R = 10              # 손전등 끈 상태
CHASE_END_SEC = 6.0       # 여운 3초 + 100→70 감소 3초
DOOR_DELAY = 1.0          # 몬스터가 문 여는 시간
DOOR_CLOSE_COST = 0.5     # 플레이어가 문 닫는 시간


def stamina_model(max_sec, refill_sec, regen_mul=1.0, lock_pct=0.3):
    return dict(max=max_sec, regen=max_sec / refill_sec * regen_mul, lock=lock_pct * max_sec)


def chase(gap0, st, corner, stage_mul=1.0, stamina0=1.0, dt=0.02):
    """일반 추격. 복도가 corner m마다 꺾인다고 보고, 같은 구간에 있을 때만 시야가 닿는다.

    플레이어 전략 (추적 계산에서 찾은 최선):
      ① 보이거나 달리기 소리 반경(12m) 안이면 달린다 (스태미나가 있으면)
      ② 시야가 끊기고 소리 반경 밖이 되면 '조용히' 모드로 바꾸고, 다시 보이기 전까지 유지한다
         (걷기, 몬스터가 걷기 소리 반경 근처면 웅크리기)
    손전등은 끈 상태(시야 10m)로 가정.
    """
    p, m = gap0, 0.0
    sta, locked = st["max"] * stamina0, False
    last_stim, target, t, quiet = 0.0, p, 0.0, False
    while t < 60:
        gap = p - m
        if gap <= ATTACK:
            return False, t
        seen = int(p // corner) == int(m // corner) and gap < SIGHT_R
        if seen:
            quiet = False
        elif gap > RUN_R * stage_mul:
            quiet = True
        if quiet:
            mode = "crouch" if gap < WALK_R * stage_mul + 1 else "walk"
        else:
            mode = "run" if (not locked and sta > 0) else "walk"
        speed = {"run": RUN, "walk": WALK, "crouch": CROUCH}[mode]
        if mode == "run":
            sta -= dt
            if sta <= 0:
                sta, locked = 0, True
        else:
            sta = min(st["max"], sta + st["regen"] * dt)
            if locked and sta >= st["lock"]:
                locked = False
        p += speed * dt
        radius = {"run": RUN_R, "walk": WALK_R, "crouch": CROUCH_R}[mode] * stage_mul
        heard = gap < radius
        if seen or heard:
            last_stim, target = t, p
        if t - last_stim >= CHASE_END_SEC:
            return True, t
        goal = p if (seen or heard) else target
        if m < goal:
            m = min(goal, m + MON * dt)
        t += dt
    return False, t


def final_chase(length, st, doors, stamina0, gap0=20.0, dt=0.02):
    """각성 시도. 문은 경로에 고르게 있고, 지나가며 닫는다."""
    p, m = gap0, 0.0
    sta, locked = st["max"] * stamina0, False
    door_pos = [gap0 + length * (i + 1) / (doors + 1) for i in range(doors)]
    pending, mon_wait, t = list(door_pos), 0.0, 0.0
    closed = []
    while p < gap0 + length:
        if p - m <= ATTACK:
            return False, p - gap0
        if pending and p >= pending[0]:
            closed.append(pending.pop(0))
            p_wait = DOOR_CLOSE_COST
        else:
            p_wait = 0
        can_run = not locked and sta > 0
        speed = RUN if can_run else WALK
        if can_run:
            sta -= dt
            if sta <= 0:
                sta, locked = 0, True
        else:
            sta = min(st["max"], sta + st["regen"] * dt)
            if locked and sta >= st["lock"]:
                locked = False
        if p_wait:
            t += p_wait
            m += MON * p_wait
        p += speed * dt
        if mon_wait > 0:
            mon_wait -= dt
        else:
            if closed and m >= closed[0]:
                closed.pop(0)
                mon_wait = DOOR_DELAY
            else:
                m += MON * dt
        t += dt
    return True, length


def max_length(st, doors, stamina0):
    lo = 0
    for L in range(10, 301, 5):
        ok, _ = final_chase(L, st, doors, stamina0)
        if ok:
            lo = L
        else:
            break
    return lo


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print("일반 추격: 도망 성공 여부와 걸린 시간 (모퉁이 간격 = 복도가 꺾이는 간격)")
    print("| 스태미나(초) | 출발 간격 | 모퉁이 6m | 모퉁이 10m | 모퉁이 15m | 균열 이후, 모퉁이 10m |")
    print("|---|---|---|---|---|---|")
    for smax in (6, 8, 10, 12):
        st = stamina_model(smax, 12)
        for gap0, label in ((4, "4m (근접 발견)"), (8, "8m (의심→발견)"), (15, "15m (피격 후 경직)")):
            cells = []
            for corner, mul in ((6, 1), (10, 1), (15, 1), (10, 1.25)):
                ok, t = chase(gap0, st, corner, mul)
                cells.append(f"{'✅' if ok else '❌'} {t:.0f}s")
            print(f"| {smax} | {label} | " + " | ".join(cells) + " |")

    print("\n각성 시도: 버틸 수 있는 최대 경로 길이 (m), 붕괴 직전 스태미나 회복 ×0.7")
    print("| 스태미나(초) | 문 | 스태미나 100% | 60% | 30% |")
    print("|---|---|---|---|---|")
    for smax in (8, 10, 12):
        st = stamina_model(smax, 12, regen_mul=0.7)
        for doors in (0, 1, 2):
            row = [max_length(st, doors, s0) for s0 in (1.0, 0.6, 0.3)]
            print(f"| {smax} | {doors} | " + " | ".join(str(x) for x in row) + " |")
