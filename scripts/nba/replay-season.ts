// 실제 시즌 재현: 그 시즌의 실제 로스터(구단·출전 시간)와 그 시즌의 실제 기량으로 시즌을 돌려, 선수마다의 36분당 기록을 실제와 견준다.
// 이 세계의 역사(드래프트·트레이드·동료)와 성장 모형을 빼고 '능력치와 숨은 성향이 실제 기록을 만들어 내는가'만 본다 (docs/PROGRESS.md '실제 시즌 재현').
// 사용법: node scripts/nba/replay-season.ts <시즌, 1990이면 1990-91> [반복 2] [--json 출력.json]
//   그 시즌의 능력치: 명세(data-real)로 만든 선수를 그 시즌의 실제 기록으로 정한 종합(build-data.ts targetOvr)까지 키우거나 줄인다.
//     전성기 나이를 넘긴 선수는 먼저 전성기까지 키운 뒤 줄인다 (자라는 모양과 늙는 모양이 다르다). 숨은 성향은 그 나이의 값이다 (player.ts ageTendencies).
//   출전: 구단마다 실제 경기당 출전 시간이 긴 13명을 그 순서로 세운다 (앞의 다섯이 선발). 지구력이 실제 출전 시간에서 왔으므로 시간은 엔진이 나눈다.
//   명세가 없는 선수(1984-85 개막 로스터에도 1985년 뒤 드래프트 풀에도 없는 선수)는 빠진다. 실제 출전 시간 가운데 명세가 있는 몫을 보인다.
//   경기: 구단마다 홈·원정으로 한 번씩 맞붙는 일정을 '반복'만큼 돌린다. 시대의 양상(페이스·3점·성공률)은 이 세계처럼 배운다 (rules.ts learnEra).
//   전술은 모두 기본(대인 수비, 고른 공격)이다.
// 숨은 성향을 시즌마다 맞추는 calibrate-tendencies.ts도 이 파일의 함수를 쓴다.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DRAFT_CLASSES } from '../../data-real/draft-classes.ts';
import { ROSTERS_1984 } from '../../data-real/rosters-1984.ts';
import { ovrOf, playerFromSpec, reachOvr } from '../../src/game/nba/player.ts';
import { applyNbaRules, learnEra, type EraAdjust, type LeagueAverages } from '../../src/game/nba/rules.ts';
import { leagueShape } from '../../src/game/nba/league.ts';
import { composites, simulateGame } from '../../src/game/match/engine.ts';
import type { EngineTeam, Tactics } from '../../src/game/types.ts';
import type { NbaPlayer, StatTotals } from '../../src/game/nba/types.ts';
import { seasonsOf, targetOvr } from './build-data.ts';
import type { SeasonLine } from './stats.ts';

export const REPLAY = { rotation: 13, learn: 3, minMp: 1000 }; // 구단마다 세우는 인원, 시대의 양상을 배우는 돌림 수(한 번에 반복 1), 견주는 선수의 실제 출전 시간
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const fx = (x: number, d = 1) => x.toFixed(d);

// ---------- 선수와 구단 ----------
const specs = new Map<string, (typeof ROSTERS_1984)[number] | (typeof DRAFT_CLASSES)[number]['prospects'][number]>();
for (const s of [...ROSTERS_1984, ...Object.values(DRAFT_CLASSES).flatMap((d) => d.prospects)]) specs.set(s.id, s);

// skill: 기량과 나이를 읽을 시즌 (없으면 그 시즌). 지난 시즌의 기량으로 이번 시즌의 로스터를 돌려 볼 때 쓴다 (ball-replay.ts)
function playerAt(season: number, at: SeasonLine, skill?: SeasonLine): NbaPlayer | null {
  const row = skill ?? at;
  const spec = specs.get(row.id);
  if (!spec) return null;
  const p = playerFromSpec(spec, { season, age: row.age ?? spec.age, exp: 0, contract: { salary: 0, years: 1 } });
  const target = Math.min(99, targetOvr(row.id, [{ s: row, w: 1 }]).ovr);
  const climb = (to: number, field: 'grow' | 'decay') => {
    for (let i = 0; i < 6 && (field === 'grow' ? ovrOf(p) < to - 0.5 : ovrOf(p) > to + 0.5); i++) reachOvr(p, to, field);
  };
  if ((row.age ?? 0) > p.curve.peakAge && target < p.curve.peak) { climb(p.curve.peak, 'grow'); climb(target, 'decay'); }
  else if (target >= ovrOf(p)) climb(target, 'grow');
  else climb(target, 'decay');
  return p;
}

export interface Replay {
  season: number;
  rows: Map<string, SeasonLine>; // 선수 id -> 그 시즌의 실제 기록 (한 선수에 한 줄)
  lineups: Map<string, NbaPlayer[]>;
  cover: number[]; // 구단마다 실제 출전 시간 가운데 명세가 있는 몫
  avgs: LeagueAverages;
  adjust: EraAdjust;
  tactics?: Map<string, Tactics>; // 구단마다의 전술 (없으면 기본: 대인 수비, 고른 공격)
}

export function setupSeason(season: number, skillOf?: (row: SeasonLine) => SeasonLine | undefined): Replay {
  const rows = new Map<string, SeasonLine>();
  for (const list of seasonsOf.values()) for (const s of list) if (s.season === season && (s.mp ?? 0) > 0) rows.set(s.id, s);
  const teams = new Map<string, { row: SeasonLine; p: NbaPlayer | null }[]>();
  for (const row of rows.values()) (teams.get(row.team) ?? teams.set(row.team, []).get(row.team)!).push({ row, p: playerAt(season, row, skillOf?.(row)) });
  const mpg = (r: SeasonLine) => (r.mp ?? 0) / Math.max(1, r.g ?? 1);
  const lineups = new Map<string, NbaPlayer[]>();
  const cover: number[] = [];
  for (const [id, list] of teams) {
    const all = list.reduce((s, x) => s + (x.row.mp ?? 0), 0);
    const used = list.filter((x) => x.p).sort((a, b) => mpg(b.row) - mpg(a.row)).slice(0, REPLAY.rotation);
    cover.push(used.reduce((s, x) => s + (x.row.mp ?? 0), 0) / all);
    lineups.set(id, used.map((x) => x.p!));
  }
  // 리그 평균 (league.ts leagueAverages와 같은 식: 구단마다 종합 상위 8명)
  const cs = [...lineups.values()].flatMap((ps) => [...ps].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 8).map(composites));
  const avg = (f: (x: ReturnType<typeof composites>) => number) => mean(cs.map(f));
  const avgs = { three: avg((x) => x.three), soft: avg((x) => x.defPerimeter - x.defInterior), passing: avg((x) => x.passing), blocking: avg((x) => x.blocking) };
  return { season, rows, lineups, cover, avgs, adjust: { pace: 1, three: 1, make: 0, two: 0 } };
}

// ---------- 시즌 ----------
const KEYS = ['sec', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov'] as const;
export type Line = Pick<StatTotals, (typeof KEYS)[number]> & { gp: number };
export function playSeason(r: Replay, reps: number, seed0: number, record?: Map<string, { w: number; l: number }>) {
  applyNbaRules(r.season, r.adjust, r.avgs);
  const lines = new Map<string, Line>();
  const ids = [...r.lineups.keys()];
  const team = (id: string): EngineTeam => ({ id, name: id, players: r.lineups.get(id)!, tactics: r.tactics?.get(id) ?? {} });
  let g = 0;
  for (let k = 0; k < reps; k++) for (const h of ids) for (const a of ids) {
    if (h === a) continue;
    const res = simulateGame(team(h), team(a), { seed: seed0 + 7919 * g++ });
    if (record) for (const [id, won] of [[h, res.winner === 'home'], [a, res.winner === 'away']] as const) {
      const t = record.get(id) ?? record.set(id, { w: 0, l: 0 }).get(id)!;
      if (won) t.w++; else t.l++;
    }
    for (const box of res.box) for (const x of box.players) {
      if (!x.sec) continue;
      const l = lines.get(x.id) ?? lines.set(x.id, { gp: 0, ...Object.fromEntries(KEYS.map((k) => [k, 0])) } as Line).get(x.id)!;
      l.gp++;
      for (const k of KEYS) l[k] += x[k];
    }
  }
  return lines;
}
// 시대의 양상을 이 세계처럼 배운다 (league.ts가 시즌마다 하는 일을 몇 번 되풀이한다)
// lock: 배우지 않고 기본값(1)에 묶어 둘 것 (calibrate-tendencies.ts는 3점 비중을 시대 보정 없이 선수의 3점 성향으로 맞춘다)
export function learnSeason(r: Replay, lock: ('three' | 'pace' | 'ft')[] = []) {
  for (let i = 0; i < REPLAY.learn; i++) {
    r.adjust = learnEra(r.adjust, r.season, leagueShape([...playSeason(r, 1, 100 * i + 1).values()] as unknown as StatTotals[]));
    for (const k of lock) r.adjust[k] = 1;
  }
}
export const realShape = (r: Replay) =>
  leagueShape([...r.rows.values()].map((x) => ({ sec: (x.mp ?? 0) * 60, pts: x.pts ?? 0, fgm: (x.fg2m ?? 0) + (x.fg3m ?? 0), fga: (x.fg2a ?? 0) + (x.fg3a ?? 0), tpm: x.fg3m ?? 0, tpa: x.fg3a ?? 0, fta: x.fta ?? 0, orb: x.orb ?? 0, drb: x.drb ?? 0, tov: x.tov ?? 0, stl: x.stl ?? 0, ast: x.ast ?? 0, blk: x.blk ?? 0 })) as unknown as StatTotals[]);

// ---------- 견주기 ----------
export interface Cmp { id: string; name: string; team: string; age: number; ovr: number; mp: number; w: number; real: Record<string, number>; sim: Record<string, number> }
export const STATS = ['pts', 'fga', 'tpa', 'fta', 'trb', 'ast', 'stl', 'blk', 'tov'] as const;
export function compare(r: Replay, sim: Map<string, Line>, minMp = REPLAY.minMp): Cmp[] {
  const out: Cmp[] = [];
  for (const [team, ps] of r.lineups) for (const p of ps) {
    const row = r.rows.get(p.id)!;
    const l = sim.get(p.id);
    if (!l || (row.mp ?? 0) < minMp) continue;
    const m = row.mp!, sm = l.sec / 60;
    const real: Record<string, number> = { pts: row.pts!, fga: (row.fg2a ?? 0) + (row.fg3a ?? 0), tpa: row.fg3a ?? 0, fta: row.fta ?? 0, trb: (row.orb ?? 0) + (row.drb ?? 0), ast: row.ast ?? 0, stl: row.stl ?? 0, blk: row.blk ?? 0, tov: row.tov ?? 0 };
    const sv: Record<string, number> = { pts: l.pts, fga: l.fga, tpa: l.tpa, fta: l.fta, trb: l.orb + l.drb, ast: l.ast, stl: l.stl, blk: l.blk, tov: l.tov };
    const r36 = Object.fromEntries(STATS.map((k) => [k, (36 * real[k]) / m])), s36 = Object.fromEntries(STATS.map((k) => [k, (36 * sv[k]) / Math.max(1, sm)]));
    r36.mpg = m / row.g!; s36.mpg = sm / l.gp;
    r36.ts = real.pts / (2 * (real.fga + 0.44 * real.fta)); s36.ts = sv.pts / Math.max(1, 2 * (sv.fga + 0.44 * sv.fta));
    r36.ppg = real.pts / row.g!; s36.ppg = l.pts / l.gp;
    // 가중치는 실제와 재현 출전 시간 가운데 작은 쪽: 재현에서 거의 못 뛴 선수의 36분당 기록은 운이 크다
    out.push({ id: p.id, name: p.name, team, age: row.age ?? 0, ovr: ovrOf(p), mp: m, w: Math.min(m, (sm * row.g!) / l.gp), real: r36, sim: s36 });
  }
  return out;
}
// 가중 상관 (재현에서 몇 분 못 뛴 선수의 36분당 기록이 상관을 흔들지 않게)
const corr = (xs: number[], ys: number[], ws: number[]) => {
  const W = ws.reduce((a, b) => a + b, 0);
  const mx = xs.reduce((s, x, i) => s + ws[i] * x, 0) / W, my = ys.reduce((s, y, i) => s + ws[i] * y, 0) / W;
  const sxy = xs.reduce((s, x, i) => s + ws[i] * (x - mx) * (ys[i] - my), 0), sxx = xs.reduce((s, x, i) => s + ws[i] * (x - mx) ** 2, 0), syy = ys.reduce((s, y, i) => s + ws[i] * (y - my) ** 2, 0);
  return sxy / Math.sqrt(sxx * syy);
};
// 기록마다: 치우침(재현 - 실제), 평균 절대 오차, 실제 평균, 실제와의 상관 (가중치 w)
export function errors(cmp: Cmp[], k: string) {
  const W = cmp.reduce((s, c) => s + c.w, 0);
  return {
    bias: cmp.reduce((s, c) => s + c.w * (c.sim[k] - c.real[k]), 0) / W,
    mae: cmp.reduce((s, c) => s + c.w * Math.abs(c.sim[k] - c.real[k]), 0) / W,
    avg: cmp.reduce((s, c) => s + c.w * c.real[k], 0) / W,
    corr: corr(cmp.map((c) => c.sim[k]), cmp.map((c) => c.real[k]), cmp.map((c) => c.w)),
  };
}
export const AGE_BANDS: [number, number][] = [[19, 22], [23, 25], [26, 29], [30, 33], [34, 45]];
export function ageBias(cmp: Cmp[], k: string) {
  return AGE_BANDS.map(([lo, hi]) => {
    const g = cmp.filter((c) => c.age >= lo && c.age <= hi);
    return { lo, hi, n: g.length, bias: g.reduce((s, c) => s + c.w * (c.sim[k] - c.real[k]), 0) / Math.max(1, g.reduce((s, c) => s + c.w, 0)) };
  });
}

// ---------- 명령 ----------
function main() {
  const season = Number(process.argv[2] ?? 1990);
  const reps = Number(process.argv[3] ?? 2);
  const jsonAt = process.argv.indexOf('--json');
  const r = setupSeason(season);
  learnSeason(r);
  const t0 = Date.now();
  const record = new Map<string, { w: number; l: number }>();
  const sim = playSeason(r, reps, 99991, record);
  const rs = realShape(r), ss = leagueShape([...sim.values()] as unknown as StatTotals[]);
  console.log(`${season}-${String((season + 1) % 100).padStart(2, '0')} 재현: 구단 ${r.lineups.size}개, 반복 ${reps} (${fx((Date.now() - t0) / 1000, 0)}초) · 실제 출전 시간 가운데 명세가 있는 몫 평균 ${fx(100 * mean(r.cover), 0)}% (가장 낮은 구단 ${fx(100 * Math.min(...r.cover), 0)}%)`);
  console.log(`리그 (재현/실제): 팀 득점 ${fx(ss.pts)}/${fx(rs.pts)} · 페이스 ${fx(ss.pace)}/${fx(rs.pace)} · 3점 비중 ${fx(100 * ss.threeRate)}/${fx(100 * rs.threeRate)}% · 3점 ${fx(100 * ss.threePct)}/${fx(100 * rs.threePct)}% · 2점 ${fx(100 * ss.twoPct)}/${fx(100 * rs.twoPct)}%`);
  // 구단: 82경기로 환산한 승수 (실제는 data-src/teams.csv)
  const realTeams = new Map(readFileSync(join(import.meta.dirname, '../../data-src/teams.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(',')).filter((x) => Number(x[0]) === season).map((x) => [x[1], (82 * Number(x[3])) / (Number(x[3]) + Number(x[4]))]));
  const tw = [...record].filter(([id]) => realTeams.has(id)).map(([id, t]) => ({ id, sim: (82 * t.w) / (t.w + t.l), real: realTeams.get(id)! }));
  const ones = tw.map(() => 1);
  console.log(`구단 승수 (82경기로 환산): 실제와의 상관 ${fx(corr(tw.map((t) => t.sim), tw.map((t) => t.real), ones), 2)} · 평균 절대 오차 ${fx(mean(tw.map((t) => Math.abs(t.sim - t.real))))}승 · 가장 어긋난 구단 ${[...tw].sort((a, b) => Math.abs(b.sim - b.real) - Math.abs(a.sim - a.real)).slice(0, 5).map((t) => `${t.id} ${fx(t.sim, 0)}/${fx(t.real, 0)}`).join(', ')}`);
  const cmp = compare(r, sim);
  console.log(`\n실제 ${REPLAY.minMp}분 넘게 뛴 ${cmp.length}명의 36분당 기록 (재현 - 실제, 실제·재현 출전 시간 가운데 작은 쪽으로 가중): 치우침 · 평균 절대 오차 · 실제와의 상관`);
  for (const k of [...STATS, 'ts', 'mpg'] as const) {
    const e = errors(cmp, k), d = k === 'ts' ? 3 : 2;
    console.log(`  ${k.padEnd(4)} 실제 평균 ${fx(e.avg, d).padStart(6)} · 치우침 ${(e.bias >= 0 ? '+' : '') + fx(e.bias, d)} · 오차 ${fx(e.mae, d)} (${fx((100 * e.mae) / e.avg, 0)}%) · 상관 ${fx(e.corr, 2)}`);
  }
  console.log(`나이대별 36분당 야투 시도 치우침: ${ageBias(cmp, 'fga').map((b) => `${b.lo}~${b.hi}세 ${(b.bias >= 0 ? '+' : '') + fx(b.bias, 2)}(${b.n}명)`).join(' · ')}`);
  const row = (c: Cmp) => `  ${c.name.padEnd(10)} ${c.team} ${String(c.age).padStart(2)}세 종합 ${c.ovr} | 경기당 ${fx(c.sim.ppg)}/${fx(c.real.ppg)}점 ${fx(c.sim.mpg)}/${fx(c.real.mpg)}분 | 36분당 득점 ${fx(c.sim.pts)}/${fx(c.real.pts)} 야투 ${fx(c.sim.fga)}/${fx(c.real.fga)} 3점 ${fx(c.sim.tpa)}/${fx(c.real.tpa)} 자유투 ${fx(c.sim.fta)}/${fx(c.real.fta)} 리바 ${fx(c.sim.trb)}/${fx(c.real.trb)} 어시 ${fx(c.sim.ast)}/${fx(c.real.ast)} TS ${fx(100 * c.sim.ts)}/${fx(100 * c.real.ts)}`;
  console.log('\n득점 상위 15명 (재현/실제):');
  for (const c of [...cmp].sort((a, b) => b.real.ppg - a.real.ppg).slice(0, 15)) console.log(row(c));
  console.log('\n36분당 득점이 가장 어긋난 8명 (어긋남 × 출전 시간):');
  for (const c of [...cmp].sort((a, b) => b.w * Math.abs(b.sim.pts - b.real.pts) - a.w * Math.abs(a.sim.pts - a.real.pts)).slice(0, 8)) console.log(row(c));
  if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1], JSON.stringify(cmp));
}
if (import.meta.main) main();
