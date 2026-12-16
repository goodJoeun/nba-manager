// 사용법: node scripts/release/gen-measure.ts [시드…]
// 가상 세계 생성기가 만든 개막 세계의 눈금을 era-start.ts(실제 팩의 2026-27 개막)와 같은 꼴로 낸다
import { generateWorld } from '../../src/game/gen/world.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { checkPack } from '../../src/game/world/validate.ts';
import { createNbaCareer, teamStrength, allPlayers } from '../../src/game/nba/league.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { payroll } from '../../src/game/nba/contracts.ts';

const seeds = process.argv.slice(2).map(Number);
for (const seed of seeds.length ? seeds : [1, 2, 3]) {
  const t0 = Date.now();
  const pack = generateWorld({ seed });
  const ms = Date.now() - t0;
  const r = checkPack(JSON.parse(JSON.stringify(pack)));
  if (!r.ok) { console.log(r.errors.slice(0, 5)); process.exit(1); }
  openWorld(r.pack!);
  const c = createNbaCareer({ seed });
  const ps = allPlayers(c);
  const ovrs = ps.map(ovrOf).sort((a, b) => b - a);
  const q = (x: number) => ovrs[Math.floor(x * (ovrs.length - 1))];
  const ages: Record<number, number> = {};
  for (const p of ps) ages[p.age] = (ages[p.age] ?? 0) + 1;
  const tops = Object.values(c.teams).map((t) => teamStrength(t)).sort((a, b) => b - a);
  const sal = ps.map((p) => p.contract.salary);
  const pays = Object.values(c.teams).map(payroll).sort((a, b) => b - a);
  console.log(JSON.stringify({
    seed, ms, warnings: r.warnings, n: ps.length, fa: c.freeAgents.length, faTop: c.freeAgents.map(ovrOf).sort((a, b) => b - a).slice(0, 5),
    ovr: { top: ovrs.slice(0, 30), q: [0.02, 0.1, 0.25, 0.5, 0.75, 0.9].map(q), min: ovrs.at(-1) },
    ages, team: tops.map((x) => Math.round(x * 10) / 10),
    exp: ps.reduce((s, p) => s + p.exp, 0) / ps.length,
    salary: { mean: sal.reduce((a, b) => a + b, 0) / sal.length, rookie: ps.filter((p) => p.contract.rookie).length, payroll: [pays[0], pays[14], pays.at(-1)!].map((x) => Math.round(x * 100) / 100) },
    years: ps.reduce((m, p) => ({ ...m, [p.contract.years]: (m[p.contract.years] ?? 0) + 1 }), {} as Record<number, number>),
    pos: ps.reduce((m, p) => ({ ...m, [p.pos]: (m[p.pos] ?? 0) + 1 }), {} as Record<number, number>),
    peakGap: ps.reduce((s, p) => s + (p.curve.peak - ovrOf(p)), 0) / ps.length,
  }));
}
