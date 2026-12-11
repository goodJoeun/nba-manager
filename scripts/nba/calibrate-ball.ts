// 사용법: node scripts/nba/calibrate-ball.ts
// 볼 점유 필요도(hold)와 오프볼 가치(offBall)의 추정식을 만들고, 그 효과가 실제 기록에 있는지와 크기를 잰다 (NBA_PLAN 5.1절).
// 게임에 드는 선수만이 아니라 원본(data-src/raw)의 모든 NBA 선수·시즌을 쓴다.
// --write를 붙이면 게임에 드는 선수(players.csv)의 전성기 값을 data-src/ball.json에 남긴다 (선수 id -> [hold, offBall]). build-data.ts가 명세에 옮겨 적는다.
//   1) 받아 넣은 야투 비율(1996-97부터 기록이 있다)을 그 전 시즌에도 쓰게 박스스코어로 맞춘다
//   2) hold·offBall을 셈하고, 손으로 매긴 50명의 등급과 견준다
//   3) 팀: 선수들의 지난 시즌 공격 기여(OBPM)의 합으로 본 기대보다 팀 공격이 얼마나 나왔는지를 점유의 합과 견준다
//   4) 선수: 동료들의 점유가 는 해에 효율(TS%)이 얼마나 바뀌는지, 그 폭이 hold × (1 - offBall)을 따르는지 본다
//   5) 시대별 구단의 상위 셋: 게임과 같은 잣대(선수마다 전성기 값 하나)로 잰 분포. AI 리그를 견주는 기준이다 (nba-lineup-check.ts)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { num, readCsv, type Row } from './csv.ts';
import { RAW_DIR } from './fetch-raw.ts';
import { posOf } from './stats.ts';

const FIRST = 1980; // 원본의 시즌은 끝나는 해다 (1980 = 1979-80). 3점슛이 생긴 해부터
const LAST = 2026; // 2026-27은 아직 치르는 중이라 뺀다
// 다른 스크립트(ball-replay.ts)가 선수의 값을 가져다 쓸 때는 찍지 않는다
const say = import.meta.main ? console.log : () => {};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const n0 = (v: string | undefined) => num(v ?? '') ?? 0;
const isMulti = (t: string) => /^\dTM$|^TOT$/.test(t);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1; };

// ---- 최소제곱 (계수, 표준오차, R²) ----
export function ols(X: number[][], y: number[]) {
  const n = X.length, k = X[0].length;
  const A = Array.from({ length: k }, () => new Array(2 * k).fill(0));
  const b = new Array(k).fill(0);
  for (let r = 0; r < n; r++) for (let i = 0; i < k; i++) {
    b[i] += X[r][i] * y[r];
    for (let j = 0; j < k; j++) A[i][j] += X[r][i] * X[r][j];
  }
  for (let i = 0; i < k; i++) A[i][k + i] = 1;
  for (let i = 0; i < k; i++) { // 가우스-조르당으로 역행렬
    let p = i;
    for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    const d = A[i][i];
    for (let j = 0; j < 2 * k; j++) A[i][j] /= d;
    for (let r = 0; r < k; r++) if (r !== i) { const f = A[r][i]; for (let j = 0; j < 2 * k; j++) A[r][j] -= f * A[i][j]; }
  }
  const inv = A.map((row) => row.slice(k));
  const beta = inv.map((row) => row.reduce((s, v, j) => s + v * b[j], 0));
  const pred = X.map((row) => row.reduce((s, v, j) => s + v * beta[j], 0));
  const sse = y.reduce((s, v, i) => s + (v - pred[i]) ** 2, 0);
  const my = mean(y);
  const sst = y.reduce((s, v) => s + (v - my) ** 2, 0);
  const s2 = sse / Math.max(1, n - k);
  return { beta, se: inv.map((row, i) => Math.sqrt(s2 * row[i])), r2: 1 - sse / sst, n, pred };
}
const showFit = (title: string, names: string[], f: ReturnType<typeof ols>) => {
  say(`\n${title}  (n=${f.n}, R²=${f.r2.toFixed(3)})`);
  names.forEach((nm, i) => say(`  ${nm.padEnd(26)} ${f.beta[i].toFixed(4).padStart(9)}  ±${f.se[i].toFixed(4)}  t=${(f.beta[i] / f.se[i]).toFixed(1)}`));
};

// ---- 읽기: 선수·시즌·구단 한 줄 ----
interface Stint {
  id: string; name: string; season: number; team: string; age: number; pos: number; mp: number;
  fg2: number; fg2a: number; fg3: number; fg3a: number; ft: number; fta: number; pts: number;
  usg: number; astp: number; orbp: number; obpm: number; ts: number;
  asd: number | null; // 받아 넣은 야투 비율 (기록)
  asdHat: number; hold: number; offBall: number; z: Record<string, number>;
}
const raw = (f: string) => readCsv(join(RAW_DIR, f)).filter((r) => r.lg === 'NBA' && +r.season >= FIRST && +r.season <= LAST);
const key = (r: Row) => `${r.player_id}|${r.season}|${r.team}`;
const adv = new Map(raw('Advanced.csv').map((r) => [key(r), r]));
const shoot = new Map(raw('Player Shooting.csv').map((r) => [key(r), r]));
const stints: Stint[] = [];
for (const r of raw('Player Totals.csv')) {
  if (isMulti(r.team)) continue;
  const a = adv.get(key(r));
  const mp = n0(r.mp);
  if (!a || mp < 200 || num(a.usg_percent) == null) continue;
  const s = shoot.get(key(r));
  const fg2 = n0(r.x2p), fg3 = n0(r.x3p);
  const a2 = s ? num(s.percent_assisted_x2p_fg) : null;
  const a3 = s ? num(s.percent_assisted_x3p_fg) : null;
  const asd = fg2 + fg3 > 0 && a2 != null && (fg3 === 0 || a3 != null) ? (fg2 * a2 + fg3 * (a3 ?? 0)) / (fg2 + fg3) : null;
  const fga = n0(r.x2pa) + n0(r.x3pa), fta = n0(r.fta), pts = n0(r.pts);
  stints.push({
    id: r.player_id, name: r.player, season: +r.season, team: r.team, age: n0(r.age), pos: posOf(r.pos), mp,
    fg2, fg2a: n0(r.x2pa), fg3, fg3a: n0(r.x3pa), ft: n0(r.ft), fta, pts,
    usg: n0(a.usg_percent), astp: n0(a.ast_percent), orbp: n0(a.orb_percent), obpm: n0(a.obpm),
    ts: fga + fta > 0 ? pts / (2 * (fga + 0.44 * fta)) : 0, asd, asdHat: 0, hold: 0, offBall: 0, z: {},
  });
}

// ---- 시즌 안에서의 z점수 (출전 500분 이상을 기준으로) ----
interface League { ts: number; fg3p: number; ftp: number; pts36: number }
const league = new Map<number, League>();
const bySeason = new Map<number, Stint[]>();
for (const s of stints) (bySeason.get(s.season) ?? bySeason.set(s.season, []).get(s.season)!).push(s);
for (const [season, list] of bySeason) {
  const sum = (f: (s: Stint) => number) => list.reduce((t, s) => t + f(s), 0);
  const lg: League = {
    ts: sum((s) => s.pts) / (2 * (sum((s) => s.fg2a + s.fg3a) + 0.44 * sum((s) => s.fta))),
    fg3p: sum((s) => s.fg3) / Math.max(1, sum((s) => s.fg3a)), ftp: sum((s) => s.ft) / sum((s) => s.fta),
    pts36: (36 * sum((s) => s.pts)) / sum((s) => s.mp),
  };
  league.set(season, lg);
  const feats: Record<string, (s: Stint) => number> = {
    par3: (s) => s.fg3a / Math.max(1, s.fg2a + s.fg3a),
    ftr: (s) => s.fta / Math.max(1, s.fg2a + s.fg3a),
    orbp: (s) => s.orbp,
    fg2p: (s) => s.fg2 / Math.max(1, s.fg2a),
    ftp: (s) => s.ft / Math.max(1, s.fta),
    // 3점 실력: 시도가 적으면 자유투에서 본 사전값 쪽으로 당긴다 (build-data.ts TP와 같은 생각)
    three: (s) => (s.fg3 + 400 * (lg.fg3p - 0.03 + 0.22 * (s.ft / Math.max(1, s.fta) - lg.ftp))) / (s.fg3a + 400) - lg.fg3p,
  };
  const base = list.filter((s) => s.mp >= 500);
  for (const [k, f] of Object.entries(feats)) {
    const m = mean(base.map(f)), d = sd(base.map(f));
    for (const s of list) s.z[k] = clamp((f(s) - m) / d, -3, 3);
  }
}

// ---- 1) 받아 넣은 야투 비율을 박스스코어로 맞춘다 ----
const asdX = (s: Stint) => [1, +(s.pos === 1), +(s.pos === 2), +(s.pos === 4), +(s.pos === 5), s.z.par3, s.z.orbp, s.z.ftr, s.astp / 10, s.usg / 10, s.z.fg2p];
const train = stints.filter((s) => s.asd != null && s.mp >= 1000);
const asdFit = ols(train.map(asdX), train.map((s) => s.asd!));
showFit('1) 받아 넣은 야투 비율 ~ 박스스코어 (1996-97부터, 1000분 이상)',
  ['절편', 'PG', 'SG', 'PF', 'C', '3점 시도 비율 z', '공격 리바운드 z', '자유투 비율 z', '어시스트 비율/10', '사용률/10', '2점 성공률 z'], asdFit);

// ---- 2) hold · offBall ----
// hold: 공을 쥐고 끝낸 공격의 몫 = 사용률 × (스스로 만든 슛의 비율) + 어시스트 비율의 몫
// offBall: 받아서 넣은 득점의 양(리그의 36분당 득점 대비) 반, 받아 쏘는 실력·마무리(가장 나은 쪽) 반
export const BALL = { assist: 0.35, holdScale: 50, volume: 0.9, skill: 0.25 };
for (const s of stints) {
  s.asdHat = clamp(asdX(s).reduce((t, v, i) => t + v * asdFit.beta[i], 0), 0.05, 0.98);
  const asd = s.asd ?? s.asdHat;
  s.hold = clamp((s.usg * (1 - asd) + BALL.assist * s.astp) / BALL.holdScale, 0, 1);
  const a2 = asd, lg = league.get(s.season)!; // 2점·3점을 따로 모르는 시즌은 같은 비율로 본다
  const assisted36 = (36 * a2 * (2 * s.fg2 + 3 * s.fg3)) / s.mp;
  const volume = clamp(assisted36 / lg.pts36 / BALL.volume, 0, 1);
  const shootZ = 0.6 * s.z.three + 0.4 * s.z.ftp + 0.3 * s.z.par3;
  const finishZ = 0.5 * s.z.orbp + 0.5 * s.z.fg2p;
  const skill = clamp(0.5 + BALL.skill * Math.max(shootZ, finishZ), 0, 1);
  s.offBall = clamp(0.5 * volume + 0.5 * skill, 0.05, 0.95);
}
{ // 기록이 있는 시즌에서, 추정한 비율로 셈한 hold가 기록으로 셈한 hold와 얼마나 같은가
  const both = stints.filter((s) => s.asd != null && s.mp >= 1000);
  const est = both.map((s) => clamp((s.usg * (1 - s.asdHat) + BALL.assist * s.astp) / BALL.holdScale, 0, 1));
  say(`\n   추정한 비율로 셈한 hold와 기록으로 셈한 hold의 상관: ${corr(est, both.map((s) => s.hold)).toFixed(3)}`);
}
function corr(a: number[], b: number[]) {
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
}
const ranks = (xs: number[]) => { const o = xs.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = new Array(xs.length); o.forEach(([, i], k) => (r[i] = k)); return r as number[]; };

// 선수·시즌 (구단을 옮긴 시즌은 출전 시간으로 가중)
export interface PS { id: string; name: string; season: number; age: number; mp: number; hold: number; offBall: number; obpm: number; usg: number; ts: number }
export const ps = new Map<string, PS>();
for (const s of stints) {
  const k = `${s.id}|${s.season}`;
  const p = ps.get(k) ?? ps.set(k, { id: s.id, name: s.name, season: s.season, age: s.age, mp: 0, hold: 0, offBall: 0, obpm: 0, usg: 0, ts: 0 }).get(k)!;
  for (const f of ['hold', 'offBall', 'obpm', 'usg', 'ts'] as const) p[f] = (p[f] * p.mp + s[f] * s.mp) / (p.mp + s.mp);
  p.mp += s.mp;
}
const career = new Map<string, PS[]>();
for (const p of ps.values()) (career.get(p.id) ?? career.set(p.id, []).get(p.id)!).push(p);
for (const list of career.values()) list.sort((a, b) => a.season - b.season);

// 손으로 매긴 50명 (2026-12-10). [이름, 볼 점유 등급 1~5, 오프볼 0 하 / 1 중 / 2 상]
const GRADES: [string, number, number][] = [
  ['James Harden', 5, 0], ['Luka Doncic', 5, 0], ['Russell Westbrook', 5, 0], ['Allen Iverson', 5, 0], ['Trae Young', 5, 0],
  ['Michael Jordan', 4, 2], ['LeBron James', 4, 1], ['Kobe Bryant', 4, 1], ['Dwyane Wade', 4, 1], ['Chris Paul', 4, 1], ['Steve Nash', 4, 1],
  ['Magic Johnson', 4, 0], ['Isiah Thomas', 4, 0], ['Kyrie Irving', 4, 2], ['Damian Lillard', 4, 1], ['Carmelo Anthony', 4, 1],
  ['Tracy McGrady', 4, 1], ['Giannis Antetokounmpo', 4, 1], ['Shai Gilgeous-Alexander', 4, 1], ['Derrick Rose', 4, 0], ['Dominique Wilkins', 4, 1],
  ['Larry Bird', 3, 2], ['Kevin Durant', 3, 2], ['Kawhi Leonard', 3, 2], ['Nikola Jokic', 3, 2], ['Hakeem Olajuwon', 3, 1], ["Shaquille O'Neal", 3, 1],
  ['Tim Duncan', 3, 2], ['Charles Barkley', 3, 1], ['Anthony Davis', 3, 2], ['Karl Malone', 3, 2], ['Patrick Ewing', 3, 1], ['Joel Embiid', 3, 1],
  ['Dirk Nowitzki', 3, 2], ['Jayson Tatum', 3, 2], ['John Stockton', 3, 1], ['Clyde Drexler', 3, 2], ['Kevin Garnett', 3, 2],
  ['Stephen Curry', 2, 2], ['Scottie Pippen', 2, 2], ['David Robinson', 2, 2], ['Chris Mullin', 2, 2], ['James Worthy', 2, 2], ['Kevin McHale', 2, 1],
  ['Chris Bosh', 2, 2], ['Ray Allen', 2, 2], ['Reggie Miller', 2, 2], ['Pau Gasol', 2, 2], ['Klay Thompson', 1, 2], ['Dennis Rodman', 1, 2],
];
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// 전성기의 값: 24~30세 시즌(1000분 이상)의 출전 시간 가중 평균
const primeOf = (list: PS[]) => {
  const in_ = list.filter((p) => p.age >= 24 && p.age <= 30 && p.mp >= 1000);
  const use = in_.length ? in_ : list;
  const w = use.reduce((t, p) => t + p.mp, 0);
  return { hold: use.reduce((t, p) => t + p.hold * p.mp, 0) / w, offBall: use.reduce((t, p) => t + p.offBall * p.mp, 0) / w };
};
{
  say('\n2) 손으로 매긴 50명과 추정값 (전성기 24~30세)');
  const byName = new Map<string, PS[]>();
  for (const list of career.values()) { const k = plain(list[0].name); if (!byName.has(k) || list.length > byName.get(k)!.length) byName.set(k, list); }
  const rows = GRADES.map(([name, g, o]) => ({ name, g, o, ...primeOf(byName.get(plain(name)) ?? []) })).filter((r) => !Number.isNaN(r.hold));
  for (const g of [5, 4, 3, 2, 1]) {
    say(`  ${g}등급: ` + rows.filter((r) => r.g === g).map((r) => `${r.name.split(' ').slice(-1)[0]} ${r.hold.toFixed(2)}/${r.offBall.toFixed(2)}`).join(', '));
  }
  say(`  등급별 hold 평균: ` + [5, 4, 3, 2, 1].map((g) => `${g}등급 ${mean(rows.filter((r) => r.g === g).map((r) => r.hold)).toFixed(2)}`).join(', '));
  say(`  오프볼별 offBall 평균: ` + ['하', '중', '상'].map((t, o) => `${t} ${mean(rows.filter((r) => r.o === o).map((r) => r.offBall)).toFixed(2)}`).join(', '));
  say(`  순위 상관: hold ${corr(ranks(rows.map((r) => r.g)), ranks(rows.map((r) => r.hold))).toFixed(2)}, offBall ${corr(ranks(rows.map((r) => r.o)), ranks(rows.map((r) => r.offBall))).toFixed(2)} (${rows.length}명)`);
  const all = [...ps.values()].filter((p) => p.mp >= 1500);
  const q = (f: (p: PS) => number, x: number) => all.map(f).sort((a, b) => a - b)[Math.floor(x * (all.length - 1))];
  say(`  1500분 이상 선수·시즌의 분포 (10% / 50% / 90%): hold ${[0.1, 0.5, 0.9].map((x) => q((p) => p.hold, x).toFixed(2)).join(' / ')}, offBall ${[0.1, 0.5, 0.9].map((x) => q((p) => p.offBall, x).toFixed(2)).join(' / ')}`);
}

if (import.meta.main && process.argv.includes('--write')) {
  const out: string[] = [];
  for (const r of readCsv(join(RAW_DIR, '../players.csv'))) {
    const list = career.get(r.id);
    if (!list) continue;
    const v = primeOf(list);
    out.push(`"${r.id}":[${v.hold.toFixed(2)},${v.offBall.toFixed(2)}]`);
  }
  writeFileSync(join(RAW_DIR, '../ball.json'), '{\n' + out.sort().join(',\n') + '\n}\n');
  say(`\n선수 ${out.length}명 -> data-src/ball.json`);
}

// ---- 지난 시즌의 값 (같은 시즌의 값은 그 팀의 짜임에 이미 물들어 있다) ----
export const prev = (id: string, season: number) => {
  const list = career.get(id) ?? [];
  let hit: PS | undefined;
  for (const p of list) if (p.season < season && p.season >= season - 2 && p.mp >= 500) hit = p;
  return hit;
};
const ROOKIE_OBPM = -2;
const talentOf = (p: PS | undefined) => (p ? (p.obpm * p.mp + ROOKIE_OBPM * 500) / (p.mp + 500) : ROOKIE_OBPM);

// ---- 3) 팀: 기대보다 팀 공격이 얼마나 나왔는가 ----
interface TeamRow { season: number; team: string; rel: number; talent: number; D: number; Dn: number; top3: number }
const teamRows: TeamRow[] = [];
const rosters = new Map<string, Stint[]>();
for (const s of stints) (rosters.get(`${s.season}|${s.team}`) ?? rosters.set(`${s.season}|${s.team}`, []).get(`${s.season}|${s.team}`)!).push(s);
const summaries = raw('Team Summaries.csv').filter((r) => r.abbreviation && r.abbreviation !== 'NA' && num(r.o_rtg) != null);
const lgOrtg = new Map<number, number>();
for (const season of new Set(summaries.map((r) => +r.season))) lgOrtg.set(season, mean(summaries.filter((r) => +r.season === season).map((r) => n0(r.o_rtg))));
// 선수의 값: 지난 시즌 것이 있으면 그것, 없으면(신인) 그 시즌 것
const traitOf = (s: Stint) => prev(s.id, s.season) ?? ps.get(`${s.id}|${s.season}`)!;
for (const r of summaries) {
  const list = rosters.get(`${r.season}|${r.abbreviation}`);
  if (!list || +r.season <= FIRST) continue;
  const total = list.reduce((t, s) => t + s.mp, 0) / 5;
  let talent = 0, D = 0, Dn = 0;
  for (const s of list) {
    const w = s.mp / total, t = traitOf(s);
    talent += w * talentOf(prev(s.id, s.season));
    D += w * t.hold;
    Dn += w * t.hold * (1 - t.offBall);
  }
  const top3 = list.map((s) => traitOf(s).hold * Math.min(1, s.mp / 2000)).sort((a, b) => b - a).slice(0, 3).reduce((t, v) => t + v, 0);
  teamRows.push({ season: +r.season, team: r.abbreviation, rel: n0(r.o_rtg) - lgOrtg.get(+r.season)!, talent, D, Dn, top3 });
}
{
  const y = teamRows.map((t) => t.rel);
  const base = ols(teamRows.map((t) => [1, t.talent]), y);
  showFit('3) 팀 공격(100번의 공격권당 득점, 리그 대비) ~ 지난 시즌 OBPM의 합', ['절편', '기량(OBPM 합)'], base);
  const resid = y.map((v, i) => v - base.pred[i]);
  const bins = (title: string, f: (t: TeamRow) => number) => {
    const order = teamRows.map((t, i) => [f(t), i]).sort((a, b) => a[0] - b[0]);
    const out: string[] = [];
    for (let q = 0; q < 5; q++) {
      const part = order.slice(Math.floor((q * order.length) / 5), Math.floor(((q + 1) * order.length) / 5));
      out.push(`${mean(part.map(([v]) => v)).toFixed(2)} → ${mean(part.map(([, i]) => resid[i])).toFixed(2)}`);
    }
    say(`   ${title} 다섯 묶음 (값 → 기대 대비 팀 공격): ${out.join(' | ')}`);
  };
  bins('점유의 합 D', (t) => t.D);
  bins('오프볼 없는 점유 Dn', (t) => t.Dn);
  bins('상위 셋의 hold 합', (t) => t.top3);
  // 주도형이 셋 모인 팀이 얼마나 있고, 기대보다 얼마나 나왔는가
  for (const line of [1.4, 1.5, 1.6, 1.7]) {
    const hit = teamRows.map((t, i) => [t, resid[i]] as const).filter(([t]) => t.top3 >= line);
    say(`   상위 셋의 hold 합 ${line} 이상: ${hit.length}팀, 기대 대비 팀 공격 ${mean(hit.map(([, r]) => r)).toFixed(2)} (표준오차 ${(sd(hit.map(([, r]) => r)) / Math.sqrt(Math.max(1, hit.length))).toFixed(2)})`);
  }
  say('   상위 셋의 hold 합이 가장 큰 열두 팀: ' + teamRows.map((t, i) => [t, resid[i]] as const).sort((a, b) => b[0].top3 - a[0].top3).slice(0, 12)
    .map(([t, r]) => `${t.season - 1}-${String(t.season).slice(2)} ${t.team} ${t.top3.toFixed(2)} (${r >= 0 ? '+' : ''}${r.toFixed(1)})`).join(', '));
  const mD = mean(teamRows.map((t) => t.D));
  showFit('   + 점유의 합 (평균에서의 거리)', ['절편', '기량', 'D - 평균', '(D - 평균)²'], ols(teamRows.map((t) => [1, t.talent, t.D - mD, (t.D - mD) ** 2]), y));
  showFit('   + 오프볼 없는 점유', ['절편', '기량', 'D', 'Dn'], ols(teamRows.map((t) => [1, t.talent, t.D, t.Dn]), y));
  showFit('   + 상위 셋의 hold 합', ['절편', '기량', '상위 셋', '상위 셋²'], ols(teamRows.map((t) => { const v = t.top3 - 1.5; return [1, t.talent, v, v * v]; }), y));
  // 넘침·모자람의 선을 훑는다
  let best = { r2: -1, full: 0, need: 0, fit: base };
  for (let need = 1.2; need <= 1.8; need += 0.05) for (let full = need; full <= 2.4; full += 0.05) {
    const f = ols(teamRows.map((t) => [1, t.talent, Math.max(0, t.D - full), Math.max(0, need - t.D)]), y);
    if (f.r2 > best.r2) best = { r2: f.r2, full, need, fit: f };
  }
  showFit(`   + 넘침·모자람 (가장 잘 맞는 선: 모자람 ${best.need.toFixed(2)} 아래, 넘침 ${best.full.toFixed(2)} 위)`, ['절편', '기량', '넘침', '모자람'], best.fit);
}

// ---- 4) 선수: 동료들의 점유가 는 해의 효율 ----
{
  // 그 시즌에 가장 오래 뛴 구단에서의 한 줄 (1000분 이상)
  const main = new Map<string, Stint>();
  for (const s of stints) { const k = `${s.id}|${s.season}`; if (s.mp >= 1000 && (!main.has(k) || main.get(k)!.mp < s.mp)) main.set(k, s); }
  const ctxOf = (s: Stint) => { // 동료 넷의 hold 합 (지난 시즌 값, 출전 시간 가중)
    const list = rosters.get(`${s.season}|${s.team}`)!.filter((o) => o.id !== s.id);
    const total = list.reduce((t, o) => t + o.mp, 0) / 4;
    return list.reduce((t, o) => t + (o.mp / total) * traitOf(o).hold, 0);
  };
  interface Pair { dTs: number; dUsg: number; dCtx: number; need: number; hold: number; off: number; age: number; moved: boolean }
  const pairs: Pair[] = [];
  for (const s of main.values()) {
    const before = main.get(`${s.id}|${s.season - 1}`);
    const trait = prev(s.id, s.season - 1) ?? ps.get(`${s.id}|${s.season - 1}`); // 두 시즌 모두의 바깥에서 잰 값
    if (!before || !trait || s.season - 1 <= FIRST) continue;
    pairs.push({
      dTs: 100 * (s.ts - league.get(s.season)!.ts - (before.ts - league.get(before.season)!.ts)), dUsg: s.usg - before.usg,
      dCtx: ctxOf(s) - ctxOf(before), need: trait.hold * (1 - trait.offBall), hold: trait.hold, off: trait.offBall, age: s.age, moved: s.team !== before.team,
    });
  }
  // 나이에 따른 평균 변화를 뺀다
  for (const f of ['dTs', 'dUsg'] as const) {
    const byAge = new Map<number, number[]>();
    for (const p of pairs) (byAge.get(p.age) ?? byAge.set(p.age, []).get(p.age)!).push(p[f]);
    for (const p of pairs) p[f] -= mean(byAge.get(p.age)!);
  }
  const mNeed = mean(pairs.map((p) => p.need));
  say(`\n4) 선수: 이어진 두 시즌 ${pairs.length}쌍 (구단을 옮긴 ${pairs.filter((p) => p.moved).length}쌍). 동료 넷의 hold 합의 변화 표준편차 ${sd(pairs.map((p) => p.dCtx)).toFixed(3)}, need(= hold × (1 - offBall)) 평균 ${mNeed.toFixed(3)}`);
  const X = (p: Pair) => [1, p.dCtx, p.dCtx * (p.need - mNeed)];
  const names = ['절편', '동료 점유의 변화', '× (need - 평균)'];
  showFit('   사용률의 변화(%p)', names, ols(pairs.map(X), pairs.map((p) => p.dUsg)));
  showFit('   효율(리그 대비 TS%, %p)의 변화', names, ols(pairs.map(X), pairs.map((p) => p.dTs)));
  const moved = pairs.filter((p) => p.moved);
  showFit('   효율의 변화: 구단을 옮긴 선수만', names, ols(moved.map(X), moved.map((p) => p.dTs)));
  showFit('   효율의 변화: hold와 offBall을 따로', ['절편', '동료 점유의 변화', '× (hold - 0.3)', '× (offBall - 0.5)'],
    ols(pairs.map((p) => [1, p.dCtx, p.dCtx * (p.hold - 0.3), p.dCtx * (p.off - 0.5)]), pairs.map((p) => p.dTs)));
  // 선수 유형별로: 동료 점유가 크게 는 해(상위 20%)와 크게 준 해(하위 20%)의 효율 변화
  const cut = pairs.map((p) => p.dCtx).sort((a, b) => a - b);
  const lo = cut[Math.floor(0.2 * cut.length)], hi = cut[Math.floor(0.8 * cut.length)];
  const kinds: [string, (p: Pair) => boolean][] = [
    ['주도형·오프볼 낮음 (hold ≥ 0.5, offBall < 0.45)', (p) => p.hold >= 0.5 && p.off < 0.45],
    ['주도형·오프볼 높음 (hold ≥ 0.5, offBall ≥ 0.55)', (p) => p.hold >= 0.5 && p.off >= 0.55],
    ['간결형 (hold < 0.25)', (p) => p.hold < 0.25],
  ];
  for (const [title, f] of kinds) {
    const up = pairs.filter((p) => f(p) && p.dCtx >= hi), down = pairs.filter((p) => f(p) && p.dCtx <= lo);
    say(`   ${title}: 동료 점유가 는 해 TS ${mean(up.map((p) => p.dTs)).toFixed(2)}%p·사용률 ${mean(up.map((p) => p.dUsg)).toFixed(2)}%p (${up.length}쌍), 준 해 TS ${mean(down.map((p) => p.dTs)).toFixed(2)}%p·사용률 ${mean(down.map((p) => p.dUsg)).toFixed(2)}%p (${down.length}쌍)`);
  }
}

// ---- 5) 시대별 구단의 상위 셋: 게임과 같은 잣대 ----
// 게임의 선수는 나이와 상관없이 전성기 값 하나를 갖는다. 3)은 지난 시즌의 값을 쓰므로(젊을 때와 늙어서는 작다) AI 리그와 견줄 때는 이것을 쓴다.
// 상위 셋은 3)처럼 출전 2,000분 아래를 그만큼 줄인 hold에서 고르고, 그 가운데 hold 0.5 이상(주도형·독점형)이며 줄인 값이 0.3 이상인 선수를 센다
{
  const primeHold = new Map<string, number>();
  for (const [id, list] of career) primeHold.set(id, primeOf(list).hold);
  const rows: { season: number; top3: number; lead: number }[] = [];
  for (const r of summaries) {
    const list = rosters.get(`${r.season}|${r.abbreviation}`);
    if (!list || +r.season <= FIRST) continue;
    const xs = list.map((s) => ({ h: primeHold.get(s.id)!, v: primeHold.get(s.id)! * Math.min(1, s.mp / 2000) })).sort((a, b) => b.v - a.v).slice(0, 3);
    rows.push({ season: +r.season, top3: xs.reduce((t, x) => t + x.v, 0), lead: xs.filter((x) => x.h >= 0.5 && x.v >= 0.3).length });
  }
  say('\n5) 시대별 구단의 상위 셋 (전성기 값): 평균 | 1.0 아래 · 1.5 이상 · 1.7 이상 | 주도형 이상 0/1/2/3명');
  const pc = (k: number, n: number) => `${(100 * k / n).toFixed(1)}%`;
  for (const [lo, hi] of [[1985, 1995], [1996, 2005], [2006, 2015], [2016, 2026]]) {
    const rs = rows.filter((t) => t.season >= lo && t.season <= hi), n = rs.length;
    say(`   ${lo - 1}-${String(lo).slice(2)}~${hi - 1}-${String(hi).slice(2)} (${n}팀): ${mean(rs.map((r) => r.top3)).toFixed(2)} | ${pc(rs.filter((r) => r.top3 < 1).length, n)} · ${pc(rs.filter((r) => r.top3 >= 1.5).length, n)} · ${pc(rs.filter((r) => r.top3 >= 1.7).length, n)} | ${[0, 1, 2, 3].map((k) => pc(rs.filter((r) => r.lead === k).length, n)).join(' / ')}`);
  }
}
