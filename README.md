# WEBLOX 듀얼

브라우저에서 실행하는 1대1 1인칭 슈팅 게임. 서버는 Colyseus 0.18, 화면은 Three.js를 사용한다.

## 맵

두 진영이 180도 회전 대칭인 2층 맵이다.

- **1층:** 가운데 건물을 통과하는 교차 통로와 양옆 길까지 세 갈래로 이어진다.
- **2층:** 가운데 옥상, 다리 두 개, 양쪽 발코니가 이어진다. 가운데 계단과 진영 쪽 계단으로 올라간다.

## 실행

```bash
npm install
npm run dev
```

`http://localhost:5173`을 열고 방을 만든 뒤, 초대 링크를 다른 창에서 열면 시작한다.

혼자 할 때는 첫 화면의 "AI와 대결"에서 난이도를 고른다. AI 대결은 Esc로 메뉴를 열면 멈춘다.

같은 공유기에 있는 다른 컴퓨터와 하려면 빌드한 뒤 `http://<이 컴퓨터의 IP>:2567`로 접속한다.

```bash
npm run build
npm start
```

## 검사

| 명령 | 내용 |
| --- | --- |
| `npm run typecheck` | 타입 검사 |
| `npm test` | 이동, 전투, 경기 규칙, 서버 방 테스트 |
| `npm run test:e2e` | Chrome 창 2개로 한 경기를 끝까지 진행 (약 1분, Chrome 필요) |
| `npm run test:e2e:bot` | Chrome에서 AI 대결 시작, 일시 정지, 한 라운드 진행 |

## 구조

- `src/shared`: 서버와 클라이언트가 함께 쓰는 규칙. 이동, 충돌, 무기, 맵, 경기 진행.
- `src/server`: Colyseus 방. 입력을 검증하고 명중과 승패를 판정한다.
- `src/server/bot`: AI 상대. 사람과 같은 입력만 만들어 내므로 이동, 탄약, 재장전 규칙이 똑같이 적용된다.
- `src/client`: 조작, 소리, 화면 정보. 자기 이동만 미리 계산하고 판정은 서버에 맡긴다.
- `src/client/three`: Three.js를 쓰는 유일한 폴더. `src/client/view.ts`의 `GameView`를 구현한다. 모델과 그림은 모두 코드로 만든다.
  - `toon.ts`, `InkBatch.ts`: 네 단계 음영과 잉크 외곽선. 같은 재질은 한 번에 그리도록 합친다.
  - `arenaLook.ts`, `scenery.ts`, `sky.ts`: 맵, 주변 도시, 하늘
  - `Avatar.ts`, `weapons.ts`, `hands.ts`: 상대 캐릭터, 무기, 손

다른 렌더링 엔진으로 바꾸려면 `GameView`를 구현하는 클래스를 새로 만들고 `main.ts`에서 교체한다.
이 경계는 `test/boundaries.test.ts`가 검사한다.

`src/shared/player.ts`의 `stepPlayer`는 서버와 클라이언트에서 똑같은 결과를 내야 한다.
인자로 받지 않은 값(시간, 난수, 전역 상태)을 읽으면 화면이 떨리기 시작한다.

조정할 값은 `constants.ts`(이동, 라운드), `weapons.ts`(무기), `arena.ts`(맵), `src/server/bot/skills.ts`(AI 난이도)에 있다.
