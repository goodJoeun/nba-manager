// 숨은 성향(슛 욕심 shots·3점 성향 threes·파울 얻어 내기 fouls)을 실제 시즌마다 맞춘다.
// 실제 시즌 재현(replay-season.ts)을 돌려, 선수마다 36분당 야투 시도·야투 가운데 3점 비중·야투에 대한 자유투 비율이 실제와 같아지게 성향을 고치기를 되풀이한다.
// 엔진이 슛을 나누는 방식(동료와의 몫, 전술, 풋백)을 손으로 셈하지 않고 엔진의 결과로 맞추므로, 그 시즌의 동료 속에서 그 선수가 실제로 쏜 만큼 쏜다.
// 슛 욕심은 동료와의 몫만 정하므로 리그 평균(출전 시간 가중 기하 평균)으로 나눠 수준을 그대로 둔다.
// 3점 성향과 파울 얻어 내기는 실제 수준까지 그대로 맞춘다. 3점은 시대의 양상(rules.ts eraTuning)이 정한 그 시즌의 기준 위에서 맞추고, 세계마다 배우는 3점 보정(learnEra의 three)은 1에 묶는다:
// 셈으로 정한 3점 성향은 실제 로스터에서 3점을 너무 많이 쏘아, 세계가 시즌마다 3점 비중을 0.5~0.9배로 깎아 맞추고 있었다.
// 결과는 data-src/tendencies.json에 시즌마다의 값으로 남기고, build-data.ts가 선수마다 나이에 따른 몇 점(명세의 byAge)으로 줄인다.
// 사용법: node scripts/nba/calibrate-tendencies.ts [첫 시즌 1984] [마지막 시즌 2026] [동시에 돌릴 수 8]  (10개로 3분쯤)
//   명세가 바뀌면(능력치·성장) 다시 돌린다. 이미 byAge가 있으면 그 값에서 시작하므로 다시 돌릴수록 조금씩 더 맞는다.
//   이 값은 게임의 세계에서 다시 맞춘다 (calibrate-world.ts). 이것을 다시 돌리면 세계에서 맞춘 것을 덮으므로, 그 뒤에 calibrate-world.ts도 다시 돌린다.
import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { learnSeason, playSeason, setupSeason, type Line } from './replay-season.ts';
import { TENDENCIES, type TendPoint } from './build-data.ts';
import type { SeasonLine } from './stats.ts';

export const CAL = {
  passes: 5, // 고치기를 되풀이하는 횟수
  reps: 3, // 한 번에 도는 시즌 수 (구단마다 홈·원정으로 한 번씩 맞붙는 일정)
  minMp: 300, // 실제와 재현 모두 이만큼 넘게 뛴 선수만 고친다
  floor: { fga: 0.5, tpa: 0.15, fta: 0.3 }, // 36분당 기록에 더하는 작은 값 (기록이 0인 선수가 한 번에 너무 크게 바뀌지 않게)
};
type Key = 'shots' | 'threes' | 'fouls';
// 성향의 범위: 데이터 빌드의 셈(SHOTS·THREES·FOULS)보다 넓다. 능력치가 낮은데 많이 쏘던 젊은 빅맨(신인 커즌스 4.6)이 셈의 상한(3)에 걸렸다
const RANGE: Record<Key, [number, number]> = { shots: [0.1, 12], threes: [0.01, 40], fouls: [0.1, 5] };
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
interface SeasonResult { season: number; points: Record<string, TendPoint>; before: Fit; after: Fit; secs: number }
interface Fit { fga: number; tpa: number; fta: number } // 36분당 평균 절대 오차 (가중)

function calibrate(season: number): SeasonResult {
  const t0 = Date.now();
  const r = setupSeason(season);
  learnSeason(r, ['three', 'ft']); // 파울 얻어 내기는 선수의 성향으로 맞추므로 시대의 파울 보정(learnEra의 ft)도 1에 묶는다
  const players = [...r.lineups.values()].flat();
  const per36 = (l: Line) => ({ min: l.sec / 60, fga: (36 * l.fga) / Math.max(1, l.sec / 60), tpa: (36 * l.tpa) / Math.max(1, l.sec / 60), fta: (36 * l.fta) / Math.max(1, l.sec / 60) });
  const real36 = (s: SeasonLine) => {
    const mp = s.mp ?? 0, fga = (s.fg2a ?? 0) + (s.fg3a ?? 0);
    return { min: mp, fga: (36 * fga) / mp, tpa: (36 * (s.fg3a ?? 0)) / mp, fta: (36 * (s.fta ?? 0)) / mp };
  };
  const F = CAL.floor;
  let before: Fit | null = null, after: Fit = { fga: 0, tpa: 0, fta: 0 };
  let weights = new Map<string, number>();
  for (let pass = 0; pass <= CAL.passes; pass++) {
    const sim = playSeason(r, CAL.reps, 5000 + 1000 * pass);
    const rows: { id: string; w: number; ratio: Record<Key, number>; err: Fit }[] = [];
    for (const p of players) {
      const row = r.rows.get(p.id)!, l = sim.get(p.id);
      if (!l || (row.mp ?? 0) < CAL.minMp) continue;
      const a = real36(row), b = per36(l);
      const w = Math.min(a.min, (b.min * (row.g ?? 1)) / l.gp);
      if (w < CAL.minMp) continue;
      rows.push({
        id: p.id, w,
        ratio: {
          shots: (a.fga + F.fga) / (b.fga + F.fga),
          threes: ((a.tpa + F.tpa) / Math.max(1, a.fga)) / ((b.tpa + F.tpa) / Math.max(1, b.fga)),
          fouls: ((a.fta + F.fta) / Math.max(1, a.fga)) / ((b.fta + F.fta) / Math.max(1, b.fga)),
        },
        err: { fga: Math.abs(b.fga - a.fga), tpa: Math.abs(b.tpa - a.tpa), fta: Math.abs(b.fta - a.fta) },
      });
    }
    const W = rows.reduce((s, x) => s + x.w, 0);
    const fit = { fga: 0, tpa: 0, fta: 0 };
    for (const k of ['fga', 'tpa', 'fta'] as const) fit[k] = rows.reduce((s, x) => s + x.w * x.err[k], 0) / W;
    if (!before) before = fit;
    after = fit;
    weights = new Map(rows.map((x) => [x.id, x.w]));
    if (pass === CAL.passes) break; // 마지막 돌림은 잴 뿐이다
    for (const k of ['shots', 'threes', 'fouls'] as const) {
      const lg = k !== 'shots' ? 1 : Math.exp(rows.reduce((s, x) => s + x.w * Math.log(x.ratio[k]), 0) / W);
      for (const x of rows) {
        const p = players.find((q) => q.id === x.id)!;
        p.hidden[k] = clamp((p.hidden[k] ?? 1) * (x.ratio[k] / lg), ...RANGE[k]);
      }
    }
  }
  const points: Record<string, TendPoint> = {};
  for (const p of players) {
    const w = weights.get(p.id);
    if (w == null) continue;
    const h = p.hidden, r2 = (x: number | undefined) => Math.round(1000 * (x ?? 1)) / 1000;
    points[p.id] = [season, r.rows.get(p.id)!.age ?? p.age, Math.round(w), r2(h.shots), r2(h.threes), r2(h.fouls)];
  }
  return { season, points, before: before!, after, secs: (Date.now() - t0) / 1000 };
}

if (!isMainThread) {
  for (const season of workerData.seasons as number[]) parentPort!.postMessage(calibrate(season));
} else if (import.meta.main) {
  const first = Number(process.argv[2] ?? 1984), last = Number(process.argv[3] ?? 2026), n = Number(process.argv[4] ?? 8);
  const seasons = Array.from({ length: last - first + 1 }, (_, i) => last - i); // 구단이 많은 뒤 시즌부터
  const out: Record<string, TendPoint[]> = {};
  const results: SeasonResult[] = [];
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(n, seasons.length) }, (_, i) => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { seasons: seasons.filter((_, j) => j % n === i) } });
    w.on('message', (res: SeasonResult) => {
      results.push(res);
      const f = (x: Fit) => `야투 ${x.fga.toFixed(2)} 3점 ${x.tpa.toFixed(2)} 자유투 ${x.fta.toFixed(2)}`;
      console.log(`${res.season}: 36분당 평균 절대 오차 ${f(res.before)} -> ${f(res.after)} (${Object.keys(res.points).length}명, ${res.secs.toFixed(0)}초)`);
    });
    w.on('error', fail);
    w.on('exit', () => done());
  })));
  for (const res of results.sort((a, b) => a.season - b.season)) for (const [id, pt] of Object.entries(res.points)) (out[id] ??= []).push(pt);
  const ids = Object.keys(out).sort();
  writeFileSync(TENDENCIES, '{\n' + ids.map((id) => `"${id}":${JSON.stringify(out[id])}`).join(',\n') + '\n}\n');
  console.log(`선수 ${ids.length}명, 시즌 ${results.length}개 -> ${TENDENCIES} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
}
