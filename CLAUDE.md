# NBA MANAGER 1984

1984년부터 NBA 구단을 운영하는 팬게임. 고교 판(SLAM-DUNK-MANAGER)에서 갈라져 나온 저장소다.

- 작업을 시작하기 전에 [docs/NBA_PLAN.md](docs/NBA_PLAN.md)를 읽는다. 설계, 단계별 작업 목록(15절), 아직 정하지 않은 것(16절)이 모두 거기 있다. 16절의 항목은 사용자에게 묻고 정한다.
- 단계를 끝내면 15절의 체크박스를 채우고, 그 단계의 '끝났다고 보는 기준'을 확인 스크립트로 보인다.
- 고교 판 전용 코드(`career/`, `coach/`, `data/`, 학교 생성)와 그림은 3단계에서 지웠다. 화면(`src/components/`, `src/state/`)은 NBA 판(`src/game/nba/`)을 쓴다. 지운 고교 판 파일은 커밋 `59a5603`에서 꺼내 볼 수 있다.
- 엔진(`src/game/match/`)을 고칠 때는 `scripts/check/engine-check.ts`와 `replay-check.ts`가 그대로 통과해야 한다. 두 스크립트는 3단계부터 NBA 1984-85 구단으로 돈다.
- 이 프로젝트의 저장소는 원격 `origin`(goodJoeun/nba-manager, 비공개)이다. `main`은 `origin/main`을 따라간다.
- 원격 `upstream`은 고교 판 저장소다. 고교 판에서 고친 것을 가져올 때만 쓰고, 거기로 푸시하지 않는다(푸시 주소를 `NO_PUSH`로 막아 두었다).

## 명령

- `npm run typecheck`
- `npm run dev` → http://localhost:5174
- 스크립트는 Node가 TypeScript를 직접 돌린다: `node scripts/check/nba-draft-check.ts`

## 글

- 주석, 문서, 게임 안 문구는 한국어로, 기존 파일의 말투(평서형 '~한다')를 따른다.
