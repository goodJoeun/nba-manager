// 사용법: node scripts/sim/nba-seasons.ts [마지막 시즌, 기본 2026] [시드, 기본 1] [--quiet]
// 1984-85 시즌부터 무인으로 돌려 시즌마다 한 줄씩 보여 준다 (docs/NBA_PLAN.md 15절 2·5단계).
//   우승(파이널 결과), 최다승·최소승, MVP·신인왕, 리그 종합(상위 8명 평균의 구단 평균 / 리그 상위 184명 평균),
//   시대 양상(포제션·3점 시도 비율·3점 성공률: 이 세계 / 실제), 트레이드 수(그 시즌 개막 전 오프시즌 + 시즌 중 + 마감), 한 시즌에 걸린 시간
// 끝에는 우승 횟수, 실존 선수의 전성기 도달, 연령별 평균 종합, 명예로운 은퇴 선수, 트레이드(시대별 수, 시즌 중에 팀을 옮긴 선수 수와 실제)를 요약한다.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, leagueLevel, leagueShape, simulateSeason, teamName, teamStrength } from '../../src/game/nba/league.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { eraOf } from '../../src/game/nba/rules.ts';
import { REAL_MOVERS } from '../nba/real-movers.ts';
import { FRANCHISE, franchiseNick } from '../../data-real/franchises.ts';
import type { NbaCareer, NbaPlayer } from '../../src/game/nba/types.ts';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const LAST = Number(args[0] ?? 2026);
const SEED = Number(args[1] ?? 1);
const QUIET = process.argv.includes('--quiet');
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 1) => x.toFixed(d);
const sdOf = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };

const c = createNbaCareer({ seed: SEED, lastSeason: LAST });
const nick = (id: string, season: number) => franchiseNick(FRANCHISE[id], season);
const everyone = (w: NbaCareer) => [...Object.values(w.teams).flatMap((t) => t.players)];

// 시즌 기록에서 시대 양상 (league.ts leagueShape: B-R pace 식, 3점 시도 비율, 3점 성공률)
const eraLine = (w: NbaCareer, season: number) => leagueShape([...everyone(w), ...w.freeAgents].flatMap((p) => p.career.filter((x) => x.season === season)));

const rows: { season: number; avg8: number; avgAll: number; pace: number; pace0: number; tr: number; tr0: number; trades: number; inSeason: number; movers: number }[] = [];
const t0 = Date.now();
let worst = Infinity, best = 0;
const delta = new Map<number, number[]>(); // 나이별 한 해 동안의 종합 변화 (시즌 전 로스터의 선수가 다음 시즌 전에)
while (!c.finished) {
  const season = c.season;
  const ts = Date.now();
  // 시즌이 끝나기 직전(결산 전)의 리그 수준
  const avg8 = mean(Object.values(c.teams).map((t) => teamStrength(t)));
  const avgAll = leagueLevel(c);
  const before = new Map(everyone(c).map((p) => [p.id, { age: p.age, ovr: ovrOf(p), real: p.real }]));
  simulateSeason(c);
  for (const p of [...everyone(c), ...c.freeAgents]) {
    const b = before.get(p.id);
    if (b) (delta.get(b.age) ?? delta.set(b.age, []).get(b.age)!).push(ovrOf(p) - b.ovr);
  }
  const h = c.history.at(-1)!;
  const st = [...h.standings].sort((a, b) => b.wins - a.wins);
  best = Math.max(best, st[0].wins); worst = Math.min(worst, st.at(-1)!.wins);
  const e = eraLine(c, season), real = eraOf(season);
  const trades = (c.trades ?? []).filter((r) => r.season === season);
  const inSeason = trades.filter((r) => r.window !== 'offseason');
  const movers = inSeason.reduce((s, r) => s + r.players[0].length + r.players[1].length, 0);
  rows.push({ season, avg8, avgAll, pace: e.pace, pace0: real.pace, tr: e.threeRate, tr0: real.threeRate, trades: trades.length, inSeason: inSeason.length, movers });
  if (!QUIET) {
    console.log(`${season}-${String((season + 1) % 100).padStart(2, '0')} 우승 ${nick(h.champion, season)} ${h.finals.join('-')} ${nick(h.runnerUp, season)}`
      + ` · 최다 ${nick(st[0].teamId, season)} ${st[0].wins}승 · 최소 ${nick(st.at(-1)!.teamId, season)} ${st.at(-1)!.wins}승`
      + ` · MVP ${h.names[h.awards.mvp ?? ''] ?? '-'} · 신인왕 ${h.names[h.awards.roy ?? ''] ?? '-'} · 득점왕 ${h.names[h.awards.leaders.pts.id] ?? '-'} ${h.awards.leaders.pts.value}`
      + ` · 승수 SD ${fx(sdOf(h.standings.map((x) => x.wins)))} · 트레이드 ${trades.length}(시즌 중 ${inSeason.length}, 옮긴 선수 ${movers}/실제 ${REAL_MOVERS[season] ?? '-'}) | 종합 ${fx(avg8)}/${fx(avgAll)} · 포제션 ${fx(e.pace)}(${real.pace}) · 3점 비율 ${fx(e.threeRate * 100)}%(${fx(real.threeRate * 100)}) ${fx(e.threePct * 100)}%(${fx(real.threePct * 100)}) · 2점 ${fx(e.twoPct * 100)}%(${fx(real.twoPct * 100)}) · 득점 ${fx(e.pts)} · ${((Date.now() - ts) / 1000).toFixed(1)}초`);
  }
}
const secs = (Date.now() - t0) / 1000;

// ---- 요약 ----
console.log(`\n${rows.length}시즌 ${fx(secs, 0)}초 (시즌당 ${fx(secs / rows.length)}초) · 최다승 ${best} · 최소승 ${worst}`);
console.log(`리그 종합(구단 상위 8명 평균): 처음 ${fx(rows[0].avg8)} · 가장 낮을 때 ${fx(Math.min(...rows.map((r) => r.avg8)))} · 가장 높을 때 ${fx(Math.max(...rows.map((r) => r.avg8)))} · 마지막 ${fx(rows.at(-1)!.avg8)}`);
console.log(`리그 수준(상위 184명 평균): 처음 ${fx(rows[0].avgAll)} · 가장 낮을 때 ${fx(Math.min(...rows.map((r) => r.avgAll)))} · 가장 높을 때 ${fx(Math.max(...rows.map((r) => r.avgAll)))} · 마지막 ${fx(rows.at(-1)!.avgAll)}`);
const titles = Object.entries(c.titles).sort((a, b) => b[1] - a[1]);
console.log(`우승: ${titles.map(([id, n]) => `${teamName(c, id)} ${n}`).join(', ')}`);

// 실존 선수의 전성기: 이 세계에서 가장 좋았던 종합과 실제 전성기 (데이터의 전성기가 85 이상인 선수)
const allEver: { name: string; real: number; best: number; seasons: number }[] = [];
const bestOvr = (p: { career: { ovr: number }[] }) => Math.max(0, ...p.career.map((x) => x.ovr));
for (const p of [...everyone(c), ...c.freeAgents] as NbaPlayer[]) if (p.real && p.real.peak >= 85 && p.career.length && (p.career[0].season >= 1985)) allEver.push({ name: p.name, real: p.real.peak, best: Math.max(bestOvr(p), ovrOf(p)), seasons: p.career.length });
for (const r of c.retired) if (r.real && r.real.peak >= 85 && r.from >= 1985) allEver.push({ name: r.name, real: r.real.peak, best: r.peakOvr, seasons: r.to - r.from + 1 });
const gaps = allEver.map((x) => x.best - x.real);
console.log(`1985년부터 들어온 선수 가운데 실제 전성기 85 이상 ${allEver.length}명: 이 세계 최고 종합 - 실제 전성기 평균 ${fx(mean(gaps))} · 3 이상 못 미친 선수 ${gaps.filter((g) => g <= -3).length}명 · 6 이상 ${gaps.filter((g) => g <= -6).length}명`);
console.log(`  크게 못 미친 선수: ${allEver.filter((x) => x.best - x.real <= -6).slice(0, 15).map((x) => `${x.name}(${x.best}/${x.real})`).join(', ')}`);

// 연령별 평균 종합 (마지막 시즌 로스터와 은퇴 선수의 커리어에서)
const byAge = new Map<number, number[]>();
for (const p of everyone(c)) for (const l of p.career) if (l.gp >= 20) (byAge.get(l.age) ?? byAge.set(l.age, []).get(l.age)!).push(l.ovr);
console.log(`연령별 평균 종합 (20경기 이상): ${[...byAge].sort((a, b) => a[0] - b[0]).filter(([a]) => a >= 20 && a <= 37).map(([a, v]) => `${a}세 ${fx(mean(v))}`).join(' · ')}`);
const peakAge = [...byAge].filter(([a]) => a >= 20 && a <= 37).sort((a, b) => mean(b[1]) - mean(a[1]))[0]?.[0];
console.log(`  평균 종합이 가장 높은 나이: ${peakAge}세`);
console.log(`나이별 한 해 종합 변화: ${[...delta].sort((a, b) => a[0] - b[0]).filter(([a]) => a >= 19 && a <= 38).map(([a, v]) => `${a}세 ${v[0] >= 0 && mean(v) >= 0 ? '+' : ''}${fx(mean(v))}`).join(' · ')}`);
// 트레이드: 시대별 시즌 평균. 실제 비교값은 '한 시즌에 두 구단 이상에서 뛴 선수 수'(트레이드 + 방출 뒤 재계약, scripts/nba/real-movers.ts)
for (const [from, to] of [[1984, 1993], [1994, 2003], [2004, 2013], [2014, 2026]]) {
  const rs = rows.filter((r) => r.season >= from && r.season <= to);
  if (!rs.length) continue;
  const real = rs.map((r) => REAL_MOVERS[r.season]).filter((x): x is number => x != null);
  console.log(`트레이드 ${from}~${to}: 시즌당 ${fx(mean(rs.map((r) => r.trades)))}건 (시즌 중 ${fx(mean(rs.map((r) => r.inSeason)))}건), 시즌 중에 옮긴 선수 ${fx(mean(rs.map((r) => r.movers)))}명 · 실제 두 구단 이상에서 뛴 선수 ${fx(mean(real))}명`);
}
const honored = [...c.retired].sort((a, b) => b.honors.length - a.honors.length).slice(0, 10);
console.log(`상을 많이 받은 은퇴 선수: ${honored.map((r) => `${r.name}(${r.honors.length}, 우승 ${r.titles})`).join(', ')}`);
