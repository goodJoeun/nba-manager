// 사용법: node scripts/nba/sim-detail.ts [시즌 수, 기본 4] [구단 약칭 …]
//   구단 약칭을 주면 그 구단 선수들의 기록을 실제와 나란히 보여 준다 (예: node scripts/nba/sim-detail.ts 4 PHI BOS)
// 1984-85 개막 로스터로 정규 시즌을 여러 번 돌려, 경기 양상·팀 합계·선수 기록의 분포를 실제 1984-85와 견준다 (기록 조정용).
// 실제 리그·구단 합계와 트리플더블은 원본(data-src/raw/Player Totals.csv, scripts/nba/fetch-raw.ts로 받는다)에서 센다. 없으면 그 줄을 건너뛴다.
// 확인 스크립트(scripts/check/nba-data-check.ts)가 '맞는가'만 본다면, 이 스크립트는 '얼마나, 어디가 다른가'를 자세히 보여 준다.
//   - 정합성: 같은 시드의 재현성, 박스스코어의 합 (선수 득점 합 = 팀 득점, 6반칙 초과 없음, 출전 시간 합)
//   - 경기 양상: 점수·점수 차·연장·홈 승률, 팀 합계, 포제션(Basketball-Reference의 pace 공식으로 실제와 같은 식), 6반칙 퇴장, 트리플더블
//   - 구단: 승수와 실제, 팀 어시스트·리바운드와 실제
//   - 선수: 득점·리바운드·어시스트·스틸·블록·출전 시간의 상위와 실제와의 상관, 포지션별 36분당 기록
//   - 7전 4선승 시리즈
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeRng } from '../../src/game/rng.ts';
import { simulateGame } from '../../src/game/match/engine.ts';
import { nbaOverall as overall } from '../../src/game/nba/player.ts';
import { ROSTERS_1984 } from '../../data-real/rosters-1984.ts';
import { readCsv, type Row } from './csv.ts';
import { applyNbaRules, buildTeam, FRANCHISES_1984, NAME_OF, simpleSchedule } from './sim-1984.ts';
import type { BoxTeam, StatLine } from '../../src/game/types.ts';

const rules = applyNbaRules();
const SEASONS = Number(process.argv[2] ?? 4);
const SHOW_TEAMS = process.argv.slice(3);
const DATA = join(import.meta.dirname, '../../data-src');
const f = FRANCHISES_1984;
const teams = Object.fromEntries(f.map((x) => [x.id, buildTeam(x.id)]));
const fixtures = simpleSchedule();
const teamOf = new Map(ROSTERS_1984.map((s) => [s.id, s.teamId]));
const posOf = new Map(ROSTERS_1984.map((s) => [s.id, s.pos]));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const corr = (pairs: [number, number][]) => {
  const mx = mean(pairs.map((p) => p[0])), my = mean(pairs.map((p) => p[1]));
  return pairs.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / Math.sqrt(pairs.reduce((s, p) => s + (p[0] - mx) ** 2, 0) * pairs.reduce((s, p) => s + (p[1] - my) ** 2, 0));
};
const fx = (x: number, d = 1) => x.toFixed(d);

// Basketball-Reference의 포제션 추정 (pace 계산에 쓰는 식). 두 팀의 평균
type Totals = { fga: number; fgm: number; fta: number; orb: number; drb: number; tov: number };
const possOf = (a: Totals, b: Totals) => {
  const one = (t: Totals, o: Totals) => t.fga + 0.4 * t.fta - 1.07 * (t.orb / Math.max(1, t.orb + o.drb)) * (t.fga - t.fgm) + t.tov;
  return (one(a, b) + one(b, a)) / 2;
};
const totalsOf = (box: BoxTeam): Totals => box.players.reduce((t, p) => ({ fga: t.fga + p.fga, fgm: t.fgm + p.fgm, fta: t.fta + p.fta, orb: t.orb + p.orb, drb: t.drb + p.drb, tov: t.tov + p.tov }), { fga: 0, fgm: 0, fta: 0, orb: 0, drb: 0, tov: 0 });

// 1) 같은 시드는 같은 결과
{
  const a = simulateGame(teams.BOS, teams.LAL, { seed: 777 });
  const b = simulateGame(teams.BOS, teams.LAL, { seed: 777 });
  console.log(`[재현성] 같은 시드 두 번: ${a.score.home}-${a.score.away} / ${b.score.home}-${b.score.away} ${JSON.stringify(a.box) === JSON.stringify(b.box) ? '박스스코어 일치' : '불일치!'}`);
}

const K = ['sec', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf'] as const satisfies readonly (keyof StatLine)[];
type Line = Record<(typeof K)[number] | 'gp', number>;
const zero = (): Line => Object.fromEntries([...K, 'gp'].map((k) => [k, 0])) as Line;
const stat = new Map<string, Line>();
const scores: number[] = [], margins: number[] = [];
let games = 0, homeWins = 0, ot = 0, bad = 0, foulouts = 0, td = 0, g50 = 0, poss48 = 0;
let maxPts = { v: 0, who: '' };
const wins: Record<string, number[]> = Object.fromEntries(f.map((x) => [x.id, []]));
const teamTot: Record<string, Line> = Object.fromEntries(f.map((x) => [x.id, zero()]));
const lg = zero();
const pf: Record<string, number> = Object.fromEntries(f.map((x) => [x.id, 0])); // 득점
const pa: Record<string, number> = { ...pf }; // 실점
const gapBuckets: Record<string, [number, number]> = {};
const top8 = Object.fromEntries(f.map((x) => [x.id, mean(teams[x.id].players.slice(0, 8).map(overall))]));
const badNotes: string[] = [];
const starterMin: number[] = [];
let maxMin = 0;

const t0 = Date.now();
for (let s = 0; s < SEASONS; s++) {
  const rng = makeRng(5000 + s);
  const w: Record<string, number> = Object.fromEntries(f.map((x) => [x.id, 0]));
  const gp: Record<string, number> = Object.fromEntries(f.map((x) => [x.id, 0]));
  for (const [home, away] of fixtures) {
    const g = simulateGame(teams[home], teams[away], { seed: rng.int(0, 2 ** 31) });
    games++;
    const [hb, ab] = g.box;
    if (g.winner === 'home') homeWins++;
    w[g.winner === 'home' ? home : away]++; gp[home]++; gp[away]++;
    if (g.periods > 4) ot++;
    margins.push(Math.abs(hb.score - ab.score));
    pf[home] += hb.score; pa[home] += ab.score; pf[away] += ab.score; pa[away] += hb.score;
    const gameSec = 4 * rules.periodSeconds + (g.periods - 4) * 300;
    poss48 += (possOf(totalsOf(hb), totalsOf(ab)) * 2880) / gameSec;
    const gap = top8[home] - top8[away];
    const key = String(Math.min(8, Math.floor(Math.abs(gap) / 2) * 2));
    (gapBuckets[key] ??= [0, 0])[1]++;
    if ((gap > 0) === (g.winner === 'home')) gapBuckets[key][0]++;
    for (const box of g.box) {
      scores.push(box.score);
      // 정합성: 선수 득점 합 = 팀 득점, 득점 = 2점·3점·자유투, 출전 시간 합 = 5명 × 경기 시간
      const sumPts = box.players.reduce((a, p) => a + p.pts, 0);
      const sumSec = box.players.reduce((a, p) => a + p.sec, 0);
      let ok = sumPts === box.score;
      for (const p of box.players) {
        if (p.pts !== 2 * p.fgm + p.tpm + p.ftm) ok = false;
        if (p.fgm > p.fga || p.tpm > p.tpa || p.ftm > p.fta || p.tpm > p.fgm || p.tpa > p.fga) ok = false;
        if (p.pf > rules.foulOutLimit) ok = false;
      }
      if (Math.abs(sumSec - 5 * gameSec) > 5 && badNotes.length < 4) badNotes.push(`출전 시간 합 ${sumSec} (기대 ${5 * gameSec}, ${g.periods}피리어드)`);
      if (!ok) { bad++; if (badNotes.length < 4) badNotes.push(`박스 불일치: ${box.name} ${box.score} vs 합 ${sumPts}`); }
      const tt = teamTot[box.id!];
      tt.gp++;
      for (const p of box.players) {
        for (const k of K) { lg[k] += p[k]; tt[k] += p[k]; }
        if (!p.sec) continue;
        const st = stat.get(p.id) ?? zero();
        st.gp++;
        for (const k of K) st[k] += p[k];
        stat.set(p.id, st);
        if (p.pf >= rules.foulOutLimit) foulouts++;
        if ([p.pts, p.orb + p.drb, p.ast, p.stl, p.blk].filter((x) => x >= 10).length >= 3) td++;
        if (p.pts >= 50) g50++;
        if (p.pts > maxPts.v) maxPts = { v: p.pts, who: `${NAME_OF.get(p.id)} (${fx(p.sec / 60, 0)}분, 야투 ${p.fgm}/${p.fga})` };
        if (p.starter) starterMin.push(p.sec / 60);
        maxMin = Math.max(maxMin, p.sec / 60);
      }
    }
  }
  for (const x of f) wins[x.id].push((82 * w[x.id]) / gp[x.id]);
}
const secs = (Date.now() - t0) / 1000;

// ---- 실제 1984-85 ----
const realTeams = readCsv(join(DATA, 'teams.csv')).filter((r) => r.season === '1984');
const realWins = Object.fromEntries(realTeams.map((r) => [r.team, Number(r.w)]));
const realLg = realTeams.find((r) => r.team === 'LG')!;
const rs = readCsv(join(DATA, 'seasons.csv')).filter((r) => r.season === '1984');
// 원본의 선수별 합계 (이적한 선수는 구단마다 한 줄씩, 합친 줄 2TM·TOT는 뺀다). 구단 약칭은 게임 데이터에 맞춘다
const RAW = join(DATA, 'raw/Player Totals.csv');
const raw = existsSync(RAW) ? readCsv(RAW).filter((x) => x.season === '1985' && x.lg === 'NBA' && !/^(\dTM|TOT)$/.test(x.team)).map((x): Row => ({ ...x, team: x.team === 'PHO' ? 'PHX' : x.team })) : null;
const realGames = 23 * 82;
const sumOf = (k: string, team?: string) => (raw ?? []).filter((x) => !team || x.team === team).reduce((s, x) => s + Number(x[k] || 0), 0);
const realTot: Totals = { fga: sumOf('fga'), fgm: sumOf('fg'), fta: sumOf('fta'), orb: sumOf('orb'), drb: sumOf('drb'), tov: sumOf('tov') };
const perGame = (t: Totals): Totals => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v / realGames])) as Totals;
const realPoss = possOf(perGame(realTot), perGame(realTot));

const tg = games * 2;
console.log(`\n1984-85 정규 시즌 ${SEASONS}번 (${games}경기, ${fx(secs)}초)`);
console.log(`[정합성] 박스스코어 불일치 ${bad}건 ${badNotes.join(' / ')}`);
console.log(`\n[경기 양상] 팀 득점 평균 ${fx(mean(scores))} (실제 ${fx((Number(realLg.ortg) * Number(realLg.pace)) / 100)}) 표준편차 ${fx(sd(scores))} · 최저 ${Math.min(...scores)} 최고 ${Math.max(...scores)}`);
const share = (fn: (m: number) => boolean) => fx((100 * margins.filter(fn).length) / margins.length) + '%';
console.log(`  점수 차: 평균 ${fx(mean(margins))} · 5점 이내 ${share((m) => m <= 5)} · 20점 이상 ${share((m) => m >= 20)} · 30점 이상 ${share((m) => m >= 30)} · 최대 ${Math.max(...margins)}`);
console.log(`  연장 ${fx((100 * ot) / games)}% · 홈 승률 ${fx((100 * homeWins) / games)}%`);
// 엔진이 세는 공격권(box.possessions)은 쿼터 끝의 짧은 공격까지 세어 B-R의 pace보다 크게 나온다. 실제와 같은 식으로 견준다
console.log(`  포제션(B-R pace 식, 48분당) ${fx(poss48 / games)} · 실제 ${realLg.pace}${raw ? ` (선수 기록 합계로 같은 식을 쓰면 경기당 ${fx(realPoss)})` : ''}`);
const r = (k: keyof Line) => fx(lg[k] / tg);
const real = (k: string) => fx(sumOf(k) / realGames);
console.log(`  팀당 경기 평균: 야투 ${fx((lg.fgm) / tg)}/${fx(lg.fga / tg)} (${fx((100 * lg.fgm) / lg.fga)}%) · 3점 ${r('tpm')}/${r('tpa')} (${fx((100 * lg.tpm) / Math.max(1, lg.tpa))}%) · 자유투 ${r('ftm')}/${r('fta')} · 리바운드 ${fx((lg.orb + lg.drb) / tg)} (공격 ${r('orb')}) · 어시스트 ${r('ast')} · 스틸 ${r('stl')} · 블록 ${r('blk')} · 턴오버 ${r('tov')} · 파울 ${r('pf')}`);
if (raw) console.log(`  (실제 1984-85, 선수 기록 합계: 야투 ${fx(realTot.fgm / realGames)}/${fx(realTot.fga / realGames)} (${fx((100 * realTot.fgm) / realTot.fga)}%) · 3점 ${real('x3p')}/${real('x3pa')} · 자유투 ${real('ft')}/${real('fta')} · 리바운드 ${fx((realTot.orb + realTot.drb) / realGames)} (공격 ${real('orb')}) · 어시스트 ${real('ast')} · 스틸 ${real('stl')} · 블록 ${real('blk')} · 턴오버 ${real('tov')} · 파울 ${real('pf')})`);
console.log(`  6반칙 퇴장 경기당 ${fx(foulouts / games, 2)}명 · 트리플더블(득점·리바운드·어시스트·스틸·블록 가운데 셋) 시즌당 ${fx(td / SEASONS)}회${raw ? ` (실제 ${sumOf('trp_dbl')}회)` : ''} · 50점 이상 시즌당 ${fx(g50 / SEASONS)}회 · 한 경기 최다 ${maxPts.v}점 ${maxPts.who}`);
console.log(`  주전 평균 출전 ${fx(mean(starterMin))}분 · 한 경기 최장 ${fx(maxMin)}분`);

console.log(`\n[전력 차와 승률] 상위 8명 종합 평균의 차 → 강한 쪽 승률`);
for (const k of Object.keys(gapBuckets).sort((a, b) => +a - +b)) console.log(`  차 ${k}~${+k + 2}: ${fx((100 * gapBuckets[k][0]) / gapBuckets[k][1])}% (${gapBuckets[k][1]}경기)`);

console.log(`\n[구단] 승수 평균 (시즌별 최소~최대) 실제 · 상위 8명 종합 · 득실차(실제) · 어시스트(실제) · 리바운드(실제)`);
const tb = f.map((x) => ({ id: x.id, m: mean(wins[x.id]), lo: Math.min(...wins[x.id]), hi: Math.max(...wins[x.id]) })).sort((a, b) => b.m - a.m);
for (const t of tb) {
  const tt = teamTot[t.id];
  const rt = realTeams.find((x) => x.team === t.id)!;
  const [rf, ra] = [Number(rt.ortg), Number(rt.drtg)].map((x) => (x * Number(rt.pace)) / 100);
  console.log(`  ${t.id} ${fx(t.m).padStart(5)} (${fx(t.lo, 0)}~${fx(t.hi, 0)})  실제 ${String(realWins[t.id]).padStart(2)}  종합 ${fx(top8[t.id])}  득실 ${fx((pf[t.id] - pa[t.id]) / tt.gp).padStart(5)} (${fx(rf - ra).padStart(5)}) = ${fx(pf[t.id] / tt.gp)} (${fx(rf)}) - ${fx(pa[t.id] / tt.gp)} (${fx(ra)})  어시 ${fx(tt.ast / tt.gp)} (${fx(sumOf('ast', t.id) / 82)})  리바 ${fx((tt.orb + tt.drb) / tt.gp)} (${fx(sumOf('trb', t.id) / 82)})`);
}
const movOf = (id: string) => { const rt = realTeams.find((x) => x.team === id)!; return ((Number(rt.ortg) - Number(rt.drtg)) * Number(rt.pace)) / 100; };
console.log(`  득실차의 상관 ${fx(corr(f.map((x) => [(pf[x.id] - pa[x.id]) / teamTot[x.id].gp, movOf(x.id)])), 2)} · 표준편차 이 세계 ${fx(sd(f.map((x) => (pf[x.id] - pa[x.id]) / teamTot[x.id].gp)))} · 실제 ${fx(sd(f.map((x) => movOf(x.id))))}`);
console.log(`  실제 승수와의 상관 ${fx(corr(tb.map((t) => [t.m, realWins[t.id]])), 2)} · 승수 표준편차 이 세계 ${fx(sd(tb.map((t) => t.m)))} · 실제 ${fx(sd(tb.map((t) => realWins[t.id])))}`);
if (raw) {
  const teamAst = f.map((x): [number, number] => [teamTot[x.id].ast / teamTot[x.id].gp, sumOf('ast', x.id) / 82]);
  console.log(`  팀 어시스트: 표준편차 이 세계 ${fx(sd(teamAst.map((x) => x[0])))} · 실제 ${fx(sd(teamAst.map((x) => x[1])))} · 상관 ${fx(corr(teamAst), 2)}`);
}

// ---- 선수 ----
type Real = { g: number; min: number; pts: number; reb: number; ast: number; stl: number; blk: number };
const realOf = new Map<string, Real>();
for (const x of rs) {
  const g = Number(x.g);
  if (g < 40) continue;
  realOf.set(x.id, { g, min: Number(x.mp) / g, pts: Number(x.pts) / g, reb: (Number(x.orb) + Number(x.drb)) / g, ast: Number(x.ast) / g, stl: Number(x.stl) / g, blk: Number(x.blk) / g });
}
type Cat = keyof Real & ('pts' | 'reb' | 'ast' | 'stl' | 'blk' | 'min');
const lines = [...stat].map(([id, s]) => ({
  id, name: NAME_OF.get(id) ?? id, team: teamOf.get(id), pos: posOf.get(id) ?? 0, gp: s.gp / SEASONS, min: s.sec / s.gp / 60,
  pts: s.pts / s.gp, reb: (s.orb + s.drb) / s.gp, ast: s.ast / s.gp, stl: s.stl / s.gp, blk: s.blk / s.gp, fg: s.fgm / Math.max(1, s.fga), tpa: s.tpa / s.gp,
})).filter((x) => x.min > 12);
const cmp = (cat: Cat, n = 8) => {
  console.log(`\n[${cat} 상위] 이 세계 (실제)`);
  for (const x of [...lines].sort((a, b) => b[cat] - a[cat]).slice(0, n)) {
    const re = realOf.get(x.id);
    console.log(`  ${x.name.padEnd(12)} ${x.team} ${x.pos}  ${fx(x[cat])} (${re ? fx(re[cat]) : '-'})  ${fx(x.min)}분`);
  }
  const realTop = [...realOf].filter(([id]) => stat.has(id)).sort((a, b) => b[1][cat] - a[1][cat]).slice(0, n);
  console.log('  실제 상위: ' + realTop.map(([id, re]) => `${NAME_OF.get(id)} ${fx(re[cat])}→${fx(lines.find((l) => l.id === id)?.[cat] ?? 0)}`).join(', '));
  const pairs = lines.filter((l) => realOf.has(l.id) && l.min > 20).map((l): [number, number] => [l[cat], realOf.get(l.id)![cat]]);
  console.log(`  실제와의 상관 (20분 이상 ${pairs.length}명): ${fx(corr(pairs), 2)}`);
};
(['pts', 'reb', 'ast', 'stl', 'blk', 'min'] as const).forEach((c) => cmp(c));
{
  const top5 = (get: (id: string) => number | undefined) => {
    const by: Record<string, number[]> = {};
    for (const l of lines) { const v = get(l.id); if (v != null) (by[l.team!] ??= []).push(v); }
    return mean(Object.values(by).map((xs) => mean(xs.sort((a, b) => b - a).slice(0, 5))));
  };
  console.log(`[구단별 출전 상위 5명 평균] 이 세계 ${fx(top5((id) => lines.find((l) => l.id === id)!.min))}분 · 실제 ${fx(top5((id) => realOf.get(id)?.min))}분`);
}

console.log('\n[주요 선수 한 줄] 출전 득점/리바/어시/스틸/블록 야투% 3점시도 | 실제');
for (const id of ['jordami01', 'birdla01', 'johnsma02', 'abdulka01', 'malonmo01', 'olajuha01', 'thomais01', 'stockjo01', 'barklch01', 'eatonma01', 'sikmaja01', 'richami01']) {
  const x = lines.find((l) => l.id === id);
  const re = realOf.get(id);
  if (x) console.log(`  ${x.name.padEnd(12)} ${fx(x.min)}분 ${fx(x.pts)}/${fx(x.reb)}/${fx(x.ast)}/${fx(x.stl)}/${fx(x.blk)} 야투 ${fx(100 * x.fg)}% 3점 ${fx(x.tpa)}개  | ${re ? `${fx(re.min)}분 ${fx(re.pts)}/${fx(re.reb)}/${fx(re.ast)}/${fx(re.stl)}/${fx(re.blk)}` : '-'}`);
}

// 구단별 선수 표
for (const id of SHOW_TEAMS) {
  console.log(`\n[${id}] 종합 출전 득점/리바/어시/스틸/블록 파울 | 실제`);
  for (const p of teams[id]?.players ?? []) {
    const s = stat.get(p.id);
    const re = realOf.get(p.id);
    const per = (v: number) => fx(v / Math.max(1, s?.gp ?? 0));
    console.log(`  ${p.name.padEnd(12)} ${p.pos} ${overall(p)}  ${s ? `${fx(s.gp / SEASONS, 0)}경기 ${fx(s.sec / s.gp / 60)}분 ${per(s.pts)}/${per(s.orb + s.drb)}/${per(s.ast)}/${per(s.stl)}/${per(s.blk)} ${per(s.pf)}` : '-'}  | ${re ? `${re.g}경기 ${fx(re.min)}분 ${fx(re.pts)}/${fx(re.reb)}/${fx(re.ast)}/${fx(re.stl)}/${fx(re.blk)}` : '-'}`);
  }
}

// 포지션별 36분당 리바운드·어시스트·스틸 (실제는 1984-85 로스터 선수의 실제 기록, 포지션은 게임 데이터의 것)
{
  const by: Record<number, { reb: number; ast: number; stl: number; sec: number; rreb: number; rast: number; rstl: number; rmin: number }> = {};
  for (const [id, s] of stat) {
    const b = (by[posOf.get(id) ?? 0] ??= { reb: 0, ast: 0, stl: 0, sec: 0, rreb: 0, rast: 0, rstl: 0, rmin: 0 });
    b.reb += s.orb + s.drb; b.ast += s.ast; b.stl += s.stl; b.sec += s.sec;
  }
  for (const x of rs) {
    const pos = posOf.get(x.id);
    if (!pos) continue;
    const b = by[pos];
    b.rreb += Number(x.orb) + Number(x.drb); b.rast += Number(x.ast); b.rstl += Number(x.stl); b.rmin += Number(x.mp);
  }
  console.log('\n[포지션별 36분당] 리바운드·어시스트·스틸 이 세계 (실제)');
  for (const pos of [1, 2, 3, 4, 5]) {
    const b = by[pos];
    const per = (v: number, sec: number) => fx((36 * 60 * v) / sec);
    console.log(`  ${pos}번: 리바 ${per(b.reb, b.sec)} (${per(b.rreb, b.rmin * 60)}) · 어시 ${per(b.ast, b.sec)} (${per(b.rast, b.rmin * 60)}) · 스틸 ${per(b.stl, b.sec)} (${per(b.rstl, b.rmin * 60)})`);
  }
}

// 7전 4선승 시리즈 (2-2-1-1-1, 앞 팀이 홈 코트)
const series = (a: string, b: string, n = 300) => {
  const rng = makeRng(42);
  let aw = 0;
  const len: number[] = [];
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0, k = 0;
    while (x < 4 && y < 4) {
      const homeA = [0, 1, 4, 6].includes(k);
      const g = simulateGame(teams[homeA ? a : b], teams[homeA ? b : a], { seed: rng.int(0, 2 ** 31) });
      if ((g.winner === 'home') === homeA) x++; else y++;
      k++;
    }
    if (x === 4) aw++;
    len.push(k);
  }
  console.log(`  ${a} 대 ${b}: ${a} 시리즈 승률 ${fx((100 * aw) / n)}% · 평균 ${fx(mean(len))}경기`);
};
console.log('\n[7전 4선승 300번]');
series('BOS', 'LAL'); series('BOS', 'PHI'); series('BOS', 'IND'); series('LAL', 'DEN');
