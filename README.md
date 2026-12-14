# The Unwaking Dream

The Backrooms에서 영감을 받아 만든 1인칭 심리 공포 탈출 게임입니다.
깨어나지 않는 꿈속에 갇힌 플레이어가 낯선 공간을 돌아다니며 쪽지로 단서를 모으고, 열쇠를 찾아 탈출하는 이야기예요.

<p align="center">
  <a href="https://www.youtube.com/watch?v=BLQDvuzieEo">
    <img src="https://img.youtube.com/vi/BLQDvuzieEo/maxresdefault.jpg" alt="The Unwaking Dream 트레일러" width="720">
  </a>
  <br>
  <a href="https://www.youtube.com/watch?v=BLQDvuzieEo">트레일러 보기 (YouTube)</a>
</p>

| | |
|---|---|
| 기간 | 2024.10.30 ~ 2024.12.13 (약 6주) |
| 팀 | Team Gamjatang, 3명 |
| 엔진 | Unreal Engine 5.5, Blueprint |
| 장르 | 1인칭 심리 공포, 탈출 |

<br>

## ✋ Part

* 레벨 디자인 및 게임 컨셉 아트 기획
* AI 및 인터랙션 시스템 프로그래밍
* Design and Animation

세부적으로는 몬스터 AI, 쪽지·문 상호작용, UI, 레벨 디자인, 사운드 디자인 기획을 맡았고 각각 아래에 정리했습니다.

<br>

## 1. 몬스터 AI

몬스터는 평소에는 맵을 배회하다가 플레이어를 감지하면 쫓아오고, 가까워지면 공격합니다.
행동을 Behavior Tree의 Task 세 개로 나눠서, 상태가 바뀔 때마다 어떤 행동을 할지 한눈에 보이도록 구성했어요.

- 배회 → 추적 → 공격 흐름을 `BTTask_RoamAround`, `BTTask_ChasePlayer`, `BTTask_AttackPlayer`로 분리
- 플레이어가 내는 소리를 감지해서 추적을 시작하도록 설계
- 몬스터 애니메이션을 Animation Blueprint로 구성하고, 이동 속도에 맞춰 걷기·공격 동작이 자연스럽게 이어지도록 Blend Space 적용
- 몬스터 발소리를 애니메이션 타이밍에 맞춰 재생해서, 보이지 않아도 가까워지는 게 느껴지게 함

<!-- 캡처 추가 예정: docs/images/ai_behavior_tree.png -->

관련 에셋: `Content/AI/` (BP_AI, AI_Controller, BT_AI+, BBD_AI, ABP_AI, BS_Attack, BS_MonsterFoot)

<br>

## 2. 쪽지·문 상호작용

탈출 게임이라 "단서를 읽고 → 열쇠를 찾고 → 문을 연다"는 흐름이 게임의 뼈대예요. 이 흐름에 들어가는 오브젝트를 만들었습니다.

- 쪽지: 줍는 순간 화면에 내용이 뜨고, 쪽지마다 다른 이야기 조각을 보여줌 (12종)
- 잠긴 문·서랍: 맞는 열쇠를 가지고 있을 때만 열리도록 열쇠와 문을 짝지어 관리
- 숨기: 몬스터를 피해 숨을 수 있는 공간과 점프 스케어 연출
- 상호작용 대상이 늘어나도 같은 방식으로 다룰 수 있게 Blueprint Interface로 공통 처리

<!-- 캡처 추가 예정: docs/images/note_pickup.png, docs/images/lock_door.png -->

관련 에셋: `Content/Notes/`, `Content/lockdoor/`, `Content/Drawer/`

<br>

## 3. UI

공포 게임이라 UI가 몰입을 깨지 않는 게 가장 중요했어요. 그래서 화면에 띄우는 정보는 최소로 줄이고, 영상과 음악으로 분위기를 이어가는 쪽으로 만들었습니다.

- 메인 메뉴, 조작키 안내, 로딩 화면, 엔딩 크레딧
- 메뉴와 로딩 화면 배경에 영상을 재생해서 게임 분위기를 미리 보여줌
- 레벨이 바뀔 때 페이드 인·아웃으로 꿈에서 깨는 듯한 전환 연출

관련 에셋: `Content/Main/`, `Content/Ending/`, `Content/NextLevel/`

<br>

## 4. 레벨 디자인

어디서 본 것 같은데 어딘가 어긋난 공간, 즉 리미널 스페이스를 목표로 레벨을 짰어요.
아이 방, 놀이터처럼 익숙한 공간을 낯설게 배치해서 불편한 느낌이 들도록 했습니다.

- 게임 컨셉 아트를 기획하고, 이를 바탕으로 공간 분위기와 색감 방향 결정
- 오프닝 → 1레벨 → 2레벨 → 엔딩으로 이어지는 레벨 흐름 설계
- 쪽지와 열쇠를 어디에 둘지 정해서 플레이어의 이동 동선을 유도
- 카메라에 VHS 노이즈와 렌즈 효과를 넣어 오래된 녹화 영상을 보는 듯한 화면 연출

관련 에셋: `Content/*.umap`, `Content/VHS/`

<br>

## 5. 사운드 디자인 기획

화면보다 소리로 긴장감을 만드는 데 신경을 많이 썼어요.

- 바닥 재질에 따라 플레이어 발소리가 달라지도록 기획
- 몬스터 발소리와 공격음으로 거리감 전달
- 문 여닫는 소리, 열쇠 줍는 소리, TV 소음 같은 환경음 배치
- 메뉴, 로딩, 엔딩 장면마다 다른 배경음악 사용

관련 에셋: `Content/BackgroundMusic/`, `Content/Sound/`, `Content/TV/`

<br>

## 배운 점

- 리미널 스페이스의 공포감은 몬스터보다 공간 연출과 소리에서 더 크게 나온다는 걸 알게 됐어요. VHS 효과를 어떻게 써야 분위기가 사는지도 이때 익혔습니다.
- Behavior Tree로 AI 행동을 Task 단위로 나누니, 행동을 추가하거나 고칠 때 다른 부분을 덜 건드리게 돼서 수정이 쉬웠어요.
- AI 행동 로직과 최적화에서 막힌 부분은 테스트하고 값을 조정하는 과정을 반복하면서 풀었습니다.
- 상호작용 오브젝트가 늘어나면서 공통 Interface의 필요성을 체감했습니다.

<br>

## 프로젝트 상태

2024년 개발 당시 원본 폴더를 잃어버려서, GitHub에 남아 있던 파일로 프로젝트 구조를 다시 정리했습니다(2026.11).
직접 만든 블루프린트, 위젯, 맵 파일은 남아 있지만 외부 마켓에서 받은 일부 소품·재질 에셋이 빠져 있어서 맵이 완전한 모습으로 열리지는 않아요.
실제 플레이 화면은 위 트레일러에서 확인할 수 있습니다.

열어보려면 Git LFS와 Unreal Engine 5.5가 필요해요.

```
git lfs install
git clone https://github.com/hyeonn31/Gamjatang.git
```
