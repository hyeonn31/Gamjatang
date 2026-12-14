"""데이터 테이블 빌드 (4-3)

tables/*.csv 를 읽어 ① 형식과 참조를 검사하고 ② 기획서의 설계 규칙을 검사한 뒤
③ 웹 프로토타입이 읽을 balance.json 을 만든다. 규칙이 하나라도 깨지면 JSON을 만들지 않는다.

실행: python build.py
"""
import csv
import json
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
TABLES = HERE / "tables"
OUT = HERE / "balance.json"

# 표마다 행을 구분하는 키 (없으면 순서 있는 목록)
ROW_KEY = {
    "lucidity_band": "BandID", "lucidity_event": "EventID", "player_move": "MoveID",
    "noise_source": "NoiseID", "exposure": "ExposureID", "monster_perception": "MonsterID",
    "monster_behavior": "MonsterID", "reveal_type": "RevealType", "hide_spot_type": "HideTypeID",
    "instability_stage": "StageID",
}
TEXT_COLS = {"Type", "Trigger", "PostFX", "Color", "SignalFx", "NoiseID", "Group", "Key", "Unit", "Source", "Note"}


def parse(v, col):
    if col in TEXT_COLS or col in ROW_KEY.values():
        return v
    if v in ("true", "false"):
        return v == "true"
    if col == "RevealTypes":
        return v.split("|")
    if v == "":
        return None
    try:
        return int(v)
    except ValueError:
        return float(v)


def load():
    data, errors = {}, []
    for path in sorted(TABLES.glob("*.csv")):
        with open(path, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
        name = path.stem
        parsed = []
        for i, r in enumerate(rows, start=2):
            try:
                parsed.append({k: parse(v, k) for k, v in r.items()})
            except ValueError:
                errors.append(f"{name}.csv {i}행: 숫자가 아닌 값 {r}")
        key = ROW_KEY.get(name)
        if key:
            ids = [r[key] for r in parsed]
            dup = {x for x in ids if ids.count(x) > 1}
            if dup:
                errors.append(f"{name}.csv: 중복 ID {dup}")
            data[name] = {r[key]: r for r in parsed}
        else:
            data[name] = parsed
    cfg = {}
    for r in data.pop("config"):
        cfg.setdefault(r["Group"], {})[r["Key"]] = parse(str(r["Value"]), "Value")
    return cfg, data, errors


def rules(cfg, t):
    """기획서에서 정한 규칙. (이름, 통과 여부, 근거)"""
    L, S = cfg["lucidity"], t["lucidity_event"]
    mb = t["monster_behavior"]["MON_DEFAULT"]
    mv = t["player_move"]
    noise = t["noise_source"]
    bands = sorted(t["lucidity_band"].values(), key=lambda b: b["Min"])
    stall = t["stall_discount"]
    inst = sorted(t["instability_stage"].values(), key=lambda s: s["KeysRequired"])
    assist = t["fail_assist"]
    lw = t["look_within_stage"]
    yield ("참조: 이동의 NoiseID가 소리 표에 있음",
           all(m["NoiseID"] in noise for m in mv.values()), "03-2")
    yield ("참조: 숨을 곳의 NoiseID가 소리 표에 있음",
           all(h["NoiseID"] in noise for h in t["hide_spot_type"].values()), "03-5")
    yield ("참조: 눈 감기 단계의 RevealTypes가 표에 있음",
           all(x in t["reveal_type"] for s in lw for x in s["RevealTypes"]), "03-4")
    yield ("재시작 값 < 시작 값 (실패가 충전이 되지 않게)", L["restart"] < L["start"], "04 4-1 P4")
    yield ("연속 실패 보정 후에도 재시작 값 ≤ 시작 값",
           all(a["RestartLucidity"] <= L["start"] for a in assist), "04 4-1")
    yield ("시작 값에서 눈 감기 사용 가능",
           L["start"] >= L["floor"] + cfg["look_within"]["min_above_floor"], "03-4 2-2")
    yield ("몬스터 공격만 하한선을 무시",
           all(e["IgnoreFloor"] == (k == "HIT_MONSTER") for k, e in S.items()), "03-1 2-3")
    yield ("구간이 1~최대를 빈틈없이 덮음",
           bands[0]["Min"] == 1 and bands[-1]["Max"] == L["max"]
           and all(a["Max"] + 1 == b["Min"] for a, b in zip(bands, bands[1:])), "03-1 2-4")
    yield ("공격 후 경직 > 플레이어 무적 (연속 피격 방지)",
           mb["RecoverSec"] > L["hit_invincible_sec"], "03-3 공격")
    yield ("속도: 눈 감고 < 웅크리기 < 걷기 < 몬스터 추적 < 달리기",
           mv["MOVE_EYES"]["Speed"] < mv["MOVE_CROUCH"]["Speed"] < mv["MOVE_WALK"]["Speed"]
           < mb["ChaseSpeed"] < mv["MOVE_RUN"]["Speed"], "03-3 속도 설계")
    yield ("소리: 웅크리기 < 걷기 < 달리기",
           noise["SND_CROUCH"]["Radius"] < noise["SND_WALK"]["Radius"] < noise["SND_RUN"]["Radius"], "04 4-2")
    yield ("추적 종료 경계도가 의심과 발견 사이",
           cfg["detection"]["suspect_alert"] < mb["ChaseExitAlert"] < cfg["detection"]["detect_alert"], "03-3 추적")
    yield ("숨소리 경고가 발견 기준보다 먼저",
           cfg["hide"]["warn_after_sec"] < cfg["hide"]["found_after_sec"], "03-5 2-4")
    yield ("정체 할인: 오래 막힐수록 같거나 더 쌈",
           all(a["StallSecMin"] < b["StallSecMin"] and a["EyesCostMul"] >= b["EyesCostMul"]
               for a, b in zip(stall, stall[1:])), "03-1 2-5")
    yield ("눈 감기 응시 단계: 시간·반경 증가",
           all(a["StartSec"] < b["StartSec"] and a["Radius"] < b["Radius"] for a, b in zip(lw, lw[1:])), "03-4 2-5")
    yield ("불안정도: 열쇠 0,1,2,3 순서",
           [s["KeysRequired"] for s in inst] == [0, 1, 2, 3], "03-7 2-1")
    yield ("불안정도: 효과는 단계가 올라도 약해지지 않음 (누적)",
           all(a["NoiseRangeMul"] <= b["NoiseRangeMul"] and a["BatteryDrainMul"] <= b["BatteryDrainMul"]
               and a["StaminaRegenMul"] >= b["StaminaRegenMul"] for a, b in zip(inst, inst[1:])), "03-7 2-1")
    yield ("감지 배율 상한 ≥ 1",
           cfg["detection"]["max_range_mul"] >= 1, "03-2")
    yield ("깜빡임 주기 최소 ≤ 최대",
           cfg["instability"]["flicker_interval_min"] <= cfg["instability"]["flicker_interval_max"], "03-7 2-3")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    cfg, tables, errors = load()
    for e in errors:
        print("형식 오류:", e)
    results = list(rules(cfg, tables)) if not errors else []
    failed = [r for r in results if not r[1]]
    for name, ok, src in results:
        print(f"{'✅' if ok else '❌'} {name}  ({src})")
    if errors or failed:
        print(f"\n빌드 중단: 형식 오류 {len(errors)}건, 규칙 위반 {len(failed)}건")
        sys.exit(1)
    out = {"version": date.today().isoformat(), "config": cfg, "tables": tables}
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n규칙 {len(results)}개 통과 → {OUT.name} 생성 (표 {len(tables)}개)")


if __name__ == "__main__":
    main()
