"""웹 슬라이스 레벨 (5단계)

방·복도·오브젝트를 좌표로 정의하고 → 2m 격자로 만들고 → 레벨 규칙과 페이싱을 검사한 뒤
→ 맵 그림(images/level_slice.png)과 프로토타입용 데이터(level_slice.json)를 만든다.

실행: python slice.py          (검사 결과 출력, 통과하면 파일 생성)
"""
import itertools
import json
import sys
from collections import deque
from pathlib import Path

CELL = 2.0          # 격자 한 칸 = 2m
W, H = 40, 30

# ── 방 (x, y, 너비, 높이) 칸 단위 ─────────────────────────────
# 방은 3×3(6m). 한 방의 문은 서로 마주 보는 줄에 두지 않고, 문 밖으로 2칸 뻗은 뒤 꺾는다.
# → 방 3칸 + 문 2칸 = 직선 시야 10m 이하 (LV1)
ROOMS = {
    "HOME": dict(rect=(2, 21, 4, 4), zone="Z0", name="집"),
    "HUB":  dict(rect=(13, 12, 3, 3), zone="Z1", name="갈림길 방"),
    "R1":   dict(rect=(18, 17, 3, 3), zone="Z1", name="빈 사무실"),
    "R2":   dict(rect=(25, 22, 3, 3), zone="Z2", name="아이 방 A"),
    "R3":   dict(rect=(31, 25, 3, 3), zone="Z2", name="아이 방 B"),
    "R4":   dict(rect=(33, 17, 3, 3), zone="Z2", name="아이 방 C"),
    "PG":   dict(rect=(20, 2, 14, 8), zone="Z3", name="놀이터", danger=True),
}

# ── 복도: 꺾이는 점 목록 (칸). 점 사이를 직선으로 판다 ─────────────
CORRIDORS = {
    # Z1 노란 복도: 집 → 갈림길 방
    "C_HOME":   dict(pts=[(6, 22), (7, 22), (7, 18), (10, 18), (10, 16), (14, 16), (14, 15)], zone="Z1"),
    # 변동 구역 S1: 갈림길 방 → 빈 사무실 (기본 / 변형)
    "S1":       dict(variants={
                    "S1_A": [(16, 13), (17, 13), (17, 16), (19, 16)],
                    "S1_B": [(16, 13), (17, 13), (17, 15), (16, 15), (16, 18), (17, 18)],
                }, zone="Z1"),
    # 빈 사무실 → 잠긴 문 A → 아이 방 A
    "C_R1_R2":  dict(pts=[(20, 20), (20, 21), (23, 21), (23, 23), (24, 23)], zone="Z1"),
    # 변동 구역 S2: 아이 방 A → 아이 방 B (막다른 방, 열쇠 2).
    # 열쇠 2를 주우면 왜곡 단계 → S2가 바뀜 → 돌아 나오는 길이 달라져 있다 (03-7 2-3)
    "S2":       dict(variants={
                    "S2_A": [(26, 25), (26, 26), (28, 26), (28, 28), (30, 28), (30, 27)],
                    "S2_B": [(26, 25), (26, 26), (27, 26), (27, 27), (29, 27), (29, 26), (30, 26)],
                }, zone="Z2"),
    # 아이 방 A 동쪽 → 아이 방 C
    "C_R2_R4":  dict(pts=[(28, 22), (29, 22), (29, 21), (32, 21), (32, 19)], zone="Z2"),
    # 아이 방 C → 잠긴 문 B → 놀이터
    "C_R4_PG":  dict(pts=[(33, 16), (33, 15), (32, 15), (32, 12), (31, 12), (31, 10)], zone="Z2"),
    # 숨은 길: 아이 방 A 위쪽 막다른 곳 (배터리). 눈 감기 2단계로 발견
    "HIDDEN_1": dict(pts=[(25, 21), (25, 20), (28, 20), (28, 19)], zone="Z2", hidden=True),
    # 각성 시도 경로: 놀이터 출구 → 집 뒷문
    "C_FINAL":  dict(pts=[(19, 3), (17, 3), (17, 7), (13, 7), (13, 3), (9, 3), (9, 8), (6, 8),
                          (6, 12), (2, 12), (2, 16), (4, 16), (4, 20)], zone="ZF"),
}

# ── 오브젝트 (칸) ───────────────────────────────────────────
START = (3, 23)
OBJECTS = {
    "NOTE_1": ((5, 21), "note", []),
    "FLASHLIGHT": ((2, 24), "item", []),
    "KEY_1": ((20, 19), "key", []),
    "DOOR_A": ((22, 21), "locked_door", ["KEY_1"]),
    "NOTE_2": ((27, 22), "note", ["DOOR_A"]),
    "BATTERY": ((28, 19), "item", ["DOOR_A"]),
    "KEY_2": ((33, 25), "key", ["DOOR_A"]),
    "DOOR_B": ((31, 11), "locked_door", ["KEY_2"]),
    "NOTE_3": ((28, 7), "note", ["DOOR_B"]),
    "KEY_3": ((33, 2), "key", ["DOOR_B"]),
    "NOTE_4": ((25, 3), "note", ["DOOR_B"]),
    "EXIT": ((19, 3), "exit_door", ["KEY_1", "KEY_2", "KEY_3"]),
    "HOME_BACK": ((4, 20), "goal", ["EXIT"]),
}
PROGRESS_ORDER = ["NOTE_1", "KEY_1", "DOOR_A", "NOTE_2", "KEY_2", "DOOR_B", "NOTE_3", "KEY_3", "NOTE_4", "EXIT", "HOME_BACK"]
TARGET_SEC = {"NOTE_1": 30, "KEY_1": 75, "DOOR_A": 90, "NOTE_2": 120, "KEY_2": 150, "DOOR_B": 165,
              "NOTE_3": 195, "KEY_3": 225, "NOTE_4": 240, "EXIT": 255, "HOME_BACK": 300}

INSTABILITY_SHIFT_ZONE = "S2"   # 왜곡 단계에서 우선 바꿀 구역 (LV5, 03-7 2-3)
CHECKPOINTS = {"CP_START": (3, 23), "CP_A": (23, 22), "CP_B": (31, 9), "CP_EXIT": (20, 4)}
CLOSABLE_DOORS = {"D_FINAL": (9, 6)}     # 각성 시도 경로의 닫을 수 있는 문
HIDE_SPOTS = {   # 숨을 곳 앞 칸
    "HIDE_1": (7, 20), "HIDE_2": (12, 16), "HIDE_3": (18, 19), "HIDE_4": (23, 23),
    "HIDE_5": (28, 27), "HIDE_6": (31, 25), "HIDE_10": (35, 17), "HIDE_7": (32, 14), "HIDE_8": (22, 9), "HIDE_9": (33, 9),
}
PATROL = {   # 몬스터 순찰 지점
    "P1": (10, 17), "P2": (14, 13), "P3": (19, 18), "P4": (26, 23), "P5": (32, 27),
    "P6": (34, 19), "P7": (26, 6), "P8": (31, 4),
}

# ── 페이싱 가정 ────────────────────────────────────────────
WALK = 2.5           # m/s
EXPLORE = 2.0        # 처음 가는 길은 최단 경로의 2배를 돈다고 가정
INTERACT = {"note": 8, "key": 2, "locked_door": 2, "exit_door": 2, "goal": 0}
FINAL_RUN = 5.5
STAMINA_SEC = 10     # 4-2 확정값
FINAL_EXTRA = 2.0 + 1.5   # 출구 연출 + 문 닫기
INTRO_SEC = 10       # 깨어나는 연출 + 손전등 줍기


def carve(variant_choice):
    grid = [["#"] * W for _ in range(H)]
    zone = [[None] * W for _ in range(H)]
    for rid, r in ROOMS.items():
        x, y, w, h = r["rect"]
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                grid[yy][xx] = "."
                zone[yy][xx] = rid
    for cid, c in CORRIDORS.items():
        pts = c["variants"][variant_choice[cid]] if "variants" in c else c["pts"]
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            assert x1 == x2 or y1 == y2, f"{cid} 대각선 구간 {(x1, y1)}→{(x2, y2)}"
            for xx in range(min(x1, x2), max(x1, x2) + 1):
                for yy in range(min(y1, y2), max(y1, y2) + 1):
                    if grid[yy][xx] == "#":
                        grid[yy][xx] = "."
                        zone[yy][xx] = cid
    return grid, zone


def walkable(grid, p):
    x, y = p
    return 0 <= x < W and 0 <= y < H and grid[y][x] == "."


def bfs(grid, src, blocked=frozenset(), parents=None):
    dist = {src: 0}
    q = deque([src])
    while q:
        x, y = q.popleft()
        for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if n not in dist and walkable(grid, n) and n not in blocked:
                dist[n] = dist[(x, y)] + 1
                if parents is not None:
                    parents[n] = (x, y)
                q.append(n)
    return dist


def path_to(parents, src, dst):
    out = [dst]
    while out[-1] != src:
        out.append(parents[out[-1]])
    return out[::-1]


def locked_cells(done):
    """아직 열리지 않은 문·숨은 길·집 뒷문은 지나갈 수 없다."""
    cells = set()
    for oid, (pos, kind, _) in OBJECTS.items():
        if kind in ("locked_door", "exit_door") and oid not in done:
            cells.add(pos)
    if "EXIT" not in done:
        cells |= corridor_cells("C_FINAL") - {OBJECTS["EXIT"][0]}
    return cells


def corridor_cells(cid, variant=None):
    c = CORRIDORS[cid]
    pts = c["variants"][variant] if variant else c["pts"]
    out = set()
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        for xx in range(min(x1, x2), max(x1, x2) + 1):
            for yy in range(min(y1, y2), max(y1, y2) + 1):
                out.add((xx, yy))
    return out


def straight_runs(grid, zone, cells_ok):
    """가로·세로로 끊기지 않고 이어진 바닥 칸 수 = 그 방향 시야 길이."""
    runs = []
    for y in range(H):
        x = 0
        while x < W:
            if grid[y][x] == "." and cells_ok((x, y)):
                s = x
                while x < W and grid[y][x] == "." and cells_ok((x, y)):
                    x += 1
                runs.append(((s, y), (x - 1, y), x - s))
            x += 1
    for x in range(W):
        y = 0
        while y < H:
            if grid[y][x] == "." and cells_ok((x, y)):
                s = y
                while y < H and grid[y][x] == "." and cells_ok((x, y)):
                    y += 1
                runs.append(((x, s), (x, y - 1), y - s))
            y += 1
    return runs


def corner_cells(grid):
    """모퉁이: 바닥 이웃이 일직선 두 칸이 아닌 칸 (꺾임·갈림길·방 입구)."""
    out = set()
    for y in range(H):
        for x in range(W):
            if grid[y][x] != ".":
                continue
            n = [(dx, dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if walkable(grid, (x + dx, y + dy))]
            straight = len(n) == 2 and (n[0][0] == -n[1][0] and n[0][1] == -n[1][1])
            if not straight:
                out.add((x, y))
    return out


def check(variant_choice, verbose=True):
    grid, zone = carve(variant_choice)
    res = []

    def ok(name, cond, detail=""):
        res.append((name, cond, detail))

    # 0. 모든 지점이 바닥 위에 있음
    pts = {**{k: v[0] for k, v in OBJECTS.items()}, **CHECKPOINTS, **CLOSABLE_DOORS, **HIDE_SPOTS, **PATROL, "START": START}
    bad = [k for k, p in pts.items() if not walkable(grid, p)]
    ok("모든 오브젝트가 바닥 위", not bad, ", ".join(bad))

    # 1. 진행 순서대로 도달 가능 + 페이싱
    done, pos, t, timeline = set(), START, float(INTRO_SEC), []
    visited = {START}
    after_key2 = []
    hidden = corridor_cells("HIDDEN_1") - {CORRIDORS["HIDDEN_1"]["pts"][0], CORRIDORS["HIDDEN_1"]["pts"][-1]}
    for oid in PROGRESS_ORDER:
        target, kind, req = OBJECTS[oid]
        if not set(req) <= done:
            ok(f"진행 조건 {oid}", False, f"필요 {req}")
            break
        blocked = (locked_cells(done) - {target}) | hidden
        par = {}
        d = bfs(grid, pos, frozenset(blocked), par).get(target)
        if d is None:
            ok(f"도달 가능 {oid}", False, f"{pos}→{target}")
            break
        meters = d * CELL
        path = path_to(par, pos, target)[1:]
        if "KEY_2" in done and "DOOR_B" not in done:
            after_key2 += path
        if oid == "HOME_BACK":
            run = min(meters, FINAL_RUN * STAMINA_SEC)  # 스태미나 10초만큼 달리고 나머지는 걷기
            t += FINAL_EXTRA + run / FINAL_RUN + (meters - run) / WALK
        else:
            # 처음 가는 칸은 탐색 속도(×2), 이미 지나간 칸은 걷기 속도
            new = sum(1 for c in path if c not in visited)
            t += (new * EXPLORE + (len(path) - new)) * CELL / WALK + INTERACT[kind]
        visited |= set(path)
        timeline.append((oid, meters, t))
        done.add(oid)
        pos = target
    else:
        ok("진행 순서대로 모두 도달 가능", True)

    # 2. 페이싱: 목표 시각 ±20초
    # 변형 복도는 실패 재시작 후에만 나온다(03-6) → 목표 시각은 기본 배치에만 적용
    is_base = all(v == list(CORRIDORS[k]["variants"])[0] for k, v in variant_choice.items())
    if is_base:
        off = [(o, round(t_), TARGET_SEC[o]) for o, _, t_ in timeline
               if o != "HOME_BACK" and abs(t_ - TARGET_SEC[o]) > 20]
        ok("페이싱: 각 진행 시각이 목표 ±20초 (기본 배치)", not off, str(off))

    # 2-0. 각성 시도 길이는 4-2(LV4)가 정한다 → 목표 시각 대신 시간 범위로 검사
    if len(timeline) == len(PROGRESS_ORDER):
        esc = timeline[-1][2] - timeline[-2][2]
        ok("각성 시도 20~45초 (4-1 가정 45초 이내)", 20 <= esc <= 45, f"{esc:.0f}초")

    # 2-1. LV5: 왜곡(열쇠 2) 뒤 진행 동선이 이미 지나간 변동 구역을 다시 지난다 (03-7 2-3이 보이려면)
    shift = {c for k in ("S1", "S2") for c in corridor_cells(k, variant_choice[k])}
    back = [c for c in after_key2 if c in shift]
    ok("LV5 열쇠 2 뒤 동선이 지나간 변동 구역을 다시 지남", len(back) >= 3, f"{len(back) * CELL:.0f}m")

    # 3. LV1/LV2: 몬스터 구역의 직선 시야 10m(5칸) 이하. 위험 구간(놀이터)만 예외
    def monster_cell(p):
        z = zone[p[1]][p[0]]
        return z not in ("HOME",) and not (z in ROOMS and ROOMS[z].get("danger")) \
            and not (z in CORRIDORS and CORRIDORS[z]["zone"] == "ZF")
    long_runs = [(a, b, n) for a, b, n in straight_runs(grid, zone, monster_cell) if n > 5]
    ok("LV1 모퉁이 간격 10m 이하 (위험 구간 제외)", not long_runs, str(long_runs[:4]))
    dangers = [r for r in ROOMS.values() if r.get("danger")]
    ok("LV2 긴 직선 위험 구간 1~2곳", 1 <= len(dangers) <= 2, f"{len(dangers)}곳")

    # 4. LV3: 숨을 곳은 모퉁이에서 4m(2칸) 이내
    corners = corner_cells(grid)
    far = []
    for hid, p in HIDE_SPOTS.items():
        dist = bfs(grid, p)
        nearest = min((dist[c] for c in corners if c in dist and c != p), default=99)
        if p not in corners and nearest > 2:
            far.append((hid, nearest * CELL))
    ok("LV3 숨을 곳은 모퉁이 4m 이내", not far, str(far))

    # 5. LV4: 각성 시도 경로 약 90m (80~100), 닫을 수 있는 문 1개
    fin = corridor_cells("C_FINAL")
    g2 = bfs(grid, OBJECTS["EXIT"][0], frozenset(c for c in itertools.product(range(W), range(H))
                                                  if c not in fin and c != OBJECTS["EXIT"][0]))
    route = g2.get(OBJECTS["HOME_BACK"][0], 0) * CELL
    ok("LV4 각성 시도 경로 80~100m", 80 <= route <= 100, f"{route:.0f}m")
    ok("LV4 경로 위 닫을 수 있는 문 1개", sum(1 for p in CLOSABLE_DOORS.values() if p in fin) == 1)

    # 6. 숨기 X9: 순찰 지점은 숨을 곳 앞에서 4m(2칸) 이상
    near = [(pid, hid) for pid, pp in PATROL.items() for hid, hp in HIDE_SPOTS.items()
            if abs(pp[0] - hp[0]) + abs(pp[1] - hp[1]) < 2]
    ok("숨기 X9 순찰 지점이 숨을 곳 바로 앞이 아님", not near, str(near))

    # 7. 몬스터는 집에 들어가지 않음 (안전 구역), 순찰 지점은 집 밖
    ok("순찰 지점이 집 밖", all(zone[p[1]][p[0]] != "HOME" for p in PATROL.values()))

    # 8. 체크포인트는 잠긴 문 바로 뒤 (2칸 이내)
    cp_ok = all(abs(CHECKPOINTS[c][0] - OBJECTS[d][0][0]) + abs(CHECKPOINTS[c][1] - OBJECTS[d][0][1]) <= 2
                for c, d in (("CP_A", "DOOR_A"), ("CP_B", "DOOR_B"), ("CP_EXIT", "EXIT")))
    ok("체크포인트가 잠긴 문·출구 바로 옆", cp_ok)

    if verbose:
        print("\n진행 시각 (가정: 시작 연출 10초, 처음 가는 칸 ×2·지나간 칸 ×1, 걷기 2.5m/s, 쪽지 8초)")
        print("| 오브젝트 | 이전 지점부터 최단 거리 | 예상 시각 | 목표 |")
        print("|---|---|---|---|")
        for o, m, t_ in timeline:
            print(f"| {o} | {m:.0f}m | {int(t_ // 60)}:{int(t_ % 60):02d} | {TARGET_SEC[o] // 60}:{TARGET_SEC[o] % 60:02d} |")
    return grid, zone, res, timeline


def render(grid, zone, variant_choice, out):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Rectangle
    plt.rcParams["font.family"] = "Malgun Gothic"
    zc = {"Z0": "#f3e3c3", "Z1": "#f2eeb0", "Z2": "#d9ecf7", "Z3": "#f6d6d6", "ZF": "#e3d9f2"}
    fig, ax = plt.subplots(figsize=(12, 9))
    for y in range(H):
        for x in range(W):
            if grid[y][x] == "#":
                c = "#3b3b3b"
            else:
                z = zone[y][x]
                zz = ROOMS[z]["zone"] if z in ROOMS else CORRIDORS[z]["zone"]
                c = zc[zz]
                if z in CORRIDORS and CORRIDORS[z].get("hidden"):
                    c = "#b9c7e8"
                if z in ("S1", "S2"):
                    c = "#c9e8c4"
            ax.add_patch(Rectangle((x, y), 1, 1, color=c, lw=0))
    for rid, r in ROOMS.items():
        x, y, w, h = r["rect"]
        inside = r.get("danger")   # 큰 방은 안쪽, 작은 방은 위쪽 벽에 이름
        ax.text(x + w / 2, y + 0.45 if inside else y - 0.45, r["name"], ha="center", va="center",
                fontsize=8, color="#333" if inside else "#eeeeee")

    def mark(p, s, color, size=7, weight="bold"):
        ax.text(p[0] + 0.5, p[1] + 0.55, s, ha="center", va="center", fontsize=size, color=color, weight=weight)
    mark(START, "S", "#000")
    for oid, (p, kind, _) in OBJECTS.items():
        sym = {"note": "N", "key": "K", "locked_door": "L", "exit_door": "E", "goal": "★", "item": "i"}[kind]
        col = {"note": "#7a4b00", "key": "#b8860b", "locked_door": "#8b0000", "exit_door": "#5a189a",
               "goal": "#5a189a", "item": "#1f6f3f"}[kind]
        mark(p, sym + (oid[-1] if kind in ("note", "key") else ""), col)
    for p in HIDE_SPOTS.values():
        mark(p, "H", "#1c5d99")
    for p in PATROL.values():
        ax.add_patch(plt.Circle((p[0] + 0.5, p[1] + 0.5), 0.3, color="#c92a2a", alpha=0.6))
    for p in CHECKPOINTS.values():
        ax.add_patch(Rectangle((p[0] + 0.1, p[1] + 0.1), 0.8, 0.8, fill=False, ec="#2b8a3e", lw=1.5))
    for p in CLOSABLE_DOORS.values():
        mark(p, "D", "#5a189a")
    ax.set_xlim(0, W)
    ax.set_ylim(H, 0)
    ax.set_aspect("equal")
    ax.set_xticks(range(0, W + 1, 5))
    ax.set_yticks(range(0, H + 1, 5))
    ax.tick_params(labelsize=7)
    v = ", ".join(variant_choice.values())
    ax.set_title(f"웹 슬라이스 맵 (1칸 = 2m, 변동 구역 {v})", fontsize=11)
    legend = ("S 시작  N 쪽지  K 열쇠  L 잠긴 문  E 출구  ★ 집 뒷문(탈출)  i 손전등·배터리  "
              "H 숨을 곳  D 닫을 수 있는 문  ● 순찰 지점  □ 체크포인트\n"
              "노랑 Z1 노란 복도 · 하늘 Z2 아이 방 · 분홍 Z3 놀이터(위험 구간) · 보라 각성 시도 경로 · "
              "초록 변동 구역 · 파랑 숨은 길")
    fig.text(0.5, 0.02, legend, ha="center", fontsize=8)
    fig.tight_layout(rect=(0, 0.05, 1, 1))
    fig.savefig(out, dpi=130)
    plt.close(fig)


# 설계 긴장도 (0~5): 기획자가 의도한 곡선. 플레이테스트 긴장도 설문과 비교할 기준선
INTENDED_TENSION = {"START": 0.5, "NOTE_1": 1, "KEY_1": 2, "DOOR_A": 1.5, "NOTE_2": 2, "KEY_2": 3,
                    "DOOR_B": 3, "NOTE_3": 4, "KEY_3": 4.5, "NOTE_4": 3.5, "EXIT": 5, "HOME_BACK": 0.5}
STAGE_AT = {"KEY_1": "INST_1 균열", "KEY_2": "INST_2 왜곡", "KEY_3": "INST_3 붕괴 직전", "EXIT": "각성 시도"}


def render_progress(timeline, out):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams["font.family"] = "Malgun Gothic"
    zone_of = {"NOTE_1": "Z0", "KEY_1": "Z1", "DOOR_A": "Z1", "NOTE_2": "Z2", "KEY_2": "Z2", "DOOR_B": "Z2",
               "NOTE_3": "Z3", "KEY_3": "Z3", "NOTE_4": "Z3", "EXIT": "Z3", "HOME_BACK": "ZF"}
    zc = {"Z0": ("#f3e3c3", "집"), "Z1": ("#f2eeb0", "노란 복도"), "Z2": ("#d9ecf7", "아이 방"),
          "Z3": ("#f6d6d6", "놀이터"), "ZF": ("#e3d9f2", "각성 시도")}
    fig, ax = plt.subplots(figsize=(11, 4.2))
    prev = 0
    for o, _, t in timeline:
        z = zone_of[o]
        ax.axvspan(prev, t, color=zc[z][0], lw=0)
        prev = t
    seen = set()
    prev = 0
    for o, _, t in timeline:
        z = zone_of[o]
        if z not in seen:
            seen.add(z)
            ax.text(prev + 2, 5.35, zc[z][1], fontsize=8, color="#555")
        prev = t
    xs = [0] + [t for _, _, t in timeline]
    ys = [INTENDED_TENSION["START"]] + [INTENDED_TENSION[o] for o, _, _ in timeline]
    ax.plot(xs, ys, color="#c92a2a", marker="o", lw=2, label="설계 긴장도")
    for o, _, t in timeline:
        ax.axvline(TARGET_SEC[o], color="#999", lw=0.6, ls=":")
        ax.text(t, INTENDED_TENSION[o] + 0.2, o.replace("_", " "), fontsize=7, ha="center")
        if o in STAGE_AT:
            ax.text(t, -0.55, STAGE_AT[o], fontsize=7, ha="center", color="#5a189a")
    ax.set_xlim(0, max(xs) + 10)
    ax.set_ylim(-0.8, 5.7)
    ax.set_xticks(range(0, int(max(xs)) + 11, 30))
    ax.set_xticklabels([f"{t // 60}:{t % 60:02d}" for t in range(0, int(max(xs)) + 11, 30)], fontsize=8)
    ax.set_ylabel("긴장도 (0~5)")
    ax.set_title("진행 그래프: 예상 시각(점) · 4-1 가정 시각(점선) · 불안정도 단계(보라)", fontsize=10)
    ax.legend(loc="lower right", fontsize=8)
    fig.tight_layout()
    fig.savefig(out, dpi=130)
    plt.close(fig)


def export(grid, out):
    data = dict(
        cell_m=CELL, width=W, height=H,
        base_grid=["".join(r) for r in grid],
        rooms={k: dict(v) for k, v in ROOMS.items()},
        corridors={k: dict(v) for k, v in CORRIDORS.items()},
        start=START,
        objects={k: dict(pos=v[0], kind=v[1], requires=v[2]) for k, v in OBJECTS.items()},
        progress_order=PROGRESS_ORDER, checkpoints=CHECKPOINTS, closable_doors=CLOSABLE_DOORS,
        hide_spots=HIDE_SPOTS, patrol=PATROL,
        shift_zones={k: list(CORRIDORS[k]["variants"]) for k in ("S1", "S2")},
        instability_shift_zone=INSTABILITY_SHIFT_ZONE,
    )
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    here = Path(__file__).resolve().parent
    combos = [dict(zip(("S1", "S2"), c)) for c in itertools.product(CORRIDORS["S1"]["variants"], CORRIDORS["S2"]["variants"])]
    all_ok = True
    base_m = None
    for i, vc in enumerate(combos):
        grid, zone, res, tl = check(vc, verbose=(i == 0))
        total_m = sum(m for o, m, _ in tl if o != "HOME_BACK")
        base_m = total_m if base_m is None else base_m
        diff = total_m - base_m
        res.append(("변동 구역 변형이 진행 동선을 ±10m 넘게 바꾸지 않음", abs(diff) <= 10, f"{diff:+.0f}m"))
        fails = [r for r in res if not r[1]]
        print(f"\n변동 구역 {vc}: 규칙 {len(res) - len(fails)}/{len(res)} 통과")
        for name, good, detail in res:
            if not good or i == 0 or "변동 구역" in name:
                print(f"  {'✅' if good else '❌'} {name} {detail}")
        all_ok &= not fails
    if all_ok:
        base = combos[0]
        grid, zone, _, tl = check(base, verbose=False)
        img = here.parent / "images" / "level_slice.png"
        render(grid, zone, base, img)
        render_progress(tl, here.parent / "images" / "level_progress.png")
        export(grid, here / "level_slice.json")
        print(f"\n모든 변동 구역 조합 통과 → {img.name}, level_slice.json 생성")
    else:
        sys.exit(1)


if __name__ == "__main__":
    main()
