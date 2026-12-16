// 사용법: node scripts/check/nba-live-check.ts
// 직접 지휘하는 경기(3단계의 마지막 화면)를 화면 없이 확인한다. 화면과 같은 길로 간다: 리그가 우리 구단의 오늘 경기를 꾸리고(league.ts liveGame),
// 경기 진행(state/live.ts)이 한 공격권씩 돌리며 알림을 내고, 끝나면 그 결과를 넣어 하루를 보낸다(playDay의 ctx.played).
//   1) 같은 날 두 번 꾸린 경기가 같다. 커리어를 저장했다 불러와도 같다 (세이브는 IndexedDB의 구조화 복제라 structuredClone으로 흉내 낸다)
//   2) 무작위 조작을 섞어 치르다가 3쿼터에 저장한 조작 기록을 불러온 커리어의 새 경기에 다시 넣으면 그 순간이 같고, 끝까지 넣은 결과도 같다
//   3) 결과를 넣어 보낸 하루에 그 점수가 일정·순위·시리즈·선수 기록에 그대로 들어간다
//   4) 플레이오프의 우리 경기도 AI처럼 로테이션을 PLAYOFF.bench명으로 줄인다
//   5) 우리 경기를 모두 직접 지휘해도 시즌이 드래프트를 지나 다음 시즌까지 간다
// 그리고 한 경기를 '보통'·'빠르게'로 볼 때 걸리는 시간을 코트 연출 그대로 잰다 (docs/NBA_PLAN.md 4.4절: 직접 지휘 한 경기는 5~6분, 길어도 8분).
// 알림으로 멈춘 동안 감독이 생각하는 시간은 넣지 않는다 (멈춘 횟수를 따로 적는다).
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, liveGame, playDay, PLAYOFF, resumeNbaCareer, userManager, userPairing } from '../../src/game/nba/league.ts';
import type { GameSetup, LeagueContext } from '../../src/game/nba/league.ts';
import { createGame } from '../../src/game/match/engine.ts';
import type { Game } from '../../src/game/match/engine.ts';
import { callsOf, recording, replay } from '../../src/game/match/replay.ts';
import type { Call } from '../../src/game/match/replay.ts';
import { makeRng } from '../../src/game/rng.ts';
import type { Rng } from '../../src/game/rng.ts';
import type { NbaCareer } from '../../src/game/nba/types.ts';
import { BREAK_MS, DEFAULT_PREFS, SPEEDS, beginPossession, newMatch, reveal } from '../../src/state/live.ts';

const RUNS: [number, string][] = [[5, 'BOS'], [9, 'LAL'], [13, 'GSW']]; // [시드, 우리 구단]: 우승 후보 둘과 약팀 하나
const RESTORES = 10; // 시즌마다 저장·불러오기를 해 보는 경기 수
const MINUTES = { goal: 6, cap: 8 }; // 계획서 4.4절

const FOCUS = ['balanced', 'inside', 'outside', 'spread'] as const;
const DEFENSE = ['man', 'press', 'switch', 'drop'] as const; // 1984년에는 지역방어가 금지라 화면에서 고를 수 없다

// 감독이 할 법한 조작을 무작위로 한 번 한다 (replay-check.ts와 같다)
function meddle(game: Game, side: number, rng: Rng) {
  const me = game.view().teams[side];
  const roll = rng.int(0, 5);
  if (roll === 0 && me.bench.length) game.substitute(side, me.court[rng.int(0, 4)].id, me.bench[rng.int(0, me.bench.length - 1)].id);
  else if (roll === 1) game.setTactics(side, { focus: FOCUS[rng.int(0, 3)], pace: rng.int(-1, 1) });
  else if (roll === 2) game.setTactics(side, { defense: DEFENSE[rng.int(0, 3)], keyPlayerId: me.court[rng.int(0, 4)].id });
  else if (roll === 3) game.timeout(side);
  else if (roll === 4) game.setAuto(side, !me.auto);
  else game.setTactics(side, { roles: { [me.court[rng.int(0, 4)].id]: { offense: 'three', defense: 'tight' } } });
}

const snapshot = (game: Game) => {
  const r = game.result();
  return JSON.stringify({ score: r.score, periods: r.periods, box: r.box, log: r.log.length, last: r.log.at(-1), view: game.view() });
};

// 화면(useGame.ts matchOf)과 같이 엔진의 경기를 만든다
function engineGame(c: NbaCareer, s: GameSetup) {
  const side = s.home === c.userTeamId ? 0 : 1;
  const raw = createGame(s.teams[0], s.teams[1], { seed: s.seed, log: true, manual: side === 0 ? [true, false] : [false, true], tuning: s.tuning });
  return { raw, side };
}

let fails = 0;
const check = (ok: boolean, label: string, detail = '') => {
  if (ok) return;
  fails++;
  if (fails <= 20) console.log(`  FAIL ${label}${detail ? `: ${detail}` : ''}`);
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fmt = (ms: number) => `${(ms / 60000).toFixed(1)}분`;

const allNormal: number[] = [];
const t0 = performance.now();
for (const [seed, team] of RUNS) {
  const ctx: LeagueContext = { managers: { [team]: userManager } };
  const c = createNbaCareer({ seed, userTeamId: team }, ctx);
  const rng = makeRng(seed * 7919 + 1);
  const start = c.season;
  let games = 0, playoff = 0, restored = 0;
  const normal: number[] = [], fast: number[] = [], pauses: number[] = [], possessions: number[] = [];
  let guard = 0;
  while (c.season === start && !c.finished && guard++ < 1000) {
    const pair = c.phase === 'draft' ? null : userPairing(c);
    if (!pair) { playDay(c, ctx); continue; }
    const label = `${team} ${c.phase} ${c.dayIndex}일 ${pair.home}-${pair.away}`;

    // 1) 같은 날의 경기
    const setup = liveGame(c, ctx)!;
    check(JSON.stringify(setup) === JSON.stringify(liveGame(c, ctx)), '같은 날 두 번 꾸린 경기가 다르다', label);
    check(setup.home === pair.home && setup.away === pair.away && setup.kind === pair.kind, '대진이 다르다', label);
    const saved = structuredClone(c);
    resumeNbaCareer(saved);
    check(JSON.stringify(setup) === JSON.stringify(liveGame(saved, ctx)), '불러온 커리어의 경기가 다르다', label);
    // 4) 플레이오프 로테이션
    if (pair.kind !== 'regular') {
      playoff++;
      check(setup.teams.every((t) => t.players.length <= PLAYOFF.bench), '플레이오프 로테이션을 줄이지 않았다', `${label} ${setup.teams.map((t) => t.players.length).join('/')}`);
      check(!!setup.tuning, '플레이오프 조정 계수가 없다', label);
    }

    // 경기: 화면처럼 경기 진행(live.ts)으로 한 공격권씩. 교체는 기본(AI 코치)으로 시작하고 조작을 섞는다
    const { raw, side } = engineGame(c, setup);
    const game = recording(raw);
    if (DEFAULT_PREFS.autoSub) game.setAuto(side, true);
    const m = newMatch({ game, side, home: setup.home, away: setup.away, kind: setup.kind, label }, c.counter);
    const prefs = { ...DEFAULT_PREFS, speed: 'normal' as const };
    let msNormal = 0, msFast = 0, stops = 0;
    let mid: { calls: Call[]; snap: string } | null = null;
    const tryRestore = restored < RESTORES;
    for (;;) {
      if (rng.chance(0.03)) meddle(game, side, rng);
      const b = beginPossession(m, prefs);
      if (!b) break;
      const key = b.pending.step.events.some((e) => e.info && ((e.info.kind === 'shot' && e.info.made) || e.info.kind === 'block' || e.info.kind === 'steal'));
      msNormal += b.ms + SPEEDS.normal.gap;
      msFast += (key ? (b.ms * SPEEDS.fast.perSecond) / SPEEDS.normal.perSecond : 0) + SPEEDS.fast.gap;
      const r = reveal(m, prefs, b.pending);
      if (r.stop) stops++;
      if (r.periodEnded && !r.finished) { msNormal += BREAK_MS; msFast += BREAK_MS; }
      if (tryRestore && !mid && game.view().period >= 3) mid = { calls: JSON.parse(JSON.stringify(callsOf(game))), snap: snapshot(game) };
      if (r.finished) break;
    }
    check(game.finished, '경기가 끝나지 않았다', label);
    games++;
    normal.push(msNormal); fast.push(msFast); pauses.push(stops); possessions.push(m.possessions);

    // 2) 저장한 조작 기록으로 이어 하기
    if (mid) {
      restored++;
      const again = engineGame(saved, liveGame(saved, ctx)!);
      check(replay(again.raw, mid.calls), '조작 기록을 다시 넣지 못했다', label);
      check(snapshot(again.raw) === mid.snap, '이어 한 순간이 다르다', label);
      const whole = engineGame(saved, liveGame(saved, ctx)!);
      check(replay(whole.raw, callsOf(game)!), '끝까지의 조작 기록을 다시 넣지 못했다', label);
      check(snapshot(whole.raw) === snapshot(game), '이어 한 결과가 다르다', label);
    }

    // 3) 결과를 넣어 하루를 보낸다
    const result = game.result();
    const [hs, as] = [result.score.home, result.score.away];
    const fixture = pair.kind === 'regular' ? c.schedule.find((f) => f.day === c.dayIndex && f.home === pair.home && f.away === pair.away && !f.score) : undefined;
    const playIn = c.playoffs?.playIn?.find((f) => !f.score && f.home === pair.home && f.away === pair.away);
    const series = !playIn ? c.playoffs?.series.find((s) => s.round === c.playoffs!.round && [s.high, s.low].includes(pair.home) && [s.high, s.low].includes(pair.away)) : undefined;
    const winsBefore = series ? [...series.wins] : null;
    const rec = c.standings[team] ? { ...c.standings[team] } : null;
    const players = c.teams[team].players;
    const line = (id: string) => result.box[side].players.find((p) => p.id === id);
    const statBefore = new Map(players.map((p) => [p.id, { gp: p.stats.gp, pts: p.stats.pts }]));
    playDay(c, { ...ctx, played: { home: setup.home, away: setup.away, result } });
    if (fixture) {
      check(fixture.score?.[0] === hs && fixture.score?.[1] === as, '일정의 점수가 경기 결과와 다르다', `${label} ${fixture.score} / ${hs}-${as}`);
      const won = (side === 0 ? hs > as : as > hs);
      const now = c.standings[team];
      check(!!rec && now.w === rec.w + (won ? 1 : 0) && now.l === rec.l + (won ? 0 : 1), '순위에 승패가 들어가지 않았다', label);
      for (const p of players) {
        const l = line(p.id), was = statBefore.get(p.id)!;
        if (!l?.sec) continue;
        check(p.stats.gp === was.gp + 1 && p.stats.pts === was.pts + l.pts, '선수 기록에 경기가 들어가지 않았다', `${label} ${p.name}`);
      }
    }
    if (playIn) check(playIn.score?.[0] === hs && playIn.score?.[1] === as, '플레이인의 점수가 경기 결과와 다르다', label);
    if (series && winsBefore) {
      const highWon = (hs > as) === (pair.home === series.high);
      check(series.wins[0] + series.wins[1] === winsBefore[0] + winsBefore[1] + 1 && series.wins[highWon ? 0 : 1] === winsBefore[highWon ? 0 : 1] + 1, '시리즈에 승패가 들어가지 않았다', label);
    }
  }
  // 5) 시즌이 넘어갔다
  check(c.season === start + 1, '다음 시즌으로 넘어가지 않았다', `${team} ${c.season} ${c.phase}`);
  const regular = games - playoff;
  check(regular === 82, '정규 시즌 경기 수', `${team} ${regular}`);
  allNormal.push(...normal);
  console.log(`${team} (시드 ${seed}): 직접 지휘 ${games}경기 (플레이오프 ${playoff}) · 저장·불러오기 ${restored}경기`);
  console.log(`  한 경기: 공격권 ${mean(possessions).toFixed(0)} · '보통' ${fmt(mean(normal))} (가장 긴 경기 ${fmt(Math.max(...normal))}) · '빠르게' ${fmt(mean(fast))} · 알림으로 멈춤 ${mean(pauses).toFixed(1)}번`);
}

const avg = mean(allNormal) / 60000;
console.log(`'보통'으로 본 한 경기의 평균 ${avg.toFixed(1)}분 (목표 ${MINUTES.goal}분 안팎, 상한 ${MINUTES.cap}분) · ${((performance.now() - t0) / 1000).toFixed(1)}초`);
check(avg <= MINUTES.goal + 0.5, `'보통'으로 본 한 경기가 목표보다 길다`, `${avg.toFixed(1)}분`);
check(Math.max(...allNormal) / 60000 <= MINUTES.cap, `'보통'으로 본 가장 긴 경기가 상한을 넘는다`, fmt(Math.max(...allNormal)));
console.log(fails ? `FAIL ${fails}건` : '모두 통과');
process.exitCode = fails ? 1 : 0;
