// 사용법: node scripts/balance/nba-difficulty.ts [시즌 수, 기본 5] [게임 시드 수, 기본 2] [무작위 세계 수, 기본 2]
// 구단별 난이도(src/game/nba/difficulty.ts)의 몫을 잰다: 개막 때의 점수가 그 뒤 몇 시즌의 성적을 얼마나 맞히는가.
// 기본 세계와 무작위 세계를 AI 구단끼리만(감독 없이) 돌려, 구단마다 개막의 지금·앞날·여유와 시즌별 승률을 모은다.
// 세 가지를 섞는 몫을 바꿔 가며 '개막 점수 순위'와 '시즌 수 평균 승률 순위'의 순위 상관(스피어먼)을 견준다.
// 전력 하나(지금 1, 앞날 0, 여유 0)가 예전의 난이도다. 승률은 첫 해만, 둘째 해부터, 전체로 나눠 본다.
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { makeWorld } from '../../src/game/gen/warm.ts';
import { clubsOf, createNbaCareer, simulateSeason } from '../../src/game/nba/league.ts';
import { teamOutlook, type TeamOutlook } from '../../src/game/nba/difficulty.ts';
import type { WorldPack } from '../../src/game/world/pack.ts';

const SEASONS = Number(process.argv[2] ?? 5);
const SEEDS = Number(process.argv[3] ?? 2);
const RANDOM = Number(process.argv[4] ?? 2);

interface Row extends TeamOutlook { wins: number[] } // 시즌마다 승률
type League = Row[];

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const ranks = (xs: number[]) => { const o = xs.map((x, i) => [x, i] as const).sort((a, b) => b[0] - a[0]); const r = new Array<number>(xs.length); o.forEach(([, i], k) => { r[i] = k; }); return r; };
function spearman(a: number[], b: number[]) {
  const ra = ranks(a), rb = ranks(b), n = a.length;
  return 1 - (6 * ra.reduce((s, x, i) => s + (x - rb[i]) ** 2, 0)) / (n * (n * n - 1));
}
const zs = (xs: number[]) => { const m = mean(xs), sd = Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1; return xs.map((x) => (x - m) / sd); };

function run(pack: WorldPack, seed: number): League {
  const r = checkPack(JSON.parse(JSON.stringify(pack)));
  if (!r.ok) throw new Error(r.errors.join(' / '));
  openWorld(r.pack!);
  const c = createNbaCareer({ seed });
  const ids = clubsOf(c.season).map((x) => x.id);
  const rows = new Map(ids.map((id) => [id, { ...teamOutlook(c.teams[id]), wins: [] as number[] }]));
  for (let i = 0; i < SEASONS; i++) {
    simulateSeason(c);
    for (const s of c.history.at(-1)!.standings) rows.get(s.teamId)?.wins.push(s.wins / (s.wins + s.losses));
  }
  return [...rows.values()];
}

const leagues: { label: string; rows: League }[] = [];
const t0 = Date.now();
const def = JSON.parse(readFileSync('worlds/default.pack.json', 'utf8')) as WorldPack;
const worlds: [string, WorldPack][] = [['기본', def]];
for (let i = 1; i <= RANDOM; i++) { const s = 500 + i * 7919; worlds.push([`무작위 ${s}`, makeWorld({ seed: s })]); }
for (const [label, pack] of worlds) for (let s = 1; s <= SEEDS; s++) {
  leagues.push({ label: `${label} · 시드 ${s}`, rows: run(pack, s) });
  console.log(`${label} · 시드 ${s}: ${((Date.now() - t0) / 1000).toFixed(0)}초`);
}

const spans: [string, (w: number[]) => number][] = [['첫 해', (w) => w[0]], ['2년 차부터', (w) => mean(w.slice(1))], ['전체', mean]];
const grid: [number, number, number][] = [];
for (let n = 0; n <= 10; n++) for (let l = 0; l <= 10 - n; l++) grid.push([n / 10, l / 10, (10 - n - l) / 10]);
const score = (lg: League, [wn, wl, wr]: [number, number, number]) => {
  const zn = zs(lg.map((x) => x.now)), zl = zs(lg.map((x) => x.later)), zr = zs(lg.map((x) => x.room));
  return lg.map((_, i) => wn * zn[i] + wl * zl[i] + wr * zr[i]);
};
const rho = (w: [number, number, number], span: (w: number[]) => number) => mean(leagues.map(({ rows }) => spearman(score(rows, w), rows.map((x) => span(x.wins)))));

console.log(`\n리그 ${leagues.length}개 × ${SEASONS}시즌. 순위 상관 (리그 평균)`);
const show: [string, [number, number, number]][] = [['전력만 (예전)', [1, 0, 0]], ['앞날만', [0, 1, 0]], ['여유만', [0, 0, 1]], ['지금 .2 · 앞날 .8 (지금 쓰는 몫)', [0.2, 0.8, 0]]];
for (const [name, w] of show) console.log(`  ${name.padEnd(24)} ${spans.map(([k, f]) => `${k} ${rho(w, f).toFixed(3)}`).join(' · ')}`);
const [, total] = spans[2];
const best = [...grid].sort((a, b) => rho(b, total) - rho(a, total)).slice(0, 5);
console.log(`\n전체 승률을 가장 잘 맞히는 몫 (지금·앞날·여유):`);
for (const w of best) console.log(`  ${w.join(' · ')}  ${spans.map(([k, f]) => `${k} ${rho(w, f).toFixed(3)}`).join(' · ')}`);
