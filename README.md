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

## 계정과 순위

이름을 정하고 시작하면 계정이 만들어지고, 계정을 여는 키가 브라우저(`localStorage`의 `weblox.account`)에 저장된다.
브라우저 데이터를 지우거나 기기를 바꾸면 그 계정은 다시 열 수 없다. 이름은 겹칠 수 있으며 뒤의 `#` 표시로 구분한다.

- 2인 대전만 순위에 반영한다. 시작 점수는 1000점이고 Elo 방식(K=32)으로 주고받는다.
- 첫 라운드가 시작된 뒤에 나가면 패배로 기록한다. 끊긴 연결은 20초 동안 기다린다.
- 같은 브라우저의 탭 두 개는 같은 계정이므로 반영하지 않는다. 혼자 시험하려면 한쪽을 시크릿 창으로 연다.

전적은 `data/weblox.sqlite`에 저장한다. 위치는 환경 변수 `WEBLOX_DB`로 바꾼다.
Node에 내장된 SQLite를 쓰므로 따로 설치할 것이 없고 Node 22.13 이상이 필요하다.
실행 중에는 최근 기록이 `-wal` 파일에 있을 수 있으므로, 백업할 때는 서버를 끄고 `data` 폴더를 통째로 복사한다.

## 검사

| 명령 | 내용 |
| --- | --- |
| `npm run typecheck` | 타입 검사 |
| `npm test` | 이동, 전투, 경기 규칙, 서버 방 테스트 |
| `npm run test:e2e` | Chrome 창 2개로 한 경기를 끝까지 진행 (약 1분, Chrome 필요) |
| `npm run test:e2e:bot` | Chrome에서 AI 대결 시작, 일시 정지, 한 라운드 진행 |
| `npm run test:e2e:leave` | 대기 중, 경기 중, 경기 후, AI 대결에서 나가기와 빈 방 정리 확인 |
| `npm run test:e2e:ranking` | Chrome에서 계정 두 개로 대전하고 점수와 순위표 확인 |

## 구조

- `src/shared`: 서버와 클라이언트가 함께 쓰는 규칙. 이동, 충돌, 무기, 맵, 경기 진행.
- `src/server`: Colyseus 방. 입력을 검증하고 명중과 승패를 판정한다.
- `src/server/bot`: AI 상대. 사람과 같은 입력만 만들어 내므로 이동, 탄약, 재장전 규칙이 똑같이 적용된다.
- `src/server/accounts`: 계정, 점수, 순위. 다른 로그인 방식은 `identities` 표에 종류를 추가해 같은 계정에 연결한다.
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
