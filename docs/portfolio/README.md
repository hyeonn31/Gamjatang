# 포트폴리오 기획서

웹 프로토타입 화면을 캡처해 만든 요약 기획서 두 권. 세부 근거는 [design](../design/README.md) 문서에 있다.

| 문서 | 내용 |
|---|---|
| [시스템 기획서](시스템_기획서.md) | 자각도, 감지, 몬스터 AI, 눈 감기, 숨기, 실패·재시작, 꿈 불안정도, 데이터 구조, 검증 가설 |
| [컨텐츠 기획서](컨텐츠_기획서.md) | 맵과 진행, 구역, 오브젝트, 쪽지, 몬스터 표현, 화면과 안내, 학습 순서 |

## 그림 다시 찍기

맵, 수치, 렌더링을 고친 뒤 아래를 돌리면 `images/`의 그림이 전부 다시 만들어진다. 이름 일부를 주면 그 장면만 찍는다.

```
python docs/portfolio/capture.py
python docs/portfolio/capture.py sys_eyes
```

필요한 것: Python `playwright`, `Pillow`, 설치된 Chrome.
