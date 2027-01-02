// node scripts/balance/nba-plans-balance.ts [경기 수] · 기용과 성장의 효과를 동일한 선수·난수로 분리해 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { createNbaCareer, liveGame, playDay, userManager } from '../../src/game/nba/league.ts';
import { applyPractice, practice } from '../../src/game/nba/plans.ts';
import { develop } from '../../src/game/nba/aging.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { makeRng } from '../../src/game/rng.ts';
import { createGame } from '../../src/game/match/engine.ts';

const pack = checkPack(JSON.parse(readFileSync('worlds/default.pack.json', 'utf8'))).pack;
assert(pack);
openWorld(pack);
const ctx = { managers: { CHA: userManager } };
const c = createNbaCareer({ seed: 1, userTeamId: 'CHA' }, ctx);
const team = c.teams.CHA;
while (!liveGame(c, ctx) && c.dayIndex < 20) playDay(c, ctx);
const game = liveGame(c,ctx);
assert(game);
const side = game.home === team.id ? 0 : 1;
const players = game.teams[side].players;
const rookie = players.find(p => p.id === team.players.find(q => q.age === 19 && q.pos === 5)?.id)!;
const games = Number(process.argv[2] ?? 80);
const mean = (xs: number[]) => +(xs.reduce((a,b) => a+b,0) / xs.length).toFixed(2);
for (const [player, goal] of [[rookie,8],[rookie,18],[rookie,26],[players[0],14],[players[0],34],[players[4],28]] as const) {
  const actual = [], error = [], subs = [], score = [];
  const teams: (typeof game.teams)[number][] = game.teams.map(t => t.id === team.id ? { ...t, tactics: { ...t.tactics, minutes: { [player.id]: goal } } } : t);
  for (let seed = 1; seed <= games; seed++) {
    const result = createGame(teams[0], teams[1], { seed, tuning: game.tuning }).playToEnd();
    const box = result.box[side];
    assert.equal(Math.round(box.players.reduce((s,p) => s+p.sec,0)), 5*(2880+300*(result.periods-4)));
    const minutes = box.players.find(p => p.id === player.id)!.sec/60;
    actual.push(minutes);
    error.push(Math.abs(minutes-goal));
    subs.push(box.subs);
    score.push(box.score);
  }
  console.log(player.name, goal, '평균', mean(actual), '절대 오차', mean(error), '팀 교체', mean(subs), '득점', mean(score));
}

const prospects = Object.values(c.teams).flatMap(t => t.players.filter(p => p.age <= 23));
for (const minutes of [400,1200,1800,2600]) for (const focus of [false,true]) {
  const growth = [], shooting = [];
  for (const prospect of prospects) for (let seed = 1; seed <= 8; seed++) {
    const p = structuredClone(prospect);
    if (focus) {
      p.plan = { team: team.id, drill: 'shooting' };
      for (let i=0;i<160;i++) practice(p,team);
    }
    develop(makeRng(seed*7919),p,{minutes, intensity:'normal', staff:1});
    applyPractice(p,minutes);
    growth.push(ovrOf(p) - ovrOf(prospect));
    shooting.push(p.ratings.tp - prospect.ratings.tp);
  }
  console.log(prospects.length, '명', minutes, focus ? '슈팅' : '균형', '종합 변화', mean(growth), '3점 변화', mean(shooting));
}
