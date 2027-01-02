// 사용법: node scripts/check/nba-lineup-check.ts [시드, 기본 1]
// 선발과 그 짜임 (league.ts의 rotationOf·setStarter·autoLineup, ball.ts의 lineupBall, docs/NBA_PLAN.md 5.1절)을 본다:
//   1) 감독이 정한 선발: 정한 선수가 그 자리에서 선발로 뛴다 (경기 기록의 선발 출전). 선발끼리 누르면 자리를 바꾼다
//   2) 다친 선수와 쉬는 선수의 자리만 코치진이 채우고, 나으면 다시 선발로 돌아온다. 다친 선수는 세우지 못한다. 건강한 선수가 다섯이 안 되는 날에도 한 선수가 두 자리에 서지 않는다
//   3) 트레이드로 떠난 선수의 자리만 비고 나머지 지정은 남는다. 코치진에게 맡기면 지정이 없어진다
//   4) AI 리그의 공 쓰임: 로스터 상위 셋의 볼 점유 필요도 합이 시대마다 실제 구단과 비슷하게 퍼진다 (1984-85~2025-26). 주도형이 셋 모인 구단이 넘치지 않고,
//      주도형이 하나인 구단이 실제만큼 많다 (AI 구단이 트레이드에서 넘침의 값을 본다: trade.ts TRADE.ball). 화면이 보이는 선발 다섯의 상태는 참고로 찍는다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { autoLineup, createNbaCareer, playDay, rotationOf, setStarter, simulateSeason, startersOf, userManager } from '../../src/game/nba/league.ts';
import { executeTrade, makeMarket, aiTradeView } from '../../src/game/nba/trade.ts';
import { ballOf, lineupBall, type BallState } from '../../src/game/nba/ball.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import type { NbaCareer, NbaTeam } from '../../src/game/nba/types.ts';

const SEED = Number(process.argv[2] ?? 1);
const t0 = Date.now();
let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failed++; };
const fx = (x: number, d = 2) => x.toFixed(d);

const ID = 'PHI';
const ctx = { managers: { [ID]: userManager } };
const day = (c: NbaCareer) => { if (c.event) resolveEvent(c, safeChoice(c.event.key)); return playDay(c, ctx); };
const team = (c: NbaCareer): NbaTeam => c.teams[ID];
const ids = (c: NbaCareer) => startersOf(c, team(c)).map((p) => p.id);
const c = createNbaCareer({ seed: SEED, userTeamId: ID }, ctx);
for (let i = 0; i < 5; i++) day(c);

// ---------- 1) 정한 선발이 그 자리에서 뛴다 ----------
{
  const auto = ids(c);
  const bench = [...team(c).players].filter((p) => !auto.includes(p.id) && !p.injuredDays).sort((a, b) => ovrOf(b) - ovrOf(a));
  const sub = bench[bench.length - 1]; // 벤치에서 종합이 가장 낮은 선수를 센터 자리에
  const ok1 = setStarter(c, 4, sub.id);
  const after = ids(c);
  check(ok1 && after[4] === sub.id && after.slice(0, 4).every((x, i) => x === auto[i]) && team(c).lineup?.length === 5,
    `벤치 선수를 센터 자리에 세우면 그 자리만 바뀐다 (${sub.name}, 종합 ${ovrOf(sub)})`);
  // 선발끼리: 0번 자리(PG)와 4번 자리(C)를 바꾼다
  const pg = after[0];
  setStarter(c, 0, sub.id);
  const swapped = ids(c);
  check(swapped[0] === sub.id && swapped[4] === pg, '이미 선발인 선수를 다른 자리에 세우면 두 선수가 자리를 바꾼다');
  setStarter(c, 4, sub.id); // 다시 센터로
  // 경기를 치르며 정한 선수가 선발로 나선다 (쉬게 한 날은 뺀다)
  const gs0 = sub.stats.gs, gp0 = sub.stats.gp;
  let games = 0;
  for (let i = 0; i < 25 && games < 8; i++) {
    const n0 = sub.stats.gp;
    day(c);
    if (sub.stats.gp > n0) games++;
  }
  const started = sub.stats.gs - gs0, played = sub.stats.gp - gp0;
  check(played >= 5 && started === played && team(c).lineup?.[4] === sub.id, `정한 선수가 뛴 경기마다 선발로 나섰다 (${played}경기 가운데 선발 ${started})`);
}

// ---------- 2) 다친 선수·쉬는 선수의 자리 ----------
{
  // 앞선 8경기에서 난 부상은 제외하고 한 자리만 비는 조건을 만든다.
  for (const p of team(c).players) p.injuredDays = 0;
  const lineup = [...team(c).lineup!];
  const hurt = team(c).players.find((p) => p.id === lineup[2])!;
  hurt.injuredDays = 3;
  const during = ids(c);
  const cannot = !setStarter(c, 1, hurt.id);
  check(!during.includes(hurt.id) && during.filter((x, i) => i !== 2).every((x, i) => x === lineup[i < 2 ? i : i + 1]) && team(c).lineup?.[2] === hurt.id && cannot,
    `다친 선수(${hurt.name})의 자리만 코치진이 채우고 지정은 남는다. 다친 선수는 세우지 못한다`);
  hurt.injuredDays = 0;
  check(ids(c)[2] === hurt.id, '나으면 다시 그 자리의 선발이다');
  const rested = rotationOf(c, team(c), ctx, new Set([lineup[0]!])).slice(0, 5).map((p) => p.id);
  check(!rested.includes(lineup[0]!) && rested.slice(1).every((x, i) => x === lineup[i + 1]), '쉬게 한 선발의 자리만 그 경기에 채운다');
  // 건강한 선수가 셋뿐인 날: 다친 선수도 뛰지만 한 선수가 두 자리에 서지 않는다
  const keep = [...team(c).lineup!], days = team(c).players.map((p) => p.injuredDays);
  const ready = team(c).players.filter((p) => !lineup.includes(p.id)).slice(0, 3);
  team(c).players.forEach((p) => { if (!ready.includes(p)) p.injuredDays = 5; });
  setStarter(c, 0, ready[0].id);
  const five = rotationOf(c, team(c), ctx).slice(0, 5), named = team(c).lineup!.filter(Boolean);
  team(c).players.forEach((p, i) => { p.injuredDays = days[i]; });
  team(c).lineup = keep;
  check(five.length === 5 && new Set(five).size === 5 && new Set(named).size === named.length && five[0] === ready[0], '건강한 선수가 셋뿐인 날에도 정한 선수가 서고, 다섯이 서고, 한 선수가 두 자리에 적히지 않는다');
}

// ---------- 3) 트레이드로 떠난 선수, 코치진에게 맡기기 ----------
{
  const lineup = [...team(c).lineup!];
  const other = c.teams.NYK;
  const leaving = team(c).players.find((p) => p.id === lineup[1])!;
  const back = [...other.players].sort((a, b) => ovrOf(a) - ovrOf(b))[0];
  const mk = makeMarket(c, 'deadline');
  const view = aiTradeView(mk, 'middle');
  executeTrade(c, { teams: [team(c), other], players: [[leaving], [back]], picks: [[], []] }, 'deadline', [view, view], (t, p) => { t.players.splice(t.players.indexOf(p), 1); c.freeAgents.push(p); });
  const now = team(c).lineup;
  check(!!now && now[1] === null && now.every((x, i) => i === 1 || x === lineup[i]) && !ids(c).includes(leaving.id),
    `트레이드로 떠난 선수(${leaving.name})의 자리만 비고 나머지 지정은 남는다`);
  autoLineup(c);
  const healthy = team(c).players.filter((p) => !p.injuredDays);
  check(!team(c).lineup && ids(c).every((x) => healthy.some((p) => p.id === x)), '코치진에게 맡기면 지정이 없어지고 다친 선수 없이 다섯이 선다');
  // 다른 구단의 선발은 지정이 없다
  check(Object.values(c.teams).every((t) => t.id === ID || !t.lineup), 'AI 구단은 선발을 정하지 않는다');
}

// ---------- 4) AI 리그의 공 쓰임 분포 ----------
// 실제 구단을 잰 방식(scripts/nba/calibrate-ball.ts의 5): 로스터 상위 셋의 hold, 출전 2,000분 아래는 그만큼 줄인다)으로 재고 같은 시대의 실제 구단과 견준다.
// 실제 쪽도 게임처럼 선수마다 전성기 값 하나를 쓴다. 주도형: 상위 셋 가운데 hold 0.5 이상이고 줄인 값이 0.3 이상인 선수.
// 허용 폭은 이 세계의 시드 2~5가 모두 들고, 넘침의 값을 보지 않던 AI(TRADE.ball.perSeason = 0)는 2005년부터 걸리게 잡았다.
// 화면이 보이는 '선발 다섯'의 상태는 참고로 찍는다.
{
  // 시대: [첫 시즌, 끝 시즌, 평균, 1.0 아래, 1.5 이상, 1.7 이상, 주도형이 하나인 구단] (calibrate-ball.ts 5)
  const REAL: [number, number, number, number, number, number, number][] = [
    [1984, 1994, 1.08, 0.237, 0, 0, 0.326],
    [1995, 2004, 1.11, 0.261, 0.007, 0, 0.515],
    [2005, 2014, 1.23, 0.103, 0.08, 0.017, 0.553],
    [2015, 2025, 1.24, 0.127, 0.13, 0.039, 0.482],
  ];
  const TOL = { mean: 0.06, lack: 0.1, tight: 0.05, crowded: 0.025, one: 0.06 };
  const w = createNbaCareer({ seed: SEED + 1, userTeamId: null }, {});
  const count: Record<BallState, number> = { lack: 0, ok: 0, tight: 0, crowded: 0 };
  const rows: { season: number; top3: number; lead: number }[] = [];
  while (!w.finished && w.season <= 2025) {
    // 시즌 중간: 선발은 그날의 다섯(다친 선수 빼고), 로스터는 그때까지의 출전 시간을 82경기로 늘려 무게를 준다
    while (w.phase === 'regular' && w.dayIndex < 80) playDay(w, {});
    for (const t of Object.values(w.teams)) {
      const st = w.standings[t.id];
      if (!st || t.players.length < 5) continue; // 그 시즌에 뛰는 구단만
      count[lineupBall(startersOf(w, t)).state]++;
      const gp = Math.max(1, st.w + st.l);
      const xs = t.players.map((p) => ({ h: ballOf(p)[0], v: ballOf(p)[0] * Math.min(1, (p.stats.sec / 60) * (82 / gp) / 2000) })).sort((a, b) => b.v - a.v).slice(0, 3);
      rows.push({ season: w.season, top3: xs.reduce((s, x) => s + x.v, 0), lead: xs.filter((x) => x.h >= 0.5 && x.v >= 0.3).length });
    }
    simulateSeason(w, {});
  }
  const pc = (x: number) => `${(100 * x).toFixed(1)}%`;
  for (const [from, to, mean0, lack0, tight0, crowded0, one0] of REAL) {
    const rs = rows.filter((r) => r.season >= from && r.season <= to), n = rs.length;
    const share = (f: (r: (typeof rows)[number]) => boolean) => rs.filter(f).length / n;
    const mean = rs.reduce((s, r) => s + r.top3, 0) / n, lack = share((r) => r.top3 < 1), tight = share((r) => r.top3 >= 1.5), crowded = share((r) => r.top3 >= 1.7), one = share((r) => r.lead === 1), three = share((r) => r.lead >= 3);
    check(Math.abs(mean - mean0) <= TOL.mean && Math.abs(lack - lack0) <= TOL.lack && tight <= tight0 + TOL.tight && crowded <= crowded0 + TOL.crowded && one >= one0 - TOL.one,
      `${from}-${String(from + 1).slice(2)}~${to}-${String(to + 1).slice(2)} (${n}팀): 평균 ${fx(mean)} (실제 ${fx(mean0)}) · 1.0 아래 ${pc(lack)} (${pc(lack0)}) · 1.5 이상 ${pc(tight)} (${pc(tight0)}) · 1.7 이상 ${pc(crowded)} (${pc(crowded0)}) · 주도형 하나 ${pc(one)} (${pc(one0)}) · 셋 ${pc(three)}`);
  }
  const n = rows.length;
  console.log(`  화면의 선발 다섯 (${n}팀): 부족 ${pc(count.lack / n)} · 알맞음 ${pc(count.ok / n)} · 조금 많음 ${pc(count.tight / n)} · 너무 많음 ${pc(count.crowded / n)}`);
  console.log(`  허용: 평균 ±${TOL.mean}, 1.0 아래 ±${pc(TOL.lack)}, 1.5 이상 실제 +${pc(TOL.tight)}까지, 1.7 이상 +${pc(TOL.crowded)}까지, 주도형이 하나인 구단 실제 -${pc(TOL.one)}부터`);
}

console.log(`\n${failed ? `${failed}개 실패` : '모두 통과'} (${fx((Date.now() - t0) / 1000, 1)}초)`);
process.exit(failed ? 1 : 0);
