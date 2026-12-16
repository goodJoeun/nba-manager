// 주요 스타 50명의 기록: AI 세계 여러 개를 1984-85부터 돌려 스타마다의 정규 시즌 경기당 기록을 모든 세계의 평균으로 모으고 실제 기록과 나란히 보인다.
//   - 스타: 실제 경력의 상으로 점수를 매긴 상위 50명 (올-NBA 1·2·3팀 5·3·1점, MVP 득표율 1.0에 5점, 올스타 1점).
//     1984-85 전의 상도 센다. 1984-85부터 실제로 5시즌을 못 뛴 선수(줄리어스 어빙·조지 거빈)는 세계에 남는 경력이 거의 없어 뺀다
//   - 전 경력: 1984-85부터 마지막 시즌까지 뛴 모든 정규 시즌의 합을 경기 수로 나눈다. 실제도 같은 시즌들만 센다 (카림·매직·버드는 앞 경력이 빠진다)
//   - 전성기: 25~31세 시즌만. 그 나이의 시즌이 실제로 없거나(카림) 한 시즌뿐인 선수는 전성기가 비어 있거나 한 시즌의 값이다
//   - 흔들림: 세계마다 잰 전 경력 득점의 표준편차
//   - 상은 세계 하나에 평균 몇 번인가. 실제 수상 자료가 있는 시즌까지만 양쪽을 센다 (지금은 2024-25까지). 실제 우승은 data/history.ts(정규 시즌을 뛴 우승 구단의 선수), 세계의 우승은 정규 시즌이 끝날 때 우승 구단에 있던 선수
// 사용법: node scripts/balance/nba-stars.ts [세계 수 40] [마지막 시즌 2025] [--json 파일: 스타의 시즌마다의 기록까지]  (코어 수보다 하나 적게 동시에 돌린다)
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createNbaCareer, playDay } from '../../src/game/nba/league.ts';
import { ovrOf } from '../../src/game/nba/player.ts';

export const STARS = { count: 50, seed: 501, minSeasons: 5, prime: [25, 31] as [number, number], points: { allNba1: 5, allNba2: 3, allNba3: 1, allStar: 1, mvp: 5 } as Record<string, number> };

const KEYS = ['gp', 'min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta'] as const;
type Tot = Record<(typeof KEYS)[number], number>;
interface Row extends Tot { id: string; season: number; age: number; ovr: number; mvp: boolean; allNba: boolean; title: boolean }

// ---------- 세계 ----------
function world(seed: number, last: number, ids: Set<string>): Row[] {
  const c = createNbaCareer({ seed, lastSeason: last });
  const rows: Row[] = [];
  let cur: { row: Row; pid: string; team: string }[] = [];
  while (!c.finished) {
    const before = c.phase;
    playDay(c);
    if (before === 'regular' && c.phase === 'playoffs')
      cur = Object.values(c.teams).flatMap((t) => t.players.filter((p) => p.realId && ids.has(p.realId) && p.stats.gp > 0).map((p) => {
        const s = p.stats;
        return { pid: p.id, team: t.id, row: {
          id: p.realId!, season: c.season, age: p.age, ovr: ovrOf(p), mvp: false, allNba: false, title: false,
          gp: s.gp, min: s.sec / 60, pts: s.pts, reb: s.orb + s.drb, ast: s.ast, stl: s.stl, blk: s.blk, tov: s.tov, fgm: s.fgm, fga: s.fga, tpm: s.tpm, tpa: s.tpa, ftm: s.ftm, fta: s.fta,
        } };
      }));
    if (before === 'playoffs' && c.phase !== 'playoffs') {
      const h = c.history.at(-1)!, best = new Set(h.awards.allNba.flat());
      for (const x of cur) rows.push({ ...x.row, mvp: h.awards.mvp === x.pid, allNba: best.has(x.pid), title: h.champion === x.team });
      cur = [];
    }
  }
  return rows;
}

// ---------- 재기 ----------
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const total = (rows: Tot[]) => Object.fromEntries(KEYS.map((k) => [k, sum(rows.map((r) => r[k]))])) as Tot;
export interface Line { seasons: number; gp: number; min: number; pts: number; reb: number; ast: number; stl: number; blk: number; tov: number; fg: number; tp: number; ft: number; ts: number; mvp: number; allNba: number; title: number }
// n: 세계 수 (실제는 1). 경기당 기록은 모든 세계의 합에서, 시즌·경기·상은 세계 하나의 평균으로
function lineOf(rows: Row[], n: number): Line | null {
  if (!rows.length) return null;
  const t = total(rows), pg = (k: keyof Tot) => t[k] / t.gp;
  return {
    seasons: rows.length / n, gp: t.gp / n, min: pg('min'), pts: pg('pts'), reb: pg('reb'), ast: pg('ast'), stl: pg('stl'), blk: pg('blk'), tov: pg('tov'),
    fg: t.fgm / t.fga, tp: t.tpm / Math.max(1, t.tpa), ft: t.ftm / Math.max(1, t.fta), ts: t.pts / (2 * (t.fga + 0.44 * t.fta)),
    mvp: rows.filter((r) => r.mvp).length / n, allNba: rows.filter((r) => r.allNba).length / n, title: rows.filter((r) => r.title).length / n,
  };
}

if (!isMainThread) {
  const ids = new Set<string>(workerData.ids);
  parentPort!.on('message', (seed: number) => parentPort!.postMessage({ seed, rows: world(seed, workerData.last, ids) }));
} else if (import.meta.main) {
  const nums = process.argv.slice(2).filter((a, i, all) => /^\d+$/.test(a) && !all[i - 1]?.startsWith('--')).map(Number);
  const n = nums[0] ?? 40, last = nums[1] ?? 2025;
  const opt = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  const { readCsv } = await import('../nba/csv.ts');
  const { toLine } = await import('../nba/stats.ts');
  const { REAL_SEASONS } = await import('../../data-real/history.ts');
  const DATA = join(import.meta.dirname, '../../data-src');

  // 실제 기록
  const real = new Map<string, Row[]>();
  for (const r of readCsv(join(DATA, 'seasons.csv'))) {
    const s = toLine(r), v = (x: number | null) => x ?? 0, h = REAL_SEASONS[s.season];
    if (s.season < 1984 || s.season > last || !v(s.g)) continue;
    (real.get(s.id) ?? real.set(s.id, []).get(s.id)!).push({
      id: s.id, season: s.season, age: v(s.age), ovr: 0, mvp: h?.mvp === s.id, allNba: !!h?.allNba.flat().includes(s.id), title: !!h?.titles.includes(s.id),
      gp: v(s.g), min: v(s.mp), pts: v(s.pts), reb: v(s.orb) + v(s.drb), ast: v(s.ast), stl: v(s.stl), blk: v(s.blk), tov: v(s.tov),
      fgm: v(s.fg2m) + v(s.fg3m), fga: v(s.fg2a) + v(s.fg3a), tpm: v(s.fg3m), tpa: v(s.fg3a), ftm: v(s.ftm), fta: v(s.fta),
    });
  }
  // 스타 고르기
  const score = new Map<string, number>();
  for (const a of readCsv(join(DATA, 'awards.csv'))) {
    if (Number(a.season) > last || !STARS.points[a.award]) continue;
    score.set(a.id, (score.get(a.id) ?? 0) + STARS.points[a.award] * (a.award === 'mvp' ? Number(a.value) : 1));
  }
  const info = new Map(readCsv(join(DATA, 'players.csv')).map((p) => [p.id, p]));
  const stars = [...score].filter(([id]) => info.has(id) && (real.get(id)?.length ?? 0) >= STARS.minSeasons).sort((a, b) => b[1] - a[1]).slice(0, STARS.count).map(([id]) => id);

  // 세계 돌리기: 일꾼마다 한 세계씩 이어서
  const t0 = Date.now();
  const worlds = new Map<number, Row[]>();
  const queue = Array.from({ length: n }, (_, i) => STARS.seed + i);
  await Promise.all(Array.from({ length: Math.min(n, Math.max(1, availableParallelism() - 1)) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { ids: stars, last } });
    const next = () => { const seed = queue.shift(); if (seed === undefined) { void w.terminate(); done(); } else w.postMessage(seed); };
    w.on('message', (m: { seed: number; rows: Row[] }) => { worlds.set(m.seed, m.rows); process.stderr.write(`세계 ${worlds.size}/${n} (${((Date.now() - t0) / 1000).toFixed(0)}초)\n`); next(); });
    w.once('error', fail);
    next();
  })));

  const lastAward = Math.max(...Object.keys(REAL_SEASONS).map(Number).filter((y) => REAL_SEASONS[y].mvp));
  for (const r of [...worlds.values()].flat()) if (r.season > lastAward) r.mvp = r.allNba = r.title = false;
  const prime = (r: Row) => r.age >= STARS.prime[0] && r.age <= STARS.prime[1];
  const out = stars.map((id) => {
    const per = [...worlds.values()].map((rows) => rows.filter((r) => r.id === id));
    const all = per.flat(), rl = real.get(id)!;
    const ppg = per.filter((x) => x.length).map((x) => sum(x.map((r) => r.pts)) / sum(x.map((r) => r.gp)));
    const m = sum(ppg) / ppg.length;
    return {
      id, kr: info.get(id)!.kr, en: info.get(id)!.en, score: score.get(id)!, born: Number(info.get(id)!.birth.slice(0, 4)), active: Number(info.get(id)!.last) >= last,
      played: ppg.length, sim: lineOf(all, n)!, real: lineOf(rl, 1)!, simPrime: lineOf(all.filter(prime), n), realPrime: lineOf(rl.filter(prime), 1),
      spread: { sd: Math.sqrt(sum(ppg.map((x) => (x - m) ** 2)) / ppg.length), lo: Math.min(...ppg), hi: Math.max(...ppg) },
    };
  });

  // ---------- 보이기 ----------
  const f = (x: number | undefined, d = 1) => (x == null ? '-' : x.toFixed(d));
  const trio = (l: Line | null) => (l ? `${f(l.pts)} / ${f(l.reb)} / ${f(l.ast)}` : '-');
  console.log(`세계 ${n}개 (시드 ${STARS.seed}~${STARS.seed + n - 1}), 1984-85 ~ ${last}-${String(last + 1).slice(2)}, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  for (const [i, s] of out.entries())
    console.log(`${String(i + 1).padStart(2)} ${s.kr} | 전 경력 ${trio(s.sim)} (실제 ${trio(s.real)}) ±${f(s.spread.sd)} | 전성기 ${trio(s.simPrime)} (${trio(s.realPrime)}) | ${f(s.sim.seasons)}시즌 (${s.real.seasons}) · MVP ${f(s.sim.mvp)} (${s.real.mvp}) · 올-NBA ${f(s.sim.allNba)} (${s.real.allNba}) · 우승 ${f(s.sim.title)} (${s.real.title})`);
  const err = (k: keyof Line, p: boolean) => {
    const ps = out.map((s) => (p ? [s.simPrime, s.realPrime] : [s.sim, s.real]) as [Line | null, Line | null]).filter((x): x is [Line, Line] => !!x[0] && !!x[1] && x[1].seasons >= 2);
    const d = ps.map(([a, b]) => a[k] - b[k]);
    return { n: d.length, mae: sum(d.map(Math.abs)) / d.length, bias: sum(d) / d.length };
  };
  const errs = Object.fromEntries((['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fg', 'tp', 'ft', 'ts', 'seasons', 'gp', 'mvp', 'allNba', 'title'] as const).map((k) => [k, { career: err(k, false), prime: err(k, true) }]));
  for (const [k, e] of Object.entries(errs)) console.log(`  ${k}: 전 경력 평균 오차 ${f(e.career.mae, 3)} 치우침 ${f(e.career.bias, 3)} · 전성기 ${f(e.prime.mae, 3)} / ${f(e.prime.bias, 3)}`);
  const json = opt('--json');
  if (json) writeFileSync(json, JSON.stringify({ worlds: n, seed: STARS.seed, last, lastAward, stars: out, errs, rows: [...worlds].sort((a, b) => a[0] - b[0]), real: stars.map((id) => real.get(id)) }));
}
