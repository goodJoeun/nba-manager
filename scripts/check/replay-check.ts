// 사용법: node scripts/check/replay-check.ts
// 직접 지휘하는 경기를 중간에 저장했다가 이어 해도 똑같이 흘러가는지 확인한다 (엔진의 기록·재생, src/game/match/replay.ts).
// NBA 판 구단들로 경기를 만들고 한쪽에 무작위 조작(교체·전술·작전 타임·교체 방식)을 섞어 진행하다가, 중간 지점에서 조작 기록을 JSON으로 저장한 뒤
// 같은 시드로 새로 만든 경기에 재생해 점수·기록·중계가 같은지, 그 뒤로 끝까지 진행한 결과도 같은지 본다.
// 고교 판의 시즌 진행으로 보던 확인을 3단계에서 NBA 판 구단으로 옮겼다.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, rotationOf } from '../../src/game/nba/league.ts';
import { createGame } from '../../src/game/match/engine.ts';
import { makeRng } from '../../src/game/rng.ts';
import { recording, replay, callsOf } from '../../src/game/match/replay.ts';
import type { Call } from '../../src/game/match/replay.ts';
import type { Game } from '../../src/game/match/engine.ts';
import type { Rng } from '../../src/game/rng.ts';
import type { NbaCareer, NbaTeam } from '../../src/game/nba/types.ts';
import type { EngineTeam } from '../../src/game/types.ts';

const FOCUS = ['balanced', 'inside', 'outside', 'spread'] as const;
const DEFENSE = ['man', 'zone', 'press', 'switch', 'drop'] as const;
const GAMES = 100; // 시드마다

// 감독이 할 법한 조작을 무작위로 한 번 한다
function meddle(game: Game, side: number, rng: Rng) {
  const me = game.view().teams[side];
  const roll = rng.int(0, 5);
  if (roll === 0 && me.bench.length) game.substitute(side, me.court[rng.int(0, 4)].id, me.bench[rng.int(0, me.bench.length - 1)].id);
  else if (roll === 1) game.setTactics(side, { focus: FOCUS[rng.int(0, 3)], pace: rng.int(-1, 1) });
  else if (roll === 2) game.setTactics(side, { defense: DEFENSE[rng.int(0, 4)], keyPlayerId: me.court[rng.int(0, 4)].id });
  else if (roll === 3) game.timeout(side);
  else if (roll === 4) game.setAuto(side, !me.auto);
  else game.setTactics(side, { roles: { [me.court[rng.int(0, 4)].id]: { offense: 'three', defense: 'tight' } } });
}

const snapshot = (game: Game) => {
  const r = game.result();
  return JSON.stringify({ score: r.score, periods: r.periods, box: r.box, log: r.log.length, last: r.log.at(-1), view: game.view() });
};

const engine = (c: NbaCareer, t: NbaTeam): EngineTeam => ({ id: t.id, name: t.id, players: rotationOf(c, t, {}), tactics: t.tactics });

let matches = 0;
let failed = 0;
for (const seed of [3, 11, 27, 58]) {
  const c = createNbaCareer({ seed });
  const ids = Object.keys(c.teams);
  const rng = makeRng(seed * 7919);
  for (let k = 0; k < GAMES; k++) {
    const home = ids[rng.int(0, ids.length - 1)];
    let away = ids[rng.int(0, ids.length - 1)];
    if (away === home) away = ids[(ids.indexOf(home) + 1) % ids.length];
    const side = k % 2;
    const gameSeed = rng.int(0, 2 ** 31 - 1);
    // 저장한 경기는 같은 구단·같은 시드로 다시 만든다
    const make = () => createGame(engine(c, c.teams[home]), engine(c, c.teams[away]), { seed: gameSeed, log: true, manual: side === 0 ? [true, false] : [false, true] });

    const game = recording(make());
    const stopAt = rng.int(5, 150); // 이 공격권 수에서 저장한다
    let steps = 0;
    while (!game.finished && steps < stopAt) {
      if (rng.chance(0.25)) meddle(game, side, rng);
      if (game.step()) steps++;
    }
    const saved = JSON.parse(JSON.stringify(callsOf(game))) as Call[]; // 저장소를 거친 것처럼
    const before = snapshot(game);

    const again = make();
    const ok = replay(again, saved);
    const same = ok && snapshot(again) === before;
    // 이어서 끝까지: 두 경기에 같은 조작을 넣으면 끝도 같아야 한다
    const resumed = recording(again, saved);
    const tail = makeRng(seed + matches);
    const tail2 = makeRng(seed + matches);
    while (!game.finished) { if (tail.chance(0.2)) meddle(game, side, tail); game.step(); }
    while (!resumed.finished) { if (tail2.chance(0.2)) meddle(resumed, side, tail2); resumed.step(); }
    const sameEnd = snapshot(game) === snapshot(resumed) && JSON.stringify(callsOf(game)) === JSON.stringify(callsOf(resumed));

    matches++;
    if (!same || !sameEnd) {
      failed++;
      console.log(`불일치: 시드 ${seed} · ${home} 대 ${away} · 저장 지점 ${steps}공격권 · 재생 ${ok} · 중간 ${same} · 끝 ${sameEnd}`);
    }
  }
}
console.log(`${matches}경기 확인 · 불일치 ${failed}경기`);
if (failed) process.exit(1);
