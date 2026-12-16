// 사용법: node scripts/release/era-start.ts [시드…]
// 가상 세계의 시작 보정(RELEASE_PLAN.md 4.1절 '시대'): 실제 팩의 세계를 2026-27 개막까지 무인으로 돌려, 그 세계가 배운 시대 보정(era)과
// 개막 로스터의 눈금(종합 분포, 나이 분포, 구단 상위 8명 평균)을 시드마다 낸다. 이름 없는 숫자만 낸다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, simulateSeason, teamStrength, allPlayers } from '../../src/game/nba/league.ts';
import { ovrOf } from '../../src/game/nba/player.ts';

const seeds = process.argv.slice(2).map(Number);
for (const seed of seeds.length ? seeds : [1, 2, 3]) {
  const c = createNbaCareer({ seed, lastSeason: 2026 });
  while (c.season < 2026 && !c.finished) simulateSeason(c);
  const ps = allPlayers(c);
  const ovrs = ps.map(ovrOf).sort((a, b) => b - a);
  const q = (x: number) => ovrs[Math.floor(x * (ovrs.length - 1))];
  const ages: Record<number, number> = {};
  for (const p of ps) ages[p.age] = (ages[p.age] ?? 0) + 1;
  const tops = Object.values(c.teams).map((t) => teamStrength(t)).sort((a, b) => b - a);
  const sal = ps.map((p) => p.contract.salary).sort((a, b) => b - a);
  console.log(JSON.stringify({
    seed, era: c.era, n: ps.length, fa: c.freeAgents.length,
    ovr: { top: ovrs.slice(0, 30), q: [0.02, 0.1, 0.25, 0.5, 0.75, 0.9].map(q), min: ovrs.at(-1) },
    ages, team: tops.map((x) => Math.round(x * 10) / 10),
    exp: ps.reduce((s, p) => s + p.exp, 0) / ps.length,
    salary: { top: sal.slice(0, 10), mean: sal.reduce((a, b) => a + b, 0) / sal.length, rookie: ps.filter((p) => p.contract.rookie).length },
    years: ps.reduce((m, p) => ({ ...m, [p.contract.years]: (m[p.contract.years] ?? 0) + 1 }), {} as Record<number, number>),
    pos: ps.reduce((m, p) => ({ ...m, [p.pos]: (m[p.pos] ?? 0) + 1 }), {} as Record<number, number>),
    peakGap: ps.reduce((s, p) => s + (p.curve.peak - ovrOf(p)), 0) / ps.length,
  }));
}
