// 사용법: node scripts/check/nba-league-check.ts [시드, 기본 1]
// 2단계 '리그 한 바퀴'가 끝났다고 보는 기준 (docs/NBA_PLAN.md 15절): 1984-85부터 10시즌(1993-94까지)이 무인으로 돈다.
//   리그 수준이 1984-85 개막에서 바뀐 만큼이 실제 역사(scripts/nba/real-level.ts)가 바뀐 만큼의 ±1 안 (확장한 해와 그 이듬해는 확장 직전 해의 값부터 그 해의 값까지의 ±1) — 구단마다 상위 8명 평균(구단의 전력)과
//   로스터의 상위 184명(1984-85 구단 23개 × 8명) 평균(같은 사람 수로 잰 리그 수준) 둘 다. 최다승 팀이 55~68승, 최하위가 15~28승(10시즌 평균), 한 시즌이 5초 안
// 그 밖에 한 바퀴가 규칙대로 도는지: 구단마다 82경기(홈 41±2), 개막 로스터가 한도 안, 우승·파이널 MVP·MVP·신인왕, 드래프트 신인 합류,
// 확장 구단(1988 샬럿·마이애미, 1989 올랜도·미네소타)의 합류, 연봉 총액, 능력치에 숫자가 아닌 값이 없는지, 같은 시드가 같은 세계로 시작하는지.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, leagueLevel, playDay, REST, simulateSeason, teamStrength, topSeedLocked } from '../../src/game/nba/league.ts';
import { payroll } from '../../src/game/nba/contracts.ts';
import { franchisesIn } from '../../data-real/franchises.ts';
import { seasonRules } from '../../src/game/nba/rules.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { realChange, realRange, TEAM_TOP8, TOP_184 } from '../nba/real-level.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 1) => x.toFixed(d);

const SEED = Number(process.argv[2] ?? 1);
const LAST = 1993; // 1993-94 시즌까지 10시즌
const c = createNbaCareer({ seed: SEED, lastSeason: LAST });
const opening = JSON.stringify(c); // 같은 시드는 앞서 만든 세계와 상관없이 같은 세계로 시작해야 한다 (끝에서 다시 만들어 견준다)
const league0 = leagueLevel(c);
const teams0 = mean(Object.values(c.teams).map((t) => teamStrength(t)));
const teamAvg: number[] = [], seasons: number[] = [];
const leagues: number[] = [], bests: number[] = [], worsts: number[] = [], secs: number[] = [];
let games = true, homes = true, rosters = true, numbers = true, money = true, awards = true, rookies = true;
// 시드 확정 뒤의 휴식: 확정한 구단의 주축 셋이 확정 뒤 남은 경기 가운데 뛴 경기, 확정한 구단이 실제로 1번 시드가 되었는지
let restLeft = 0, restPlayed = 0, restTeams = 0, lockedRight = true;

while (!c.finished) {
  const season = c.season;
  const rules = seasonRules(season);
  const teams = Object.values(c.teams);
  seasons.push(season);
  leagues.push(leagueLevel(c));
  teamAvg.push(mean(teams.map((t) => teamStrength(t))) - teams0);
  rosters &&= teams.every((t) => t.players.length >= rules.rosterMin && t.players.length <= rules.rosterMax);
  numbers &&= teams.every((t) => t.players.every((p) => Number.isFinite(ovrOf(p)) && Object.values(p.ratings).every(Number.isFinite)));
  money &&= teams.every((t) => payroll(t) > 0.3 && payroll(t) < 1.6);
  const ids = new Set(franchisesIn(season).map((f) => f.id));
  check(teams.length === ids.size && teams.every((t) => ids.has(t.id)), `${season}-${String((season + 1) % 100).padStart(2, '0')}: 구단 ${ids.size}개`);
  const t0 = Date.now();
  // 정규 시즌이 끝날 때까지 하루씩 (일정과 순위를 보려고), 그다음은 끝까지
  const locked = new Map<string, { left: number; gp: Map<string, number> }>();
  while (c.phase === 'regular') {
    for (const id of topSeedLocked(c)) if (!locked.has(id)) {
      const top = [...c.teams[id].players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, REST.top);
      locked.set(id, { left: c.schedule.filter((f) => !f.score && (f.home === id || f.away === id)).length, gp: new Map(top.map((p) => [p.id, p.stats.gp])) });
    }
    playDay(c);
  }
  for (const [id, x] of locked) {
    lockedRight &&= c.playoffs?.seeds[id] === 1;
    if (x.left < 5) continue; // 마지막 며칠에 확정하면 쉬는 경기가 적어 비율이 흔들린다
    restTeams++;
    for (const [pid, gp] of x.gp) {
      const p = c.teams[id].players.find((q) => q.id === pid);
      if (!p) continue;
      restLeft += x.left; restPlayed += p.stats.gp - gp;
    }
  }
  for (const id of ids) {
    const r = c.standings[id];
    games &&= r.w + r.l === 82;
    homes &&= Math.abs(r.homeW + r.homeL - 41) <= 2;
  }
  simulateSeason(c);
  secs.push((Date.now() - t0) / 1000);
  const h = c.history.at(-1)!;
  const wins = h.standings.map((s) => s.wins);
  bests.push(Math.max(...wins)); worsts.push(Math.min(...wins));
  awards &&= !!(h.champion && h.awards.mvp && h.awards.roy && h.awards.finalsMvp && h.awards.allNba.length === 3);
  if (season < LAST) rookies &&= (h.draft?.length ?? 0) >= ids.size - 1 && Object.values(c.teams).some((t) => t.players.some((p) => p.draft?.year === season + 1));
}

const fmt = (xs: number[]) => xs.map((x) => fx(x, 0)).join(' ');
check(c.history.length === 10, `10시즌이 끊김 없이 돈다 (${c.history.length})`);
check(lockedRight, '콘퍼런스 1번 시드를 확정했다고 본 구단은 실제로 1번 시드가 된다');
// 쉬지 않으면 94~100%를 뛴다. 43시즌 세계 넷에서 44~51%, 로스터가 12명이라 쉴 여유가 적은 1984~93년 10시즌은 구단 8곳이 62%
check(restTeams >= 5 && restPlayed / restLeft >= 0.35 && restPlayed / restLeft <= 0.7, `시드를 확정한 구단(${restTeams}곳, 확정 뒤 5경기 이상)의 주축 ${REST.top}명은 남은 경기의 ${fx((100 * restPlayed) / Math.max(1, restLeft), 0)}%를 뛴다 (35~70%: 반쯤 쉰다)`);
check(games && homes, '구단마다 82경기, 홈 경기 41±2');
check(rosters, '개막 로스터가 한도 안 (1984~2004 11~12명)');
check(numbers, '능력치와 종합에 숫자가 아닌 값이 없다');
check(money, '연봉 총액이 캡의 0.3~1.6배');
check(awards, '해마다 우승, MVP, 신인왕, 파이널 MVP, 올-NBA 세 팀');
check(rookies, '해마다 드래프트 1라운드가 차고 신인이 로스터에 들어온다');
check(['CHH', 'MIA', 'ORL', 'MIN'].every((id) => c.teams[id]?.players.length), '확장 구단 넷이 합류해 선수가 있다');
const sg = (x: number) => (x >= 0 ? '+' : '') + fx(x);
// 확장한 해와 그 이듬해는 확장 직전 해의 실제 값부터 그 해의 실제 값까지를 따라가는 중으로 본다 (real-level.ts의 realRange)
const vsReal = (label: string, world: number[], table: Record<number, number>) => {
  const inside = world.map((x, i) => { const [lo, hi] = realRange(table, seasons[i]); return x >= lo - 1 && x <= hi + 1; });
  check(inside.every(Boolean), `${label}: 1984-85 개막에서의 변화가 실제 역사의 ±1 안 (이 세계/실제, *는 확장 뒤 따라가는 해) ${world.map((x, i) => `${sg(x)}/${sg(realChange(table, seasons[i]))}${realRange(table, seasons[i])[0] !== realRange(table, seasons[i])[1] ? '*' : ''}`).join(' ')}`);
};
vsReal(`구단 전력(구단마다 상위 8명 평균, 처음 ${fx(teams0)})`, teamAvg, TEAM_TOP8);
vsReal(`리그 수준(상위 184명 평균, 처음 ${fx(league0)})`, leagues.map((x) => x - league0), TOP_184);
check(mean(bests) >= 55 && mean(bests) <= 68, `최다승 팀 평균 ${fx(mean(bests))}승 (55~68): ${fmt(bests)}`);
check(mean(worsts) >= 15 && mean(worsts) <= 28, `최하위 팀 평균 ${fx(mean(worsts))}승 (15~28): ${fmt(worsts)}`);
check(Math.max(...bests) <= 74 && Math.min(...worsts) >= 6, `한 시즌도 74승을 넘거나 6승 아래가 없다`);
check(mean(secs) < 5, `한 시즌 평균 ${fx(mean(secs))}초 (5초 안)`);
// 종합은 엔진의 전역 설정을 읽는다. 10시즌을 돌아 설정이 바뀐 뒤에 같은 시드로 새로 만들어도 처음과 같아야 한다 (연봉·능력치·일정·드래프트 평판)
check(JSON.stringify(createNbaCareer({ seed: SEED, lastSeason: LAST })) === opening, '같은 시드는 앞서 만든 세계와 상관없이 같은 세계로 시작한다');
console.log(`우승: ${c.history.map((x) => x.champion).join(' ')}`);
process.exit(failed ? 1 : 0);
