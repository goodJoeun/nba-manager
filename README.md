# NBA MANAGER 1984
마이클 조던이 드래프트된 1984년부터 NBA 구단을 운영하는 농구 팬게임 (개발 중)

고교 판(SLAM-DUNK-MANAGER)의 `claude/nba-fan-game-plan-vww88m` 브랜치에서 갈라져 나왔다. 경기 엔진은 고교 판의 것을 그대로 쓰고, 리그·드래프트·성장 곡선·데이터·화면을 NBA에 맞게 바꿨다. 무엇을 어떤 순서로 만드는지는 [docs/NBA_PLAN.md](docs/NBA_PLAN.md), 한 일과 확인 결과는 [docs/PROGRESS.md](docs/PROGRESS.md).

지금은 3단계(화면)를 하고 있다. 구단을 골라 시즌·플레이오프·드래프트를 치르고 다음 시즌으로 넘어갈 수 있다. 고교 판의 코드와 그림은 3단계에서 지웠다.

## 세계 팩

게임이 시작할 리그(구단, 개막 로스터, 자유계약 선수, 시작 시즌)는 세계 팩이라는 JSON 파일 하나에 들어 있다. 앱에는 가상의 30개 구단으로 된 기본 세계(`worlds/default.pack.json`)가 실려 있고, 팩을 직접 만들거나 남이 만든 팩을 받아 쓸 수 있다.

1. 표지 → **새로 시작** → 세계 고르기에서 기본 세계를 **내보내기**로 파일로 받는다.
2. 파일을 고친다 (`id`와 `title`을 내 것으로 바꾼다).
3. 세계 고르기의 **파일에서 세계 불러오기**로 넣고, 목록에 생긴 세계를 눌러 시작한다.

Steam(PC)은 윈도우의 저장·열기 창을 쓰고(내보내기의 처음 위치는 문서 폴더), 앱(Android, iOS)은 내보낼 때 공유 창이, 불러올 때 파일 고르기 창이 뜬다. 팩 파일은 플랫폼을 가리지 않아서 PC에서 만든 것을 휴대폰에서 불러올 수 있다.

팩은 새 게임을 시작할 때 쓰이고, 하고 있는 세이브는 바뀌지 않는다. Steam·앱별 순서는 [docs/PACK_GUIDE.md](docs/PACK_GUIDE.md), 형식과 필드는 [docs/PACK_FORMAT.md](docs/PACK_FORMAT.md)에 있다.

## 실행

```bash
npm install
npm run dev      # http://localhost:5174 (고교 판 5173과 동시에 띄울 수 있게 포트를 나눴다)
npm run build    # 프로덕션 빌드
npm run typecheck
npm run crests   # public/crests/의 구단 문장 그림 목록 만들기 (그림이 없으면 구단 색으로 그린다)
```

## 구조

- `src/app/` — Next.js(App Router) 진입점과 전역 스타일
- `src/components/` — React 화면
  - `Game.tsx`, `GameLoader.tsx` — 게임 진입점 (화면 고르기, 브라우저에서만 그리기)
  - `screens/` — 화면별 컴포넌트 (`HomeView`, `SquadView`, `StandingsView`, `DraftView`, `OffseasonView`, `TradeView` …, 직접 지휘는 `MatchView`·`MatchBoards`·`ResultView`)
  - `layout/` — 화면 틀 (`Shell`: 머리띠·메뉴, `Tutorial`: 화면 안내, `TouchTips`: 터치 설명, `EventModal`: 감독이 결정할 사건)
  - `court/` — 코트 그림 (`FullCourt`·`choreo`: 직접 지휘의 풀코트 연출, `Court`: 하프 코트)
  - `shared/` — 여러 화면이 함께 쓰는 부품 (`ui.tsx`, `nba.ts`, `crest.tsx`: 구단 문장, `Portrait.tsx`: 선수 얼굴 자리. 사진은 아직 비워 둔다)
- `src/state/` — 화면 상태와 입력. `useGame.ts`가 상태·세이브(`store.ts`, IndexedDB)를 맡고, `news.ts`가 받은 소식을, `live.ts`가 직접 지휘하는 경기의 진행(공격권 하나씩, 알림, 중계)을 맡는다
- `src/game/` — 게임 로직(TypeScript). React나 브라우저에 의존하지 않는다
  - `types.ts`, `rng.ts` — 선수·팀·경기의 공용 타입과 시드 난수
  - `match/` — 경기 한 판: 엔진, 이어 하기용 조작 기록, 경기 평점, 코트 좌표
  - `team/generate.ts` — 포지션별 능력치 모양과 임시 팀 생성 (엔진 확인용)
  - `nba/` — NBA 판 로직
    - `types.ts` — `NbaCareer`, `NbaTeam`, `NbaPlayer`, `ProspectSpec`, `DraftState`
    - `league.ts` — 시즌 진행, 플레이오프, 오프시즌(드래프트·FA·은퇴), 사람 감독과 AI 감독
    - `rules.ts`, `calendar.ts`, `schedule.ts`, `playoffs.ts` — 시대별 규칙, 날짜, 일정, 플레이오프 형식
    - `draft.ts`, `aging.ts`, `contracts.ts`, `trade.ts`, `awards.ts`, `player.ts`, `ball.ts`
    - `pool.ts` — 드래프트 풀: 2026년까지는 실제 역사, 2027년부터는 이 세계가 만든 선수 (시드와 해로 정한다)
    - `people.ts` — 성격, 사기(우리 구단만), 감독이 결정하는 사건 아홉 가지
    - `data/` — 구단(`franchises.ts`), 구단 색(`colors.ts`), 1984-85 개막 로스터, 연도별 드래프트 풀
- `scripts/` — 엔진과 리그만 돌려 보는 Node 스크립트
  - `nba/` — 데이터 만들기와 맞추기 (`build-data.ts`, 실제 역사의 우승·수상 `build-history.ts`, `calibrate-*.ts`)
  - `sim/` — 여러 시즌 돌려 보기 (`nba-seasons.ts`), 임시 팀 경기 (`npm run sim`, `npm run game`)
  - `check/` — 엔진·재생·리그·데이터가 탈 없이 도는지 확인
  - `balance/` — 리그 전체 검수와 밸런스 측정 (`nba-audit.ts` …)
  - `assets/` — 구단 문장 목록(`npm run crests`), 글꼴 줄이기(`npm run font`)

## 확인 스크립트

```bash
node scripts/check/engine-check.ts      # 경기 엔진: 1984-85 구단끼리 전술·전력 차에 따른 경기 내용 (엔진을 고치면 함께 본다)
node scripts/check/replay-check.ts      # 직접 지휘하는 경기를 중간에 저장했다가 이어 해도 같게 흘러가는지
node scripts/check/nba-live-check.ts    # 우리 경기를 모두 직접 지휘해 한 시즌: 경기 꾸리기·이어 하기·결과 넣기, 한 경기에 걸리는 시간
node scripts/check/nba-draft-check.ts   # 드래프트 순서·지명 규칙
node scripts/check/nba-league-check.ts  # 시즌·플레이오프·오프시즌
node scripts/check/nba-offseason-check.ts  # 오프시즌 기록(은퇴·재계약·이적·방출)이 로스터 변화와 빠짐없이 맞는지
node scripts/check/nba-trade-screen-check.ts  # 트레이드 화면의 리그 쪽: 열리는 때, 답·역제안·실행, 역제안을 받는 욕심 많은 감독
node scripts/check/nba-people-check.ts        # 사기와 사건: 빈도·종류, 사기의 분포, 쉬게 함·출전 정지, 시즌이 바뀔 때 지우기
node scripts/check/nba-offer-check.ts         # AI 구단이 먼저 내는 트레이드 제안: 빈도, 규칙·기한, 받기·거절·거둬들이기, 모두 받는 감독
node scripts/check/nba-owner-check.ts         # 구단주: 목표 달성률·신임·해임 빈도, 평가와 결산, 일부러 지는 감독의 해임, 새 구단, 해임 없음
node scripts/check/nba-contract-check.ts      # 계약·FA: 정해 둔 재계약, FA 시장의 규칙과 결과, 가능성의 어림, 저장 뒤 같은 세계, 욕심 많은 감독
node scripts/check/nba-deal-event-check.ts    # 4단계 사건: 연장 요청·트레이드 요구·구단주의 압박의 조건, 합의한 연장, 약속, 시즌 끝 요구 연봉 어림
node scripts/check/nba-talks-check.ts         # 4단계 덧붙임: 재계약의 연봉 협상, 먼저 꺼내는 연장, 시즌 중 영입·방출(남은 연봉), 욕심 많은 감독
node scripts/check/nba-lineup-check.ts        # 선발 지정(교체·자리 바꾸기·부상·휴식·트레이드·코치진에게 맡기기)과 AI 리그의 공 쓰임 분포(네 시대, 실제 구단과)
node scripts/check/nba-records-check.ts       # 기록실과 결산: 실제 역사 자료, 43시즌 끝까지, 수상 합계, 드래프트, 감독 생활, 실제와 견주기 (4분쯤)
node scripts/check/nba-pool-check.ts          # 2027년부터의 생성 선수 풀과 이어서 하기: 풀의 분포, 결산에서 멈춤, 전환기의 별, 2045-46까지 리그의 건강 (10분쯤)
```
