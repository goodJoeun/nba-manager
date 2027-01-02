// node scripts/check/nba-coaching-check.ts [조직력 비교 경기 수]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { createNbaCareer, liveGame, playDay, startersOf, userManager } from '../../src/game/nba/league.ts';
import { cohesion, shared, retainPairs } from '../../src/game/nba/cohesion.ts';
import { currentSeries, matchup } from '../../src/game/nba/seriesPlan.ts';
import { simulateGame } from '../../src/game/match/engine.ts';

const pack = checkPack(JSON.parse(readFileSync('worlds/default.pack.json', 'utf8'))).pack;
assert(pack);
openWorld(pack);
const ctx = { managers: { BAL: userManager } };
const c = createNbaCareer({ seed: 101, userTeamId: 'BAL' }, ctx);
const team = c.teams.BAL;
const five = startersOf(c, team);
assert.equal(cohesion(team.starts, five), 0);
for (const p of team.players) p.plan = { team: team.id, drill: 'shooting' };
while (c.phase === 'regular') playDay(c, ctx);
while (c.phase === 'playoffs' && !currentSeries(c)) playDay(c, ctx);
const series = currentSeries(c);
assert(series);
assert(cohesion(team.starts, five) > 0);
assert.equal(cohesion(team.starts, five), cohesion(team.starts, [...five].reverse()));
const traded = structuredClone(team);
traded.players = traded.players.filter(p => p.id !== five[0].id);
retainPairs(traded);
assert.equal(shared(traded.starts, five[0].id, five[1].id), 0);
const baseline = structuredClone(team.tactics);
series.counter = 'drop';
const prepared = liveGame(c, ctx)!;
assert.equal(JSON.stringify(liveGame(JSON.parse(JSON.stringify(c)), ctx)), JSON.stringify(prepared));
assert.equal(prepared.teams.find(t => t.id === 'BAL')!.tactics!.defense, 'drop');
playDay(c, ctx);
assert.equal(series.counter, undefined);
assert.deepEqual(team.tactics, baseline);
const opponent = series.high === 'BAL' ? series.low : series.high;
assert(series.last);
const previous = structuredClone(series.last);
Object.assign(series.last.BAL, { score: 120, points: 24, made: 17, attempts: 37 });
series.last[opponent].score = 100;
assert.equal(liveGame(c, ctx)!.teams.find(t => t.id === opponent)!.tactics!.defense, 'switch');
const ace = c.teams[opponent].players.find(p => !p.injuredDays)!;
Object.assign(series.last[opponent], { id: ace.id, points: 38 });
assert.equal(matchup(c, series, 'BAL').advice, 'deny');
series.counter = 'deny';
assert.equal(liveGame(c, ctx)!.teams.find(t => t.id === 'BAL')!.tactics!.denyPlayerId, ace.id);
series.last = previous;
delete series.counter;
while (c.phase === 'playoffs') playDay(c, ctx);
const report = c.history[0].growth!;
assert.equal(report.team, 'BAL');
assert(report.players.some(p => p.minutes > 0 && p.days > 0 && p.practice.some(x => x.key === 'tp')));
assert.deepEqual(JSON.parse(JSON.stringify(report)).players.map((p: { id: string }) => p.id), report.players.map(p => p.id));
console.log('선발 호흡, 시리즈 대응, 전술 복구, 시즌 육성 기록 통과');

const games = Number(process.argv[2] ?? 0);
if (games) {
  const [home, away] = prepared.teams;
  const ids = home.players.map(p => p.id).sort();
  const starts = Object.fromEntries(ids.map((id, i) => [id, Object.fromEntries(ids.slice(i + 1).map(b => [b, 100]))]));
  assert.equal(cohesion(starts, home.players), 1);
  const results = [undefined, starts].map(history => {
    let wins = 0, diff = 0, turnovers = 0;
    for (let seed = 1; seed <= games; seed++) {
      const g = simulateGame({ ...home, starts: history }, { ...away, starts: undefined }, { seed });
      wins += Number(g.winner === 'home');
      diff += g.score.home - g.score.away;
      turnovers += g.box[0].players.reduce((sum, p) => sum + p.tov, 0);
    }
    return { games, wins, margin: diff / games, turnovers: turnovers / games };
  });
  console.log('동일 대진 홈 조직력 0 대 100', results);
}
