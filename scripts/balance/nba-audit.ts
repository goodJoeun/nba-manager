// 리그 전체 검수: AI 세계 여러 개를 1984-85부터 돌려 시즌 결과·선수 기록·플레이오프·슈퍼팀을 실제 역사와 같은 잣대로 견준다.
// 특정 선수·구단이 아니라 리그의 분포를 본다. 실제 값은 data-src(teams.csv·seasons.csv·awards.csv·playoffs.csv)에서 세계와 같은 함수로 잰다.
//   - 실제 종합은 그 시즌 기록으로 정한 값(build-data.ts targetOvr)이고, 세계의 종합은 그 시즌 능력치로 정한 값(ovrOf)이다
//   - playoffs.csv: Basketball-Reference의 시리즈 목록(1994~2025 플레이오프)에서 시드와 승패만 옮겼다. 시즌은 시작한 해다 (2024 = 2024-25)
//   - 실제는 직장 폐쇄 시즌(1998-99 50경기, 2011-12 66경기)과 2019-20·2020-21이 82경기가 아니다. 승수는 승률 × 82로 견준다
// 시대마다 세계 하나의 평균을 세계 수만큼 모아 평균과 범위(가장 낮은 세계 ~ 가장 높은 세계)를 보이고, 실제가 그 범위 밖이면 !!를 붙인다.
// 사용법: node scripts/balance/nba-audit.ts [세계 수 12] [마지막 시즌 2024] [--json 파일]  (12개를 동시에 돌려 4분쯤)
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createNbaCareer, playDay } from '../../src/game/nba/league.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { GAMES } from '../../src/game/nba/schedule.ts';

export const AUDIT = { seed: 1, eras: [[1984, 1993], [1994, 2003], [2004, 2013], [2014, 2024]] as [number, number][], playoffsFrom: 1993, qualify: 0.7, rated: { g: 40, mp: 1000 } };

interface TeamIn { id: string; pct: number; mov: number; seed?: number }
interface PlayerIn { id: string; team: string; age: number; pos: number; g: number; mp: number; pts: number; reb: number; ast: number; stl: number; blk: number; tov: number; fga: number; fta: number; tpa: number; ovr: number }
interface SeriesIn { round: number; ws: number; ls: number; ww: number; lw: number; bestOf: number } // 이긴 쪽·진 쪽의 시드와 승
export interface SeasonIn { season: number; games: number; ppg: number; home: number; teams: TeamIn[]; players: PlayerIn[]; series: SeriesIn[]; champion?: string; allNba: string[]; mvp?: string }

// ---------- 세계 ----------

export function world(seed: number, last: number): SeasonIn[] {
  const c = createNbaCareer({ seed, lastSeason: last });
  const out: SeasonIn[] = [];
  let cur: SeasonIn | null = null;
  while (!c.finished) {
    const before = c.phase;
    const series = c.playoffs?.series;
    playDay(c);
    if (before === 'regular' && c.phase === 'playoffs') {
      const st = Object.entries(c.standings);
      const gp = (id: string) => c.standings[id].w + c.standings[id].l;
      cur = {
        season: c.season, games: GAMES, allNba: [], series: [],
        ppg: st.reduce((s, [, r]) => s + r.pf, 0) / st.reduce((s, [id]) => s + gp(id), 0),
        home: st.reduce((s, [, r]) => s + r.homeW, 0) / st.reduce((s, [, r]) => s + r.homeW + r.homeL, 0),
        teams: st.map(([id, r]) => ({ id, pct: r.w / (r.w + r.l), mov: (r.pf - r.pa) / (r.w + r.l) })),
        players: Object.values(c.teams).flatMap((t) => t.players.filter((p) => p.stats.gp > 0).map((p) => ({
          id: p.id, team: t.id, age: p.age, pos: Math.round(p.pos), g: p.stats.gp, mp: p.stats.sec / 60, pts: p.stats.pts, reb: p.stats.orb + p.stats.drb,
          ast: p.stats.ast, stl: p.stats.stl, blk: p.stats.blk, tov: p.stats.tov, fga: p.stats.fga, fta: p.stats.fta, tpa: p.stats.tpa, ovr: ovrOf(p),
        }))),
      };
    }
    if (before === 'playoffs' && c.phase !== 'playoffs' && cur) {
      const h = c.history.at(-1)!;
      const seedOf = new Map(h.standings.map((x) => [x.teamId, x.seed ?? 0]));
      for (const t of cur.teams) t.seed = seedOf.get(t.id) || undefined;
      for (const s of c.playoffs?.series ?? series ?? []) {
        const hw = s.wins[0] > s.wins[1];
        const [w, l] = hw ? [s.high, s.low] : [s.low, s.high];
        cur.series.push({ round: s.round, ws: seedOf.get(w) ?? 0, ls: seedOf.get(l) ?? 0, ww: Math.max(...s.wins), lw: Math.min(...s.wins), bestOf: s.bestOf });
      }
      cur.champion = h.champion;
      cur.allNba = h.awards.allNba.flat();
      cur.mvp = h.awards.mvp;
      out.push(cur);
      cur = null;
    }
  }
  return out;
}

// ---------- 실제 ----------

// 우승 구단 (시작한 해, 구단 id는 franchises.ts의 것: 오클라호마시티는 SEA)
const CHAMPIONS: Record<number, string> = {
  1984: 'LAL', 1985: 'BOS', 1986: 'LAL', 1987: 'LAL', 1988: 'DET', 1989: 'DET', 1990: 'CHI', 1991: 'CHI', 1992: 'CHI', 1993: 'HOU', 1994: 'HOU',
  1995: 'CHI', 1996: 'CHI', 1997: 'CHI', 1998: 'SAS', 1999: 'LAL', 2000: 'LAL', 2001: 'LAL', 2002: 'SAS', 2003: 'DET', 2004: 'SAS', 2005: 'MIA',
  2006: 'SAS', 2007: 'BOS', 2008: 'LAL', 2009: 'LAL', 2010: 'DAL', 2011: 'MIA', 2012: 'MIA', 2013: 'SAS', 2014: 'GSW', 2015: 'CLE', 2016: 'GSW',
  2017: 'GSW', 2018: 'TOR', 2019: 'LAL', 2020: 'MIL', 2021: 'GSW', 2022: 'DEN', 2023: 'BOS', 2024: 'SEA',
};

async function real(first: number, last: number): Promise<SeasonIn[]> {
  const { readCsv } = await import('../nba/csv.ts');
  const { seasonsOf, targetOvr } = await import('../nba/build-data.ts');
  const DATA = join(import.meta.dirname, '../../data-src');
  const teams = readCsv(join(DATA, 'teams.csv')).filter((r) => r.team !== 'LG');
  const awards = readCsv(join(DATA, 'awards.csv'));
  const series = readCsv(join(DATA, 'playoffs.csv'));
  const out: SeasonIn[] = [];
  const lines = [...seasonsOf.values()].flat();
  for (let season = first; season <= last; season++) {
    const ts = teams.filter((r) => Number(r.season) === season);
    const gp = ts.map((r) => Number(r.w) + Number(r.l)).sort((a, b) => a - b);
    const ls = lines.filter((s) => s.season === season && (s.g ?? 0) > 0);
    const teamOf = new Map(ls.map((s) => [s.id, (s.teams || s.team).split('/').at(-1)!]));
    const mvps = awards.filter((a) => Number(a.season) === season && a.award === 'mvp').sort((a, b) => Number(b.value) - Number(a.value));
    const ser = series.filter((r) => Number(r.season) === season).map((r) => ({ round: Number(r.round), ws: Number(r.winner_seed), ls: Number(r.loser_seed), ww: Number(r.winner_wins), lw: Number(r.loser_wins), bestOf: 2 * Number(r.winner_wins) - 1 }));
    const fin = ser.find((s) => s.round === 4);
    const tw = ts.map((r) => ({ id: r.team, pct: Number(r.w) / (Number(r.w) + Number(r.l)), mov: ((Number(r.ortg) - Number(r.drtg)) * Number(r.pace)) / 100, seed: undefined as number | undefined }));
    const champ = CHAMPIONS[season];
    const ct = tw.find((t) => t.id === champ);
    if (ct && fin) ct.seed = fin.ws;
    out.push({
      season, games: gp[gp.length >> 1], home: NaN, series: ser, champion: champ,
      ppg: ts.reduce((s, r) => s + (Number(r.ortg) * Number(r.pace)) / 100, 0) / ts.length,
      teams: tw,
      players: ls.map((s) => ({
        id: s.id, team: teamOf.get(s.id)!, age: s.age ?? 27, pos: s.pos ?? 3, g: s.g ?? 0, mp: s.mp ?? 0, pts: s.pts ?? 0, reb: (s.orb ?? 0) + (s.drb ?? 0),
        ast: s.ast ?? 0, stl: s.stl ?? 0, blk: s.blk ?? 0, tov: s.tov ?? 0, fga: (s.fg2a ?? 0) + (s.fg3a ?? 0), fta: s.fta ?? 0, tpa: s.fg3a ?? 0,
        ovr: targetOvr(s.id, [{ s, w: 1 }]).ovr,
      })),
      allNba: awards.filter((a) => Number(a.season) === season && /^allNba[123]$/.test(a.award)).map((a) => a.id),
      mvp: mvps[0]?.id,
    });
  }
  return out;
}

// ---------- 재기 ----------

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : NaN);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const corr = (xs: number[], ys: number[]) => { const mx = mean(xs), my = mean(ys); return sum(xs.map((x, i) => (x - mx) * (ys[i] - my))) / Math.sqrt(sum(xs.map((x) => (x - mx) ** 2)) * sum(ys.map((y) => (y - my) ** 2))); };
const countBy = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };
const POS = ['', 'PG', 'SG', 'SF', 'PF', 'C'];

// 한 시즌을 재는 값들 (세계와 실제가 같은 함수를 쓴다)
export function measure(s: SeasonIn): Record<string, number> {
  const m: Record<string, number> = {};
  const wins = s.teams.map((t) => t.pct * 82), movs = s.teams.map((t) => t.mov);
  m['구단 승수 표준편차'] = sd(wins);
  m['최다승'] = Math.max(...wins);
  m['최소승'] = Math.min(...wins);
  m['60승 넘는 구단 수'] = wins.filter((w) => w >= 59.5).length;
  m['20승 아래 구단 수'] = wins.filter((w) => w <= 20.5).length;
  m['득실차 표준편차'] = sd(movs);
  m['가장 강한 구단의 득실 z'] = (Math.max(...movs) - mean(movs)) / sd(movs);
  m['경기당 득점'] = s.ppg;
  m['홈 승률'] = s.home;
  // 선수 기록 (리더는 구단 경기의 70% 넘게 뛴 선수)
  const q = s.players.filter((p) => p.g >= AUDIT.qualify * s.games);
  const pg = (p: PlayerIn, k: keyof PlayerIn) => (p[k] as number) / p.g;
  for (const [k, label] of [['pts', '득점'], ['reb', '리바운드'], ['ast', '어시스트'], ['stl', '가로채기'], ['blk', '블록']] as const) m[`${label} 1위`] = Math.max(...q.map((p) => pg(p, k)));
  m['25점 넘는 선수'] = q.filter((p) => pg(p, 'pts') >= 25).length;
  m['20점 넘는 선수'] = q.filter((p) => pg(p, 'pts') >= 20).length;
  m['리바운드 10개 넘는 선수'] = q.filter((p) => pg(p, 'reb') >= 10).length;
  m['어시스트 8개 넘는 선수'] = q.filter((p) => pg(p, 'ast') >= 8).length;
  m['출전 시간 1위'] = Math.max(...q.map((p) => p.mp / p.g));
  m['36분 넘게 뛴 선수'] = q.filter((p) => p.mp / p.g >= 36).length;
  m['한 경기 30분 넘는 선수'] = s.players.filter((p) => p.g >= 20 && p.mp / p.g >= 30).length / s.teams.length;
  const mp = sum(s.players.map((p) => p.mp));
  m['23세 아래의 출전 몫'] = sum(s.players.filter((p) => p.age <= 23).map((p) => p.mp)) / mp;
  m['32세 넘는 선수의 출전 몫'] = sum(s.players.filter((p) => p.age >= 32).map((p) => p.mp)) / mp;
  // 포지션별 36분당 (500분 넘게 뛴 선수, 출전 시간 가중)
  for (let pos = 1; pos <= 5; pos++) {
    const ps = s.players.filter((p) => p.pos === pos && p.mp >= 500), t = sum(ps.map((p) => p.mp));
    for (const [k, label] of [['pts', '득점'], ['reb', '리바운드'], ['ast', '어시스트'], ['blk', '블록'], ['tpa', '3점 시도']] as const) m[`${POS[pos]} 36분당 ${label}`] = (36 * sum(ps.map((p) => p[k]))) / t;
  }
  // 기량 분포와 스타 쏠림 (40경기·1,000분 넘게 뛴 선수)
  const rated = s.players.filter((p) => p.g >= AUDIT.rated.g && p.mp >= AUDIT.rated.mp).sort((a, b) => b.ovr - a.ovr);
  m['종합 1위'] = rated[0]?.ovr ?? NaN;
  m['종합 10위'] = rated[9]?.ovr ?? NaN;
  m['종합 90 넘는 선수'] = rated.filter((p) => p.ovr >= 90).length;
  m['종합 85 넘는 선수'] = rated.filter((p) => p.ovr >= 85).length;
  const top10 = countBy(rated.slice(0, 10).map((p) => p.team)), top20 = countBy(rated.slice(0, 20).map((p) => p.team));
  m['상위 10명 가운데 한 구단 최대'] = Math.max(...top10.values());
  m['상위 10명을 둘 넘게 가진 구단'] = [...top10.values()].filter((n) => n >= 2).length;
  m['상위 20명 가운데 한 구단 최대'] = Math.max(...top20.values());
  m['상위 20명을 셋 넘게 가진 구단'] = [...top20.values()].filter((n) => n >= 3).length;
  const teamOf = new Map(s.players.map((p) => [p.id, p.team]));
  const an = countBy(s.allNba.map((id) => teamOf.get(id) ?? '?').filter((t) => t !== '?'));
  m['올-NBA 가운데 한 구단 최대'] = an.size ? Math.max(...an.values()) : NaN;
  m['올-NBA를 둘 넘게 가진 구단'] = [...an.values()].filter((n) => n >= 2).length;
  // 구단 전력 (상위 8명 종합 평균, 20경기 넘게 뛴 선수)
  const str = s.teams.map((t) => mean(s.players.filter((p) => p.team === t.id && p.g >= 20).map((p) => p.ovr).sort((a, b) => b - a).slice(0, 8)));
  m['가장 강한 구단의 전력 z'] = (Math.max(...str) - mean(str)) / sd(str);
  m['전력과 승률의 상관'] = corr(str, s.teams.map((t) => t.pct));
  // 우승
  const champ = s.teams.find((t) => t.id === s.champion);
  if (champ) {
    m['우승 구단의 승률 순위'] = 1 + s.teams.filter((t) => t.pct > champ.pct).length;
    m['우승 구단의 승수'] = champ.pct * 82;
    m['우승 구단의 상위 10명 수'] = rated.slice(0, 10).filter((p) => p.team === champ.id).length;
    m['우승 구단의 올-NBA 수'] = an.get(champ.id) ?? 0;
  }
  const mvp = s.players.find((p) => p.id === s.mvp);
  if (mvp) m['MVP 나이'] = mvp.age;
  return m;
}

// 시즌을 넘는 값: 승률의 이어짐, 스타의 이적
export function across(list: SeasonIn[]): Record<number, Record<string, number>> {
  const out: Record<number, Record<string, number>> = {};
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i];
    const pa = new Map(a.teams.map((t) => [t.id, t.pct]));
    const both = b.teams.filter((t) => pa.has(t.id));
    const ra = a.players.filter((p) => p.g >= AUDIT.rated.g && p.mp >= AUDIT.rated.mp).sort((x, y) => y.ovr - x.ovr).slice(0, 10);
    const teamB = new Map(b.players.map((p) => [p.id, p.team]));
    const stay = ra.filter((p) => teamB.has(p.id));
    out[b.season] = {
      '전 시즌 승률과의 상관': corr(both.map((t) => pa.get(t.id)!), both.map((t) => t.pct)),
      '상위 10명 가운데 구단을 옮긴 선수': stay.filter((p) => teamB.get(p.id) !== p.team).length,
    };
  }
  return out;
}

// 플레이오프: 시리즈와 우승 왕조 (여러 시즌을 모아 센다)
export function playoffs(list: SeasonIn[]) {
  const ss = list.filter((s) => s.season >= AUDIT.playoffsFrom).flatMap((s) => s.series);
  const r: Record<string, number> = {};
  for (let round = 1; round <= 3; round++) {
    const xs = ss.filter((s) => s.round === round && s.ws !== s.ls);
    r[`${round}라운드 높은 시드가 이긴 비율`] = xs.filter((s) => s.ws < s.ls).length / xs.length;
  }
  const r1 = ss.filter((s) => s.round === 1 && Math.min(s.ws, s.ls) === 1);
  r['1번 시드가 1라운드에서 진 비율'] = r1.filter((s) => s.ws !== 1).length / r1.length;
  const seven = ss.filter((s) => s.bestOf === 7);
  for (let g = 4; g <= 7; g++) r[`7전 4승 시리즈가 ${g}경기에 끝난 비율`] = seven.filter((s) => s.ww + s.lw === g).length / seven.length;
  const finals = list.filter((s) => s.season >= AUDIT.playoffsFrom).map((s) => s.series.find((x) => x.round === 4)).filter((x) => !!x);
  for (const k of [1, 2, 3]) r[`우승 구단이 ${k}번 시드인 비율`] = finals.filter((f) => f.ws === k).length / finals.length;
  r['우승 구단이 4번 시드 아래인 비율'] = finals.filter((f) => f.ws >= 4).length / finals.length;
  r['파이널이 4경기에 끝난 비율'] = finals.filter((f) => f.ww + f.lw === 4).length / finals.length;
  // 왕조 (1984~)
  const champs = list.map((s) => s.champion ?? '');
  const titles = countBy(champs);
  let streak = 1, best = 1, repeats = 0, three = 0;
  for (let i = 1; i < champs.length; i++) {
    if (champs[i] === champs[i - 1]) { streak++; repeats++; if (streak === 3) three++; } else streak = 1;
    best = Math.max(best, streak);
  }
  r['우승한 구단 수'] = titles.size;
  r['한 구단의 최다 우승'] = Math.max(...titles.values());
  r['가장 긴 연속 우승'] = best;
  r['연속 우승(2연패 이상의 이어진 해)'] = repeats;
  r['3연패 횟수'] = three;
  return r;
}

// ---------- 보이기 ----------

const fx = (x: number) => (Math.abs(x) < 1 && x !== 0 && !Number.isInteger(x) ? x.toFixed(2) : x.toFixed(1));

function report(worlds: SeasonIn[][], realList: SeasonIn[]) {
  const per = (list: SeasonIn[]) => { const a = across(list); return list.map((s) => ({ season: s.season, m: { ...measure(s), ...(a[s.season] ?? {}) } })); };
  const W = worlds.map(per), R = per(realList);
  const keys = Object.keys(R[0].m).filter((k) => k !== '홈 승률').concat('홈 승률');
  const eraMean = (rows: { season: number; m: Record<string, number> }[], k: string, [lo, hi]: [number, number]) => mean(rows.filter((r) => r.season >= lo && r.season <= hi).map((r) => r.m[k]).filter((x) => Number.isFinite(x)));
  const flags: string[] = [];
  console.log(`\n시대별 평균: 세계 ${worlds.length}개의 평균 [가장 낮은 세계 ~ 가장 높은 세계] / 실제. 실제가 세계들의 범위 밖이면 !!`);
  console.log(['항목', ...AUDIT.eras.map(([a, b]) => `${a}~${b}`)].join(' | '));
  for (const k of [...new Set([...keys, ...Object.keys(W[0][1].m)])]) {
    const cells = AUDIT.eras.map((era) => {
      const ws = W.map((rows) => eraMean(rows, k, era)).filter((x) => Number.isFinite(x));
      const rv = eraMean(R, k, era);
      if (!ws.length) return '-';
      const lo = Math.min(...ws), hi = Math.max(...ws);
      const out = Number.isFinite(rv) && (rv < lo || rv > hi);
      if (out) flags.push(`${k} (${era[0]}~${era[1]}): 세계 ${fx(mean(ws))} [${fx(lo)}~${fx(hi)}], 실제 ${fx(rv)}`);
      return `${fx(mean(ws))} [${fx(lo)}~${fx(hi)}] / ${Number.isFinite(rv) ? fx(rv) : '-'}${out ? ' !!' : ''}`;
    });
    console.log([k, ...cells].join(' | '));
  }
  console.log(`\n플레이오프 (${AUDIT.playoffsFrom}~ 시즌의 시리즈, 왕조는 1984~): 세계 ${worlds.length}개의 평균 [범위] / 실제`);
  const P = worlds.map(playoffs), RP = playoffs(realList);
  for (const k of Object.keys(RP)) {
    const ws = P.map((x) => x[k]), lo = Math.min(...ws), hi = Math.max(...ws), out = RP[k] < lo || RP[k] > hi;
    if (out) flags.push(`${k}: 세계 ${fx(mean(ws))} [${fx(lo)}~${fx(hi)}], 실제 ${fx(RP[k])}`);
    console.log(`${k} | ${fx(mean(ws))} [${fx(lo)}~${fx(hi)}] / ${fx(RP[k])}${out ? ' !!' : ''}`);
  }
  console.log(`\n실제가 세계들의 범위 밖인 항목 ${flags.length}개:`);
  for (const f of flags) console.log(`  ${f}`);
  return { W, R, P, RP, flags };
}

if (!isMainThread && workerData?.audit) parentPort!.postMessage(world(workerData.seed, workerData.last)); // 다른 스크립트가 이 파일을 불러 쓰는 워커에서는 돌지 않는다
else if (import.meta.main) {
  const n = Number(process.argv[2] ?? 12), last = Number(process.argv[3] ?? 2024);
  const ji = process.argv.indexOf('--json');
  const t0 = Date.now();
  const [worlds, realList] = await Promise.all([
    Promise.all(Array.from({ length: n }, (_, i) => new Promise<SeasonIn[]>((done, fail) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { audit: true, seed: AUDIT.seed + i, last } });
      w.once('message', done);
      w.once('error', fail);
    }))),
    real(1984, last),
  ]);
  console.log(`세계 ${n}개 (시드 ${AUDIT.seed}~${AUDIT.seed + n - 1}, 1984-85 ~ ${last}-${String((last + 1) % 100).padStart(2, '0')}), ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  const res = report(worlds, realList);
  if (ji > 0) writeFileSync(process.argv[ji + 1], JSON.stringify({ worlds, real: realList, ...res }));
}
