// 숨은 성향을 이 세계에서 다시 맞춘다 (calibrate-tendencies.ts 다음 단계).
// 실제 시즌 재현으로 맞춘 성향은 그 시즌의 동료·능력치에 맞춘 값이라, 동료와 능력치(세계의 성장 곡선)가 다르고 AI 구단이 전술(골밑·외곽 중심)을 고르는
// 이 세계에서는 빗나간다 (조던 전성기 36분당 야투 시도 18.5개, 실제 21.7). 엔진이 슛을 능력치의 세제곱으로 나누어 능력치가 조금만 달라도 몫이 크게 바뀐다.
// 그래서 세계를 여러 개 돌려 실제 선수마다 시즌(실제와 같은 해)의 36분당 야투 시도·3점 비중·자유투 비율을 모으고, 실제와의 차이만큼 그 시즌의 성향을 고친다.
// 슛 욕심과 3점 성향은 리그 평균으로 나눠 수준을 건드리지 않는다 (세계의 페이스·3점 비중은 시대 배우기가 맡는다). 파울 얻어 내기는 실제 수준까지 맞춘다.
// 사용법: node scripts/nba/calibrate-world.ts [세계 수 10] [마지막 시즌 2025] [--dry: 재기만 한다]
//   한 번 돌린 뒤 build-data.ts로 데이터를 다시 만들고 되풀이한다 (한 번에 10분쯤). 세계의 시드는 101부터다 (확인 스크립트의 시드와 겹치지 않게)
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createNbaCareer, playDay } from '../../src/game/nba/league.ts';
import { seasonsOf, TENDENCIES, type TendPoint } from './build-data.ts';
import { AGE_BANDS } from './replay-season.ts';

// damp: 한 번에 고치는 비율, prior: 세계에서 뛴 시간(모든 세계의 합, 분)이 적으면 이만큼의 시간으로 덜 고친다 (적게 뛴 시즌의 우연을 좇지 않게)
export const WORLD_CAL = { damp: 0.8, prior: 1500, minReal: 300, minWorld: 300, seed: 101, floor: { fga: 0.5, tpa: 0.15, fta: 0.3 } };
const RANGE = { shots: [0.1, 12], threes: [0.01, 40], fouls: [0.1, 5] } as const; // calibrate-tendencies.ts와 같다
type Row = [string, number, number, number, number, number, number]; // [실제 id, 시즌, 나이, 초, 야투 시도, 3점 시도, 자유투 시도]

function world(seed: number, last: number): Row[] {
  const c = createNbaCareer({ seed, lastSeason: last });
  const rows: Row[] = [];
  while (!c.finished) {
    const before = c.phase;
    playDay(c);
    if (before === 'regular' && c.phase === 'playoffs')
      for (const t of Object.values(c.teams)) for (const p of t.players) if (p.realId && p.stats.sec > 0) rows.push([p.realId, c.season, p.age, p.stats.sec, p.stats.fga, p.stats.tpa, p.stats.fta]);
  }
  return rows;
}

if (!isMainThread) parentPort!.postMessage(world(workerData.seed, workerData.last));
else if (import.meta.main) {
  const n = Number(process.argv[2] ?? 10), last = Number(process.argv[3] ?? 2025), dry = process.argv.includes('--dry');
  const t0 = Date.now();
  const all: Row[][] = await Promise.all(Array.from({ length: n }, (_, i) => new Promise<Row[]>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { seed: WORLD_CAL.seed + i, last } });
    w.once('message', done);
    w.once('error', fail);
  })));
  // 시즌마다 모은다 (세계 n개의 합)
  const sum = new Map<string, { age: number; sec: number; fga: number; tpa: number; fta: number }>();
  for (const rows of all) for (const [id, season, age, sec, fga, tpa, fta] of rows) {
    const k = `${id}:${season}`;
    const e = sum.get(k) ?? sum.set(k, { age, sec: 0, fga: 0, tpa: 0, fta: 0 }).get(k)!;
    e.sec += sec; e.fga += fga; e.tpa += tpa; e.fta += fta;
  }
  const F = WORLD_CAL.floor;
  interface Cmp { id: string; season: number; age: number; w: number; min: number; real: { fga: number; tpa: number; fta: number }; sim: { fga: number; tpa: number; fta: number } }
  const cmp: Cmp[] = [];
  for (const [id, list] of seasonsOf) for (const s of list) {
    const e = sum.get(`${id}:${s.season}`);
    const mp = s.mp ?? 0, wmp = e ? e.sec / 60 / n : 0; // 세계 하나에 평균 몇 분
    if (!e || mp < WORLD_CAL.minReal || wmp < WORLD_CAL.minWorld / n) continue;
    const per = (x: number, m: number) => (36 * x) / m;
    cmp.push({
      id, season: s.season, age: s.age ?? e.age, w: Math.min(mp, wmp), min: e.sec / 60,
      real: { fga: per((s.fg2a ?? 0) + (s.fg3a ?? 0), mp), tpa: per(s.fg3a ?? 0, mp), fta: per(s.fta ?? 0, mp) },
      sim: { fga: per(e.fga, e.sec / 60), tpa: per(e.tpa, e.sec / 60), fta: per(e.fta, e.sec / 60) },
    });
  }
  const W = cmp.reduce((s, c) => s + c.w, 0);
  const wavg = (g: Cmp[], f: (c: Cmp) => number) => g.reduce((s, c) => s + c.w * f(c), 0) / Math.max(1, g.reduce((s, c) => s + c.w, 0));
  console.log(`세계 ${n}개 (시드 ${WORLD_CAL.seed}~, ${last}까지, ${((Date.now() - t0) / 1000).toFixed(0)}초): 실제 ${WORLD_CAL.minReal}분 넘게 뛴 선수·시즌 ${cmp.length}개`);
  for (const k of ['fga', 'tpa', 'fta'] as const) console.log(`  36분당 ${k}: 평균 절대 오차 ${wavg(cmp, (c) => Math.abs(c.sim[k] - c.real[k])).toFixed(2)} · 치우침 ${wavg(cmp, (c) => c.sim[k] - c.real[k]).toFixed(2)} (실제 평균 ${wavg(cmp, (c) => c.real[k]).toFixed(2)})`);
  console.log(`  나이대별 36분당 야투 시도 치우침: ${AGE_BANDS.map(([lo, hi]) => `${lo}~${hi}세 ${wavg(cmp.filter((c) => c.age >= lo && c.age <= hi), (c) => c.sim.fga - c.real.fga).toFixed(2)}`).join(' · ')}`);
  if (dry) process.exit(0);
  // 고치기
  const ratio = (c: Cmp) => ({
    shots: (c.real.fga + F.fga) / (c.sim.fga + F.fga),
    threes: ((c.real.tpa + F.tpa) / Math.max(1, c.real.fga)) / ((c.sim.tpa + F.tpa) / Math.max(1, c.sim.fga)),
    fouls: ((c.real.fta + F.fta) / Math.max(1, c.real.fga)) / ((c.sim.fta + F.fta) / Math.max(1, c.sim.fga)),
  });
  const rs = cmp.map((c) => ({ c, r: ratio(c) }));
  const lg = { shots: 0, threes: 0, fouls: 0 };
  for (const k of ['shots', 'threes'] as const) lg[k] = Math.exp(rs.reduce((s, x) => s + x.c.w * Math.log(x.r[k]), 0) / W);
  lg.fouls = 1;
  const tend: Record<string, TendPoint[]> = JSON.parse(readFileSync(TENDENCIES, 'utf8'));
  let changed = 0;
  for (const { c, r } of rs) {
    const pt = tend[c.id]?.find((x) => x[0] === c.season);
    if (!pt) continue;
    (['shots', 'threes', 'fouls'] as const).forEach((k, i) => {
      const [lo, hi] = RANGE[k];
      pt[3 + i] = Math.round(1000 * Math.min(hi, Math.max(lo, pt[3 + i] * (r[k] / lg[k]) ** (WORLD_CAL.damp * c.min / (c.min + WORLD_CAL.prior))))) / 1000;
    });
    changed++;
  }
  const ids = Object.keys(tend).sort();
  writeFileSync(TENDENCIES, '{\n' + ids.map((id) => `"${id}":${JSON.stringify(tend[id])}`).join(',\n') + '\n}\n');
  console.log(`  고친 선수·시즌 ${changed}개 (리그 평균 배율 슛 욕심 ${lg.shots.toFixed(3)}, 3점 ${lg.threes.toFixed(3)}) -> ${TENDENCIES}. build-data.ts로 데이터를 다시 만든다`);
}
