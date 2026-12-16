// 사용법: node scripts/check/nba-data-check.ts [시즌 수, 기본 100]
// 1984-85 개막 로스터로 정규 시즌을 여러 번 돌려, 선수 데이터가 실제와 비슷하게 뛰는지 본다 (docs/NBA_PLAN.md 13.5).
//   - 보스턴·레이커스가 60승 안팎(55~66), 골든스테이트·인디애나가 하위권(아래 다섯 팀)
//   - 조던의 평균 득점 25~30
//   - 득점 상위 10명 가운데 실제 상위 10명이 6명 이상
// 엔진의 고교 판 계수 위에 NBA 규칙과 1984-85 리그 양상(src/game/nba/rules.ts)을 덧입힌다. 홈 이점은 있다.
// 부상·피로 누적·훈련 없이 매 경기 온전한 몸으로 뛴다. 더 자세한 분포는 scripts/nba/sim-detail.ts.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { join } from 'node:path';
import { makeRng } from '../../src/game/rng.ts';
import { simulateGame } from '../../src/game/match/engine.ts';
import { nbaOverall as overall } from '../../src/game/nba/player.ts';
import { readCsv } from '../nba/csv.ts';
import { applyNbaRules, buildTeam, FRANCHISES_1984, NAME_OF, simpleSchedule } from '../nba/sim-1984.ts';

applyNbaRules();
const SEASONS = Number(process.argv[2] ?? 100);
const DATA = join(import.meta.dirname, '../../data-src');
let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const fmt = (x: number, d = 1) => x.toFixed(d);

const franchises = FRANCHISES_1984;
const teams = Object.fromEntries(franchises.map((f) => [f.id, buildTeam(f.id)]));
const nameOf = NAME_OF;
const fixtures = simpleSchedule();

// ---- 실제 1984-85 ----
const real = readCsv(join(DATA, 'teams.csv')).filter((r) => r.season === '1984');
const realWins = Object.fromEntries(real.filter((r) => r.team !== 'LG').map((r) => [r.team, Number(r.w)]));
const lg = real.find((r) => r.team === 'LG')!;
const realSeasons = readCsv(join(DATA, 'seasons.csv')).filter((r) => r.season === '1984');
const realPpg = realSeasons.filter((r) => Number(r.g) >= 50).map((r) => ({ id: r.id, ppg: Number(r.pts) / Number(r.g) })).sort((a, b) => b.ppg - a.ppg);
const realTop10 = realPpg.slice(0, 10).map((x) => x.id);
const sum = (k: string) => realSeasons.reduce((s, r) => s + Number(r[k] || 0), 0);
const realLeague = {
  ppg: (Number(lg.ortg) * Number(lg.pace)) / 100, pace: Number(lg.pace),
  fgp: (sum('fg2m') + sum('fg3m')) / (sum('fg2a') + sum('fg3a')), tpa: sum('fg3a') / (23 * 82), ftp: sum('ftm') / sum('fta'), fta: sum('fta') / (23 * 82),
};

// ---- 돌리기 ----
const wins: Record<string, number[]> = Object.fromEntries(franchises.map((f) => [f.id, []]));
const stat = new Map<string, { gp: number; sec: number; pts: number; reb: number; ast: number }>();
const lgTot = { pts: 0, poss: 0, fgm: 0, fga: 0, tpa: 0, ftm: 0, fta: 0, games: 0 };
const t0 = Date.now();
for (let season = 0; season < SEASONS; season++) {
  const rng = makeRng(1000 + season);
  const w: Record<string, number> = Object.fromEntries(franchises.map((f) => [f.id, 0]));
  const gp: Record<string, number> = Object.fromEntries(franchises.map((f) => [f.id, 0]));
  for (const [home, away] of fixtures) {
    const g = simulateGame(teams[home], teams[away], { seed: rng.int(0, 2 ** 31) });
    w[g.winner === 'home' ? home : away]++;
    gp[home]++; gp[away]++;
    for (const box of g.box) {
      lgTot.pts += box.score; lgTot.poss += box.possessions; lgTot.games++;
      for (const p of box.players) {
        lgTot.fgm += p.fgm; lgTot.fga += p.fga; lgTot.tpa += p.tpa; lgTot.ftm += p.ftm; lgTot.fta += p.fta;
        if (!p.sec) continue;
        const s = stat.get(p.id) ?? { gp: 0, sec: 0, pts: 0, reb: 0, ast: 0 };
        s.gp++; s.sec += p.sec; s.pts += p.pts; s.reb += p.orb + p.drb; s.ast += p.ast;
        stat.set(p.id, s);
      }
    }
  }
  for (const f of franchises) wins[f.id].push((82 * w[f.id]) / gp[f.id]);
}
const secs = (Date.now() - t0) / 1000;

// ---- 결과 ----
console.log(`1984-85 정규 시즌 ${SEASONS}번 (${fixtures.length}경기씩, ${fmt(secs)}초)`);
console.log(`리그: 팀 득점 ${fmt(lgTot.pts / lgTot.games)} (실제 ${fmt(realLeague.ppg)}) · 포제션 ${fmt(lgTot.poss / lgTot.games)} (실제 ${fmt(realLeague.pace)}) · 야투 ${fmt(100 * lgTot.fgm / lgTot.fga)}% (실제 ${fmt(100 * realLeague.fgp)}%) · 3점 시도 ${fmt(lgTot.tpa / lgTot.games)} (실제 ${fmt(realLeague.tpa)}) · 자유투 ${fmt(lgTot.fta / lgTot.games)}개 ${fmt(100 * lgTot.ftm / lgTot.fta)}% (실제 ${fmt(realLeague.fta)}개 ${fmt(100 * realLeague.ftp)}%)`);

const table = franchises.map((f) => ({ id: f.id, sim: mean(wins[f.id]), real: realWins[f.id], ovr: mean(teams[f.id].players.slice(0, 8).map(overall)) })).sort((a, b) => b.sim - a.sim);
console.log('\n구단  승(이 세계)  실제  상위8 종합');
for (const t of table) console.log(`  ${t.id}  ${fmt(t.sim).padStart(5)}  ${String(t.real).padStart(4)}   ${fmt(t.ovr)}`);
const mx = mean(table.map((t) => t.sim)), my = mean(table.map((t) => t.real));
const r = table.reduce((s, t) => s + (t.sim - mx) * (t.real - my), 0) / Math.sqrt(table.reduce((s, t) => s + (t.sim - mx) ** 2, 0) * table.reduce((s, t) => s + (t.real - my) ** 2, 0));
console.log(`  실제 승수와의 상관 ${fmt(r, 2)} · 이 세계 최다 ${fmt(table[0].sim)}승 · 최소 ${fmt(table.at(-1)!.sim)}승`);

const lines = [...stat].map(([id, s]) => ({ id, name: nameOf.get(id) ?? id, ppg: s.pts / s.gp, mpg: s.sec / s.gp / 60, rpg: s.reb / s.gp, apg: s.ast / s.gp }))
  .filter((x) => x.mpg > 10).sort((a, b) => b.ppg - a.ppg);
const realOf = new Map(realPpg.map((x) => [x.id, x.ppg]));
console.log('\n득점 상위 15명: 이름 득점(실제) 출전 리바운드 어시스트');
for (const x of lines.slice(0, 15)) console.log(`  ${x.name.padEnd(10)} ${fmt(x.ppg)} (${realOf.has(x.id) ? fmt(realOf.get(x.id)!) : '-'})  ${fmt(x.mpg)}분  ${fmt(x.rpg)}  ${fmt(x.apg)}`);
const simTop10 = lines.slice(0, 10).map((x) => x.id);
const overlap = simTop10.filter((id) => realTop10.includes(id)).length;
const jordan = lines.find((x) => x.id === 'jordami01')!;
console.log(`  실제 상위 10명: ${realTop10.map((id) => nameOf.get(id)).join(', ')}`);

console.log('');
const at = (id: string) => table.findIndex((t) => t.id === id);
check(['BOS', 'LAL'].every((id) => { const s = table[at(id)].sim; return s >= 55 && s <= 66; }), `보스턴 ${fmt(table[at('BOS')].sim)}승 · 레이커스 ${fmt(table[at('LAL')].sim)}승 (55~66)`);
check(['GSW', 'IND'].every((id) => at(id) >= table.length - 5), `골든스테이트 ${at('GSW') + 1}위 · 인디애나 ${at('IND') + 1}위 (하위 다섯 팀)`);
check(jordan.ppg >= 25 && jordan.ppg <= 30, `조던 평균 ${fmt(jordan.ppg)}점 (25~30)`);
check(overlap >= 6, `득점 상위 10명 중 실제 상위 10명 ${overlap}명 (6명 이상)`);
process.exit(failed ? 1 : 0);
