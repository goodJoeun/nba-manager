// 사용법: node scripts/check/world-gen-check.ts [시즌 수, 기본 40] [무작위 세계 수, 기본 6]
// 가상 세계(기본 세계 worlds/default.pack.json과 무작위 세계)를 무인으로 돌려 그 자체로 건강한지 본다 (RELEASE_PLAN.md 4.4절).
//   - 개막 로스터의 수준 분포가 실제 2025-26 눈금(실제 팩의 세계가 2026-27 개막에 닿은 값, scripts/release/era-start.ts)과 ±1 (분위마다. 기본 세계만 엄격히, 무작위 세계는 ±2)
//   - 첫 시즌부터 페이스·3점 비중·3점 성공률이 rules.ts의 2025-26 값 근처: 3점 비중 ±1.5%p, 페이스 ±2, 3점 성공률 ±1.5%p (첫 세 시즌 평균, 시즌마다도 본다)
//   - 첫 10시즌 동안 리그 수준(상위 184명)이 개막의 ±1 안, 40시즌 동안 ±1.5 안 (꺼지거나 부풀지 않는다)
//   - 최다승 55~68·최하위 15~28 (구간 평균), 우승 구단이 흩어지고(10시즌마다 셋 넘게) 한 구단이 40시즌에 여덟 번 넘게 우승하지 않는다
//   - 종합 85 넘는 선수의 수가 개막의 ±40% (구간 평균), 로스터 평균 나이 25~28세
//   - 개막 로스터의 계약이 첫 오프시즌을 깨뜨리지 않는다: 두 번째 시즌 개막에 사치세선의 1.3배를 넘는 구단이 없다
//   - 이름이 한 세계 안에서 겹치지 않는다 (개막 로스터·자유계약·40년의 드래프트)
// 게임의 시드는 세계마다 다르게 준다. 생성 드래프트의 지명 순위별 본은 게임의 시드와 해(pool.ts seedOf)로만 정해지므로,
// 모든 세계를 한 시드로 돌리면 세계마다 해마다 같은 수준의 드래프트를 받아 리그 수준이 같은 해에 함께 오르내린다
// (시드 7로만 돌렸을 때 일곱 세계가 모두 2046년쯤 꺼지고 2061년쯤 부풀었다, 2026-12-17). 실제 게임도 새 게임마다 시드를 무작위로 뽑는다.
// 기본 세계는 앱에 싣는 세계라 시드 여럿(DEFAULT_SEEDS)으로 돌리고, 무작위 세계는 세계의 시드를 게임의 시드로도 쓴다. 기준은 판마다 본다.
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { REAL_OVR_Q } from '../../src/game/gen/world.ts';
import { makeWorld } from '../../src/game/gen/warm.ts';
import { createNbaCareer, leagueLevel, leagueShape, playDay, allPlayers, type LeagueContext } from '../../src/game/nba/league.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { eraOf } from '../../src/game/nba/rules.ts';
import { payroll, PAY } from '../../src/game/nba/contracts.ts';
import { everyone } from '../../src/game/nba/records.ts';
import type { NbaCareer } from '../../src/game/nba/types.ts';
import type { WorldPack } from '../../src/game/world/pack.ts';

const SEASONS = Number(process.argv[2] ?? 40);
const RANDOM = Number(process.argv[3] ?? 6);
const DEFAULT_SEEDS = [7, 11, 13];
// 실제 팩의 세계(시드 1·2)가 2026-27 개막에 닿은 종합의 분위 (.02 .1 .25 .5 .75 .9, era-start.ts)
const REAL_Q = REAL_OVR_Q.map(([, v]) => v);
const QS = REAL_OVR_Q.map(([q]) => q);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const f1 = (x: number) => x.toFixed(1);
const sg = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };

interface Season { season: number; league: number; stars: number; age: number; pace?: number; threeRate?: number; threePct?: number; overTax?: number }

function runWorld(label: string, pack: WorldPack, strict: boolean, seed: number) {
  const t0 = Date.now();
  const r = checkPack(JSON.parse(JSON.stringify(pack)));
  if (!r.ok) { check(false, `${label}: 팩 검증 — ${r.errors.slice(0, 3).join(' / ')}`); return; }
  openWorld(r.pack!);
  const me = r.pack!.franchises[0].id;
  // 감독은 아무것도 하지 않는다 (구단 프런트가 다 맡는다, nba-pool-check와 같다)
  const ctx: LeagueContext = {};
  const c = createNbaCareer({ seed, userTeamId: me, firing: false }, ctx);
  const ps0 = allPlayers(c);
  const ovr0 = ps0.map(ovrOf).sort((a, b) => b - a);
  const q0 = QS.map((x) => ovr0[Math.floor(x * (ovr0.length - 1))]);
  const league0 = leagueLevel(c);
  const seasons: Season[] = [];
  const open = (x: NbaCareer): Season => {
    const ps = allPlayers(x);
    return { season: x.season, league: leagueLevel(x) - league0, stars: ps.filter((p) => ovrOf(p) >= 85).length, age: mean(ps.map((p) => p.age)), overTax: Object.values(x.teams).filter((t) => payroll(t) > PAY.taxLine * 1.3).length };
  };
  seasons.push(open(c));
  const end = c.season + SEASONS;
  let phase = c.phase, season = c.season;
  for (let guard = 0; guard < 2_000_000 && c.season < end; guard++) {
    if (c.event) resolveEvent(c, safeChoice(c.event.key));
    playDay(c, ctx);
    // 정규 시즌이 끝난 날: 그 시즌의 경기 양상
    if (phase === 'regular' && c.phase !== 'regular') {
      const s = leagueShape(Object.values(c.teams).flatMap((t) => t.players.map((p) => p.stats)));
      Object.assign(seasons.at(-1)!, { pace: s.pace, threeRate: s.threeRate, threePct: s.threePct });
    }
    phase = c.phase;
    if (c.season !== season && c.phase === 'regular') { season = c.season; seasons.push(open(c)); }
  }
  const sec = (Date.now() - t0) / 1000;
  const hist = c.history;
  console.log(`\n== ${label}: ${hist.length}시즌 (${sec.toFixed(0)}초) · 개막 선수 ${ps0.length}명 · 자유계약 ${c.freeAgents.length}명`);

  // 개막 분포
  const tol = strict ? 1 : 2;
  check(q0.every((v, i) => Math.abs(v - REAL_Q[i]) <= tol), `개막 종합 분위 ${q0.join(' ')} (실제 2026-27 ${REAL_Q.join(' ')}, ±${tol})`);
  // 경기 양상
  const real = eraOf(2026);
  const first = seasons.filter((s) => s.pace != null).slice(0, 3);
  const p3 = mean(first.map((s) => s.pace!)), tr3 = mean(first.map((s) => s.threeRate!)), tp3 = mean(first.map((s) => s.threePct!));
  check(Math.abs(tr3 - real.threeRate) <= 0.015 && Math.abs(p3 - real.pace) <= 2 && Math.abs(tp3 - real.threePct) <= 0.015,
    `첫 세 시즌 페이스 ${f1(p3)} (실제 ${real.pace}) · 3점 비중 ${pct(tr3)} (${pct(real.threeRate)}) · 3점 ${pct(tp3)} (${pct(real.threePct)}) — 시즌마다 3점 비중 ${seasons.slice(0, 8).filter((s) => s.threeRate).map((s) => pct(s.threeRate!)).join(' ')}`);
  const drift3 = seasons.filter((s) => s.threeRate != null).map((s) => s.threeRate! - real.threeRate);
  // 기준은 실제 팩의 세계가 2027년 뒤 40시즌에 내는 흔들림이다: 시드 1은 39.5~46.7%, 시드 2는 40.9~45.7% (실제 43.1%에서 ±3.6%p, 2026-12-17)
  check(drift3.every((d) => Math.abs(d) <= 0.04), `3점 비중이 내내 실제의 ±4%p 안 (가장 낮은 ${pct(Math.min(...drift3) + real.threeRate)} · 가장 높은 ${pct(Math.max(...drift3) + real.threeRate)})`);
  // 리그 수준
  const ten = seasons.slice(0, 11), all = seasons;
  check(ten.every((s) => Math.abs(s.league) <= 1), `첫 10시즌 리그 수준(개막 대비) ${ten.map((s) => sg(s.league)).join(' ')} (±1)`);
  const tail = all.filter((_, i) => i % 5 === 0 || i === all.length - 1);
  check(all.every((s) => Math.abs(s.league) <= 1.5), `${hist.length}시즌 리그 수준 ${tail.map((s) => `${s.season} ${sg(s.league)}`).join(' · ')} (±1.5)`);
  // 승수·우승
  const hi = mean(hist.map((h) => Math.max(...h.standings.map((s) => s.wins)))), lo = mean(hist.map((h) => Math.min(...h.standings.map((s) => s.wins))));
  check(hi >= 55 && hi <= 68 && lo >= 15 && lo <= 28, `최다승 평균 ${f1(hi)}승 · 최하위 평균 ${f1(lo)}승 (55~68 · 15~28)`);
  const champs = new Map<string, number>();
  for (const h of hist) champs.set(h.champion, (champs.get(h.champion) ?? 0) + 1);
  const decades = Array.from({ length: Math.floor(hist.length / 10) }, (_, i) => new Set(hist.slice(i * 10, i * 10 + 10).map((h) => h.champion)).size);
  const most = Math.max(...champs.values());
  check(decades.every((n) => n >= 3) && most <= Math.max(3, Math.round(hist.length / 5)), `우승 구단 ${champs.size}개, 가장 많이 ${most}번, 10시즌마다 ${decades.join('·')}구단 — ${[...champs].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t, k]) => `${t} ${k}`).join(', ')}`);
  // 별·나이
  const stars0 = seasons[0].stars, stars = mean(all.slice(1).map((s) => s.stars));
  check(Math.abs(stars - stars0) <= Math.max(3, 0.4 * stars0), `종합 85 넘는 선수: 개막 ${stars0}명 · 그 뒤 평균 ${f1(stars)}명 (±40%) — ${tail.map((s) => s.stars).join(' ')}`);
  const ages = all.map((s) => s.age);
  check(ages.every((a) => a >= 25 && a <= 28), `로스터 평균 나이 ${f1(Math.min(...ages))}~${f1(Math.max(...ages))}세 (25~28)`);
  // 계약
  check(seasons.slice(1, 3).every((s) => !s.overTax), `두·세 번째 시즌 개막에 사치세선 1.3배를 넘는 구단 ${seasons.slice(1, 3).map((s) => s.overTax).join('·')}개`);
  // 이름
  const people = everyone(c);
  const names = new Map<string, number>();
  for (const p of people) names.set(p.name, (names.get(p.name) ?? 0) + 1);
  const dup = [...names].filter(([, k]) => k > 1);
  check(dup.length === 0, `이 세계의 선수 ${people.length}명의 이름이 겹치지 않는다${dup.length ? `: ${dup.slice(0, 5).map(([n, k]) => `${n}×${k}`).join(', ')}` : ''}`);
}

const t0 = Date.now();
const defaultPack = JSON.parse(readFileSync('worlds/default.pack.json', 'utf8')) as WorldPack;
for (const seed of DEFAULT_SEEDS) runWorld(`기본 세계 (게임 시드 ${seed})`, defaultPack, true, seed);
for (let i = 1; i <= RANDOM; i++) {
  const seed = 1000 + i * 7919;
  const g0 = Date.now();
  const pack = makeWorld({ seed });
  console.log(`\n(무작위 세계 시드 ${seed}: 만드는 데 ${((Date.now() - g0) / 1000).toFixed(1)}초)`);
  runWorld(`무작위 세계 ${seed}`, pack, false, seed);
}
console.log(`\n${failed ? `FAIL ${failed}개` : 'ALL OK'} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
process.exit(failed ? 1 : 0);
