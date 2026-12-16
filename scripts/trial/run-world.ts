// 사용법: node scripts/trial/run-world.ts [시즌 수, 기본 20]
// 시험판 세계(scripts/trial/make-world.ts가 만든 public/trial/world-2026.json)를 무인으로 돌려, 실제 선수 없이 시작한 리그가 건강한지 본다 (RELEASE_PLAN.md 10절 시험판 단계).
// 기준은 nba-league-check·nba-pool-check의 것을 따른다:
//   최다승·최하위 평균 55~68승·15~28승, 리그 수준(구단 상위 8명 평균, 로스터 상위 184명)이 개막에서 ±1.5 안(시즌마다),
//   종합 85 넘는 선수가 개막의 70% 넘게(구간 평균), 우승 구단이 다섯 넘게 흩어지고 한 구단이 여섯 번 넘게 우승하지 않는다.
// 시대 양상(페이스, 3점 비중)과 득점 1위, 시즌마다 걸린 시간은 보여만 준다.
import { readFileSync } from 'node:fs';
import { allPlayers, leagueLevel, leagueShape, resumeNbaCareer, simulateSeason, teamStrength } from '../../src/game/nba/league.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { eraOf } from '../../src/game/nba/rules.ts';
import type { NbaCareer } from '../../src/game/nba/types.ts';

const SEASONS = Number(process.argv[2] ?? 20);
const c = resumeNbaCareer(JSON.parse(readFileSync('public/trial/world-2026.json', 'utf8')) as NbaCareer);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (x: number) => x.toFixed(1);
const sg = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}`;
let failed = 0;
const check = (ok: boolean, msg: string) => { if (!ok) failed++; console.log(`${ok ? '✓' : '✗'} ${msg}`); };

const avg8 = (w: NbaCareer) => mean(Object.values(w.teams).map((t) => teamStrength(t)));
const stars = (w: NbaCareer) => allPlayers(w).filter((p) => ovrOf(p) > 85).length;
const isGen = (id: string) => /^g\d{6}$/.test(id);
const open = { avg8: avg8(c), level: leagueLevel(c), stars: stars(c) };
console.log(`개막 ${c.season}-${String((c.season + 1) % 100).padStart(2, '0')}: 구단 ${Object.keys(c.teams).length} · 구단 전력 ${f1(open.avg8)} · 리그 수준 ${f1(open.level)} · 종합 85 넘는 선수 ${open.stars}명`);

const rows: { season: number; hi: number; lo: number; champ: string; avg8: number; level: number; stars: number; gen: number; secs: number }[] = [];
for (let i = 0; i < SEASONS; i++) {
  const season = c.season, t0 = Date.now();
  simulateSeason(c);
  const h = c.history.at(-1)!;
  const wins = h.standings.map((s) => s.wins);
  const e = leagueShape(allPlayers(c).concat(c.freeAgents).flatMap((p) => p.career.filter((x) => x.season === season)));
  const real = eraOf(season);
  const players = allPlayers(c);
  const row = { season, hi: Math.max(...wins), lo: Math.min(...wins), champ: h.champion, avg8: avg8(c), level: leagueLevel(c), stars: stars(c), gen: players.filter((p) => isGen(p.id)).length / players.length, secs: (Date.now() - t0) / 1000 };
  rows.push(row);
  console.log(`${season}-${String((season + 1) % 100).padStart(2, '0')} 우승 ${h.champion} · 최다 ${row.hi}승 · 최하위 ${row.lo}승 · MVP ${h.names[h.awards.mvp ?? ''] ?? '-'} · 득점 1위 ${h.awards.leaders.pts.value}`
    + ` | 전력 ${f1(row.avg8)}(${sg(row.avg8 - open.avg8)}) · 수준 ${f1(row.level)}(${sg(row.level - open.level)}) · 85+ ${row.stars}명 · 생성 선수 ${(row.gen * 100).toFixed(0)}%`
    + ` | 포제션 ${f1(e.pace)}(${real.pace}) · 3점 비율 ${f1(e.threeRate * 100)}%(${f1(real.threeRate * 100)}) · ${row.secs.toFixed(1)}초`);
}

console.log();
const hi = mean(rows.map((r) => r.hi)), lo = mean(rows.map((r) => r.lo));
check(hi >= 55 && hi <= 68 && lo >= 15 && lo <= 28, `최다승·최하위 평균 ${f1(hi)}승·${f1(lo)}승 (55~68·15~28)`);
check(rows.every((r) => Math.abs(r.avg8 - open.avg8) <= 1.5), `구단 전력(상위 8명 평균)이 시즌마다 개막의 ±1.5: ${rows.map((r) => sg(r.avg8 - open.avg8)).join(' ')}`);
check(rows.every((r) => Math.abs(r.level - open.level) <= 1.5), `리그 수준(상위 184명)이 시즌마다 개막의 ±1.5: ${rows.map((r) => sg(r.level - open.level)).join(' ')}`);
const st = mean(rows.map((r) => r.stars));
check(st >= 0.7 * open.stars, `종합 85 넘는 선수: 평균 ${f1(st)}명 (개막 ${open.stars}명의 70% 넘게. 시즌마다 ${rows.map((r) => r.stars).join(' ')})`);
const champs = new Map<string, number>();
for (const r of rows) champs.set(r.champ, (champs.get(r.champ) ?? 0) + 1);
const most = Math.max(...champs.values());
check(champs.size >= 5 && most <= 6, `우승 구단 ${champs.size}곳, 가장 많이 ${most}번: ${[...champs].sort((a, b) => b[1] - a[1]).map(([t, k]) => `${t} ${k}`).join(', ')}`);
console.log(`시즌당 ${f1(mean(rows.map((r) => r.secs)))}초 · 마지막 시즌 로스터의 생성 선수 ${(rows.at(-1)!.gen * 100).toFixed(0)}%`);
if (failed) { console.log(`\n${failed}개 어긋남`); process.exit(1); }
