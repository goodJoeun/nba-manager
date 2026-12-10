// 사용법: node scripts/nba/ball-replay.ts [첫 시즌 1985] [마지막 시즌 2025] [반복 2] [동시에 돌릴 수 8]
// 엔진이 볼 점유의 겹침을 이미 얼마나 셈하고 있는지 잰다 (NBA_PLAN 5.1절). 아무 파일도 쓰지 않는다.
//   시즌마다 그 시즌의 실제 로스터를 선수들의 **지난 시즌 기량**(과 그 나이의 숨은 성향)으로 돌린다. 지난 시즌 기량은 다른 짜임에서 낸 기록이라,
//   엔진이 낸 팀 공격은 '그 선수들을 모으면 엔진이 기대하는 공격'이다. 그것과 실제 팀 공격의 차이를 상위 셋의 hold 합(calibrate-ball.ts)과 견준다.
//   주도형이 모인 팀에서 실제가 엔진보다 낮으면 엔진은 겹침을 아직 덜 셈하고 있는 것이고, 차이가 없으면 이미 셈하고 있는 것이다.
//   팀 공격은 100번의 공격권당 득점(공격권 = 야투 시도 + 0.44 × 자유투 시도 - 공격 리바운드 + 턴오버)을 그 시즌 리그 평균에서 잰다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { learnSeason, playSeason, setupSeason } from './replay-season.ts';
import { seasonsOf } from './build-data.ts';
import type { SeasonLine } from './stats.ts';

interface TeamSim { season: number; team: string; ortg: number; ids: [string, number][] } // ids: 세운 선수와 실제 출전 시간
// 지난 시즌(없으면 두 시즌 전)에 500분 넘게 뛰었으면 그 시즌의 한 줄, 아니면(신인) 이번 시즌 것
const before = (row: SeasonLine) => {
  const list = seasonsOf.get(row.id) ?? [];
  return list.find((s) => s.season === row.season - 1 && (s.mp ?? 0) >= 500) ?? list.find((s) => s.season === row.season - 2 && (s.mp ?? 0) >= 500);
};
function replay(season: number, reps: number): TeamSim[] {
  const r = setupSeason(season, before);
  learnSeason(r);
  const sim = playSeason(r, reps, 31337);
  return [...r.lineups].map(([team, ps]) => {
    let pts = 0, poss = 0;
    for (const p of ps) { const l = sim.get(p.id); if (l) { pts += l.pts; poss += l.fga + 0.44 * l.fta - l.orb + l.tov; } }
    return { season, team, ortg: (100 * pts) / poss, ids: ps.map((p) => [p.id, r.rows.get(p.id)!.mp ?? 0]) };
  });
}

if (!isMainThread) {
  for (const season of workerData.seasons as number[]) parentPort!.postMessage(replay(season, workerData.reps));
} else if (import.meta.main) {
  const first = Number(process.argv[2] ?? 1985), last = Number(process.argv[3] ?? 2025), reps = Number(process.argv[4] ?? 2), n = Number(process.argv[5] ?? 8);
  const seasons = Array.from({ length: last - first + 1 }, (_, i) => last - i);
  const sims: TeamSim[] = [];
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(n, seasons.length) }, (_, i) => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { seasons: seasons.filter((_, j) => j % n === i), reps } });
    w.on('message', (res: TeamSim[]) => sims.push(...res));
    w.on('error', fail);
    w.on('exit', () => done());
  })));
  console.log(`${first}~${last} 시즌 ${sims.length}팀, 반복 ${reps} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);

  const { ps, prev, ols } = await import('./calibrate-ball.ts'); // 원본의 시즌은 끝나는 해다 (게임 시즌 + 1)
  const real = new Map(readFileSync(join(import.meta.dirname, '../../data-src/teams.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(',')).map((x) => [`${x[0]}|${x[1]}`, Number(x[7])]));
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const rows: { season: number; team: string; sim: number; real: number; top3: number; Dn: number; talent: number }[] = [];
  for (const season of seasons) {
    const list = sims.filter((t) => t.season === season && real.has(`${season}|${t.team}`));
    const ms = mean(list.map((t) => t.ortg)), mr = mean(list.map((t) => real.get(`${season}|${t.team}`)!));
    for (const t of list) {
      const traits = t.ids.map(([id, mp]) => ({ mp, t: prev(id, season + 1) ?? ps.get(`${id}|${season + 1}`) })).filter((x) => x.t);
      const total = traits.reduce((s, x) => s + x.mp, 0) / 5;
      rows.push({
        season, team: t.team, sim: t.ortg - ms, real: real.get(`${season}|${t.team}`)! - mr,
        top3: traits.map((x) => x.t!.hold * Math.min(1, x.mp / 2000)).sort((a, b) => b - a).slice(0, 3).reduce((s, v) => s + v, 0),
        Dn: traits.reduce((s, x) => s + (x.mp / total) * x.t!.hold * (1 - x.t!.offBall), 0),
        // 지난 시즌 OBPM의 합 (calibrate-ball.ts 3)과 같은 식: 출전이 적으면 -2 쪽으로 당긴다)
        talent: t.ids.reduce((s, [id, mp]) => { const b = prev(id, season + 1); return s + (mp / total) * (b ? (b.obpm * b.mp - 2 * 500) / (b.mp + 500) : -2); }, 0),
      });
    }
  }
  const show = (title: string, names: string[], f: ReturnType<typeof ols>) => {
    console.log(`\n${title}  (n=${f.n}, R²=${f.r2.toFixed(3)})`);
    names.forEach((nm, i) => console.log(`  ${nm.padEnd(22)} ${f.beta[i].toFixed(3).padStart(8)}  ±${f.se[i].toFixed(3)}  t=${(f.beta[i] / f.se[i]).toFixed(1)}`));
  };
  const y = rows.map((t) => t.real);
  const base = ols(rows.map((t) => [1, t.sim]), y);
  show('실제 팀 공격 ~ 엔진이 지난 시즌 기량으로 낸 팀 공격', ['절편', '엔진의 팀 공격'], base);
  const resid = y.map((v, i) => v - base.pred[i]);
  const se = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)) / Math.max(1, xs.length)); };
  console.log('\n상위 셋의 hold 합에 따른 팀 공격 (엔진 / 실제 / 엔진의 기대 대비 실제):');
  for (const [lo, hi] of [[0, 1.0], [1.0, 1.2], [1.2, 1.4], [1.4, 1.6], [1.6, 1.7], [1.7, 9]]) {
    const hit = rows.map((t, i) => [t, resid[i]] as const).filter(([t]) => t.top3 >= lo && t.top3 < hi);
    console.log(`  ${lo.toFixed(1)}~${hi > 2 ? '   ' : hi.toFixed(1)}: ${String(hit.length).padStart(4)}팀  엔진 ${mean(hit.map(([t]) => t.sim)).toFixed(2).padStart(6)}  실제 ${mean(hit.map(([t]) => t.real)).toFixed(2).padStart(6)}  차이 ${mean(hit.map(([, r]) => r)).toFixed(2).padStart(6)} (표준오차 ${se(hit.map(([, r]) => r)).toFixed(2)})`);
  }
  console.log('  가장 큰 열두 팀: ' + rows.map((t, i) => [t, resid[i]] as const).sort((a, b) => b[0].top3 - a[0].top3).slice(0, 12)
    .map(([t, r]) => `${t.season}-${String(t.season + 1).slice(2)} ${t.team} ${t.top3.toFixed(2)} (엔진 ${t.sim.toFixed(1)}, 실제 ${t.real.toFixed(1)}, ${r >= 0 ? '+' : ''}${r.toFixed(1)})`).join(', '));
  // 같은 잣대로 나란히: 지난 시즌 OBPM의 합(선수를 그냥 더한 기대)보다 팀 공격이 얼마나 나왔는가
  const fr = ols(rows.map((t) => [1, t.talent]), y), fs = ols(rows.map((t) => [1, t.talent]), rows.map((t) => t.sim));
  console.log(`
OBPM의 합으로 본 기대 대비 팀 공격 (OBPM 합 1점에 실제 ${fr.beta[1].toFixed(2)}점, 엔진 ${fs.beta[1].toFixed(2)}점). 엔진 쪽은 실제의 눈금으로 줄인 값도 함께:`);
  const k = fr.beta[1] / fs.beta[1];
  for (const [lo, hi] of [[0, 1.0], [1.0, 1.2], [1.2, 1.4], [1.4, 1.6], [1.6, 1.7], [1.7, 9]]) {
    const idx = rows.map((_, i) => i).filter((i) => rows[i].top3 >= lo && rows[i].top3 < hi);
    const r = idx.map((i) => y[i] - fr.pred[i]), e = idx.map((i) => rows[i].sim - fs.pred[i]);
    console.log(`  ${lo.toFixed(1)}~${hi > 2 ? '   ' : hi.toFixed(1)}: ${String(idx.length).padStart(4)}팀  실제 ${mean(r).toFixed(2).padStart(6)} (±${se(r).toFixed(2)})  엔진 ${mean(e).toFixed(2).padStart(6)} (±${se(e).toFixed(2)}), 줄이면 ${(k * mean(e)).toFixed(2)}`);
  }
  show('실제 ~ 엔진 + 상위 셋의 hold 합', ['절편', '엔진의 팀 공격', '상위 셋 - 1.5', '(상위 셋 - 1.5)²'], ols(rows.map((t) => { const v = t.top3 - 1.5; return [1, t.sim, v, v * v]; }), y));
  show('실제 ~ 엔진 + 오프볼 없는 점유', ['절편', '엔진의 팀 공격', 'Dn'], ols(rows.map((t) => [1, t.sim, t.Dn]), y));
}
