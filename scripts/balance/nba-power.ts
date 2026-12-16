// 엔진에서 한 선수의 능력이 팀의 득실을 얼마나 움직이는가: NBA 판 종합(src/game/nba/player.ts NBA_OVR)의 몫을 여기서 잰다 (docs/NBA_PLAN.md 13.4)
// 사용법: node scripts/balance/nba-power.ts [변형 수 800] [변형마다 경기 수 500]
// 1984-85 개막 리그에서 전력이 가운데인 구단의 주전 한 명을 무작위 능력치의 선수로 바꿔 리그의 다른 구단들과 경기를 돌리고(1984·2016 규칙),
// 득실 변화를 공격 묶음·장기(가장 나은 슛의 knee 위 제곱)·수비 묶음·블록의 선형식으로 맞춘다. 두 규칙을 합친 몫이 NBA_OVR의 offense·star·defense·blocking이다.
// 능력치 묶음(공격 기술·수비 기술·운동 능력·리바운드와 블록)별 힘도 따로 보인다: 수비 기술(diq·mdf·tdf)의 힘은 작다 (13.4)
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { createNbaCareer, leagueAverages, rotationOf, teamStrength } from '../../src/game/nba/league.ts';
import { applyNbaRules } from '../../src/game/nba/rules.ts';
import { composites, simulateGame } from '../../src/game/match/engine.ts';
import { NBA_OVR, nbaOverall } from '../../src/game/nba/player.ts';
import { ARCHETYPE, RATING_KEYS } from '../../src/game/team/generate.ts';
import { makeRng } from '../../src/game/rng.ts';
import type { EngineTeam, Ratings } from '../../src/game/types.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
interface Job { season: number; from: number; to: number; games: number }
interface Row { v: number; pos: number; ratings: Ratings; comp: ReturnType<typeof composites>; ovr: number; margin: number; min: number; pts: number; fga: number; poss: number }

function run(job: Job): Row[] {
  const c = createNbaCareer({ seed: 1, lastSeason: 1985 });
  if (job.season !== 1984) applyNbaRules(job.season, undefined, leagueAverages(c));
  const teams = Object.values(c.teams);
  const sorted = [...teams].sort((a, b) => teamStrength(a) - teamStrength(b));
  const test = sorted[Math.floor(sorted.length / 2)];
  const opps = teams.filter((t) => t !== test).map((t): EngineTeam => ({ id: t.id, name: t.id, players: rotationOf(c, t, {}), tactics: t.tactics }));
  const base = rotationOf(c, test, {});
  const out: Row[] = [];
  for (let v = job.from; v < job.to; v++) {
    const rng = makeRng(1000 + v);
    let players = base;
    let pos = 0;
    let ratings = {} as Ratings;
    if (v >= 0) {
      pos = 1 + (v % 5);
      // 공격·수비·운동 능력·리바운드와 블록의 수준을 따로 뽑는다 (하나의 수준에서 뽑으면 공격과 수비가 함께 움직여 둘의 무게를 가를 수 없다)
      const lv = { o: 50 + rng.next() * 49, d: 50 + rng.next() * 49, p: 50 + rng.next() * 49, r: 50 + rng.next() * 49 };
      const group: Record<string, keyof typeof lv> = { ins: 'o', dnk: 'o', mid: 'o', tp: 'o', ft: 'o', oiq: 'o', drb: 'o', pss: 'o', diq: 'd', mdf: 'd', tdf: 'd', str: 'p', spd: 'p', jmp: 'p', hgt: 'p', end: 'p', reb: 'r' };
      for (const k of RATING_KEYS) ratings[k] = Math.round(clamp(lv[group[k]] + (k === 'ft' ? 8 : 0) + (ARCHETYPE[pos][k] ?? 0) + rng.gauss(0, 8), 5, 99));
      ratings.blk = Math.round(clamp(lv.r - 10 + 8 * (pos - 3) + rng.gauss(0, 8), 5, 99));
      const old = base[pos - 1];
      ratings.end = 80; // 지구력은 출전 시간을 정한다 (실제 출전 시간에서 바로 정하는 능력치). 모두 같게 두어 같은 시간을 뛰는 선수의 힘만 잰다
      const p = { ...old, pos, ratings, hidden: { consistency: 50 } };
      players = base.map((x, i) => (i === pos - 1 ? p : x));
    }
    const me: EngineTeam = { id: test.id, name: test.id, players, tactics: test.tactics };
    let margin = 0, min = 0, pts = 0, fga = 0, poss = 0;
    for (let g = 0; g < job.games; g++) {
      const opp = opps[g % opps.length];
      const home = g % 2 === 0;
      const r = simulateGame(home ? me : opp, home ? opp : me, { seed: 7919 * g + 13 });
      const mine = r.box[home ? 0 : 1], theirs = r.box[home ? 1 : 0];
      margin += mine.score - theirs.score;
      poss += mine.possessions;
      if (v >= 0) {
        const line = mine.players.find((x) => x.pos === pos && x.id === base[pos - 1].id);
        if (line) { min += line.sec / 60; pts += line.pts; fga += line.fga; }
      }
    }
    const n = job.games;
    out.push({ v, pos, ratings, comp: v >= 0 ? composites({ id: '', name: '', pos, ratings }) : ({} as never), ovr: v >= 0 ? nbaOverall({ id: '', name: '', pos, ratings }) : 0, margin: margin / n, min: min / n, pts: pts / n, fga: fga / n, poss: poss / n });
  }
  return out;
}

// 최소제곱 (정규방정식, 가우스 소거)
function lstsq(A: number[][], y: number[]) {
  const n = A[0].length;
  const M = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => A.reduce((t, a) => t + a[i] * a[j], 0)), A.reduce((t, a, r) => t + a[i] * y[r], 0)]);
  for (let c = 0; c < n; c++) {
    const p = M.slice(c).reduce((b, row, r) => (Math.abs(row[c]) > Math.abs(M[b][c]) ? r + c : b), c);
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; M[r] = M[r].map((x, j) => x - f * M[c][j]); }
  }
  return M.map((row, i) => row[n] / row[i]);
}
const r2 = (A: number[][], y: number[], c: number[]) => {
  const my = y.reduce((t, x) => t + x, 0) / y.length;
  return 1 - y.reduce((t, x, i) => t + (x - A[i].reduce((s, a, j) => s + a * c[j], 0)) ** 2, 0) / y.reduce((t, x) => t + (x - my) ** 2, 0);
};
const GROUP: Record<string, string[]> = { 공격: ['ins', 'dnk', 'mid', 'tp', 'oiq', 'drb', 'pss'], 수비: ['diq', 'mdf', 'tdf'], 운동: ['str', 'spd', 'jmp', 'hgt'], 리바운드: ['reb'] };
function features(x: Row) {
  const c = x.comp;
  const best = Math.max(c.rim, c.post, c.mid, c.three);
  const off = best * 0.6 + (c.ballHandling + c.passing) * 0.2;
  const def = Math.max(c.defInterior, c.defPerimeter) * 0.45 + Math.max(c.helpInterior, c.helpPerimeter) * 0.25 + c.rebounding * 0.3;
  return [off, Math.max(0, best - NBA_OVR.knee) ** 2, def, c.blocking, 1];
}
function measure(season: number, nv: number, games: number) {
  const w = Math.max(1, availableParallelism() - 1);
  const jobs: Job[] = [];
  // 기준(원래 선수 그대로)은 -1, 변형은 0..nv-1. 모든 줄이 같은 경기 시드를 써서 변형 사이의 차이에 경기 운이 덜 섞인다
  const all = [-1, ...Array.from({ length: nv }, (_, i) => i)];
  const per = Math.ceil(all.length / w);
  for (let i = 0; i < w; i++) {
    const part = all.slice(i * per, (i + 1) * per);
    if (part.length) jobs.push({ season, from: part[0], to: part.at(-1)! + 1, games });
  }
  return Promise.all(jobs.map((job) => new Promise<Row[]>((res, rej) => {
    const wk = new Worker(new URL(import.meta.url), { workerData: job });
    wk.on('message', res); wk.on('error', rej);
  }))).then((parts) => {
    const rows = parts.flat();
    const base = rows.find((x) => x.v < 0)!.margin;
    return rows.filter((x) => x.v >= 0).map((x) => ({ x, y: x.margin - base, season }));
  });
}

if (isMainThread) {
  const [nv, games] = [Number(process.argv[2] ?? 800), Number(process.argv[3] ?? 500)];
  const t0 = Date.now();
  const sets: { x: Row; y: number; season: number }[][] = [];
  for (const season of [1984, 2016]) sets.push(await measure(season, nv, games));
  const names = ['공격', '장기', '수비', '블록'];
  for (const [label, rows] of [['1984 규칙', sets[0]], ['2016 규칙', sets[1]], ['합쳐서', sets.flat()]] as const) {
    const A = rows.map((r) => features(r.x)), y = rows.map((r) => r.y), c = lstsq(A, y);
    console.log(`${label}: ${names.map((n, i) => `${n} ${c[i].toFixed(2)}`).join(' · ')} (R² ${r2(A, y, c).toFixed(3)})`);
    const lv = (x: Row, g: string) => GROUP[g].reduce((t, k) => t + x.ratings[k as keyof Ratings]! - (ARCHETYPE[x.pos][k as keyof Ratings] ?? 0), 0) / GROUP[g].length / 100;
    const B = rows.map((r) => [...Object.keys(GROUP).map((g) => lv(r.x, g)), 1]), d = lstsq(B, y);
    console.log(`  능력치 묶음 1.0당 득실: ${Object.keys(GROUP).map((g, i) => `${g} ${d[i].toFixed(2)}`).join(' · ')}`);
    const C = rows.map((r) => [r.x.ovr, 1]), e = lstsq(C, y);
    console.log(`  지금 종합 1당 득실 ${e[0].toFixed(3)} (R² ${r2(C, y, e).toFixed(3)})`);
  }
  console.log(`지금 NBA_OVR: 공격 ${NBA_OVR.offense} · 장기 ${NBA_OVR.star} · 수비 ${NBA_OVR.defense} · 블록 ${NBA_OVR.blocking} · ${((Date.now() - t0) / 1000).toFixed(0)}초`);
} else {
  const job = workerData as Job;
  parentPort!.postMessage(run(job));
}
