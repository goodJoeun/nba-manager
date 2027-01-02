// node scripts/check/nba-plans-check.ts [장기 재건을 볼 시즌 수, 기본 0]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { createNbaCareer, liveGame, playDay, simulateSeason, startersOf, userManager } from '../../src/game/nba/league.ts';
import { applyPractice, planTactics, practice } from '../../src/game/nba/plans.ts';
import { createGame } from '../../src/game/match/engine.ts';
import { reviewMatch } from '../../src/game/match/review.ts';
import { resolveEvent } from '../../src/game/nba/people.ts';

const pack = checkPack(JSON.parse(readFileSync('worlds/default.pack.json', 'utf8'))).pack;
assert(pack);
openWorld(pack);
const ctx = { managers: { CHA: userManager } };
const c = createNbaCareer({ seed: 1, userTeamId: 'CHA' }, ctx);
const team = c.teams.CHA;
const starters = startersOf(c, team);
const guard = starters[0], center = starters[4];
const rookie = team.players.find(p => p.age === 19 && p.pos === 5)!;
assert.equal(planTactics(team, team.players), team.tactics);
guard.plan = { team: team.id, scheme: 'handler', duty: 'core' };
center.plan = { team: team.id, scheme: 'roller', defense: 'safe', duty: 'regular' };
rookie.plan = { team: team.id, drill: 'shooting', duty: 'prospect' };
const saved = JSON.parse(JSON.stringify(team));
const tactics = planTactics(saved, saved.players);
assert.equal(tactics.minutes?.[guard.id], 34);
assert.equal(tactics.roles?.[center.id].defense, 'safe');
assert.equal(planTactics({ ...team, id: 'other' }, team.players), team.tactics);
const trainee = structuredClone(rookie);
const before = trainee.ratings.tp;
for (let i = 0; i < 170; i++) practice(trainee, team);
applyPractice(trainee, 1600);
assert(trainee.ratings.tp > before && trainee.ratings.tp <= before + 4);
assert.equal(trainee.practice, undefined);
const drillAt = (minutes: number) => {
  const copy = structuredClone(rookie);
  for (let i = 0; i < 160; i++) practice(copy, team);
  applyPractice(copy, minutes);
  return copy.ratings.tp;
};
assert(drillAt(1600) > drillAt(400));
assert.equal(drillAt(1600), drillAt(2600));
const hurt = structuredClone(rookie);
hurt.injuredDays = 1;
practice(hurt, team);
assert.equal(hurt.practice, undefined);

while (!liveGame(c, ctx) && c.dayIndex < 20) playDay(c, ctx);
const setup = liveGame(c, ctx);
assert(setup);
const side = setup.home === 'CHA' ? 0 : 1;
function sample(minutes: number) {
  const g = setup!;
  const t = g.teams[side].tactics!;
  t.minutes![rookie.id] = minutes;
  let total = 0, paired = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const result = createGame(g.teams[0], g.teams[1], { seed, log: true, tuning: g.tuning }).playToEnd();
    total += result.box[side].players.find(p => p.id === rookie.id)!.sec / 60;
    paired += result.log.filter(e => e.text.includes('픽앤롤')).length;
    if (seed === 1) {
      const [a,b] = result.box;
      const report = reviewMatch({ ...a, score: 109 }, { ...b, score: 113 }, {}, [70,70], [{ ...result.log[0], score: '40-77' }]);
      assert(report[0].includes('37점'));
    }
  }
  assert(paired > 0);
  return total / 60;
}
const low = sample(8), high = sample(26);
console.log('60경기 평균 기용 시간 · 목표 8분', low.toFixed(1), '· 목표 26분', high.toFixed(1));
assert(Math.abs(low - 8) < 1.5 && Math.abs(high - 26) < 2, '목표 시간과 실제 기용 시간의 차이가 큽니다.');
c.event = { a: rookie.id, key: 'benchTalk', day: c.dayIndex };
resolveEvent(c, 0);
for (let i = 0; i < 80 && rookie.minutesPromise?.fulfilled == null; i++) playDay(c,ctx);
assert.equal(rookie.minutesPromise?.games,5);
assert.equal(rookie.minutesPromise.fulfilled, rookie.minutesPromise.seconds >= 3600);
console.log('기용·훈련·약속·전술 조합·경기 총평 통과');

// 같은 시드의 샬럿에서 코치 위임과 유망주 육성 계획을 비교한다.
const seasons = Number(process.argv[2] ?? 0);
if (seasons) for (const seed of [1,2,3]) for (const managed of [false,true]) {
  const career = createNbaCareer({ seed, userTeamId: 'CHA' }, ctx);
  const results = [];
  for (let year = 0; year < seasons && !career.finished; year++) {
    const club = career.teams.CHA;
    if (managed) {
      for (const p of club.players) delete p.plan;
      for (const p of [...club.players].sort((a,b) => a.age - b.age).slice(0,3)) {
        if (p.age <= 23) p.plan = { team: club.id, duty: 'rotation', drill: p.pos >= 4 ? 'rim' : 'shooting' };
      }
    }
    simulateSeason(career, ctx);
    const s = career.history.at(-1)!.standings.find(t => t.teamId === club.id)!;
    results.push(s.wins + '승' + (s.round === 5 ? ' 우승' : s.round ? ' PO' : ''));
  }
  console.log(seed, managed ? '육성' : '위임', results.join(' / '));
}
