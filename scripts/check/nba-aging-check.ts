// 사용법: node scripts/check/nba-aging-check.ts [시드, 기본 1] [시즌 수, 기본 20]
// 선수의 성장·하락·은퇴가 리그를 부풀리거나 쪼그라뜨리지 않고 실제 역사의 나이 곡선을 따르는지 본다 (docs/NBA_PLAN.md 7.5절).
//   리그 수준(로스터의 상위 184명 = 1984-85 구단 23개 × 8명의 평균 종합)이 1984-85 개막에서 바뀐 만큼이 실제 역사의 ±1 안이다
//   (확장한 해와 그 이듬해는 확장 직전 해의 값부터 그 해의 값까지의 ±1: 실제는 그해에 바로 오르고 이 세계는 두 시즌쯤에 걸쳐 따라간다, real-level.ts의 realRange).
//   구단 수와 상관없이 같은 사람 수로 재야 확장 구단이 선수를 나눠 가지는 효과가 빠진다. 실제 역사를 같은 식으로 재면
//   리그가 커지며 1984 72.6 → 2003 74.8 → 2024 75.8로 오른다 (scripts/nba/real-level.ts). 새로 드는 선수의 전성기가 그 기록에서 오므로
//   성장·하락이 치우치지 않으면 이 세계도 그만큼 따라 오른다
//   나이별 '시즌 종합 - 데이터의 전성기' (1985년 이후 지명된 실존 선수, 한 시즌 1000분 이상 뛴 시즌)가 실제 역사와 비슷하다.
//     실제(scripts/nba/build-data.ts targetOvr로 1990~2023 시즌을 잰 값): 22세 -5.4, 25~27세 -2.9, 29세 -4.3, 31세 -6.4, 33세 -8.4
//     전성기는 가장 좋았던 시즌이라, 보통 해는 그보다 3쯤 낮다
//   해마다의 종합 변화가 26~28세 사이에서 늘다가 줄어든다 (평균 종합의 정점은 살아남은 선수만 남는 탓에 30대 중반에 온다. 그래서 변화로 본다)
//   실제 전성기 85 이상인 선수들(마지막 시즌보다 여덟 해 넘게 앞서 지명되어 전성기를 지난)이 이 세계에서 가장 좋았던 해가 실제 전성기의 -3 ~ +1
//   다섯 시즌 넘게 뛴 은퇴 선수의 평균 은퇴 나이가 31~36세
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, leagueLevel, simulateSeason } from '../../src/game/nba/league.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { realChange, realRange, TOP_184 } from '../nba/real-level.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 1) => (x >= 0 && d === 1 ? '+' : '') + x.toFixed(d);

const SEED = Number(process.argv[2] ?? 1);
const SEASONS = Number(process.argv[3] ?? 20);
const REAL_GAP: Record<number, number> = { 22: -5.4, 23: -4.1, 24: -3.4, 25: -2.9, 26: -2.8, 27: -3.0, 28: -3.4, 29: -4.3, 30: -4.7, 31: -6.4, 32: -6.9, 33: -8.4 };

const c = createNbaCareer({ seed: SEED, lastSeason: 1984 + SEASONS - 1 });
const everyone = () => [...Object.values(c.teams).flatMap((t) => t.players), ...c.freeAgents];
const league0 = leagueLevel(c);
const drift: number[] = [], seasons: number[] = [];
const delta = new Map<number, number[]>();
const gap = new Map<number, number[]>();
const best = new Map<string, { real: number; best: number }>();
while (!c.finished) {
  seasons.push(c.season);
  drift.push(leagueLevel(c) - league0);
  const before = new Map(everyone().map((p) => [p.id, { age: p.age, ovr: ovrOf(p) }]));
  const season = c.season;
  simulateSeason(c);
  for (const p of everyone()) {
    const b = before.get(p.id);
    if (b) (delta.get(b.age) ?? delta.set(b.age, []).get(b.age)!).push(ovrOf(p) - b.ovr);
    const line = p.career.find((l) => l.season === season);
    if (line && p.real && p.draft && p.draft.year >= 1985) {
      if (line.sec >= 60000) (gap.get(line.age) ?? gap.set(line.age, []).get(line.age)!).push(line.ovr - p.real.peak);
      if (p.real.peak >= 85 && p.draft.year <= c.lastSeason - 8) best.set(p.id, { real: p.real.peak, best: Math.max(best.get(p.id)?.best ?? 0, line.ovr) });
    }
  }
}
for (const r of c.retired) if (r.real && r.real.peak >= 85 && r.draft && r.draft.year >= 1985 && r.draft.year <= c.lastSeason - 8) best.set(r.id, { real: r.real.peak, best: Math.max(best.get(r.id)?.best ?? 0, r.peakOvr) });

// 확장한 해와 그 이듬해는 확장 직전 해의 실제 값부터 그 해의 실제 값까지를 따라가는 중으로 본다 (real-level.ts의 realRange)
const real = seasons.map((s) => realChange(TOP_184, s));
const range = seasons.map((s) => realRange(TOP_184, s));
check(drift.every((x, i) => x >= range[i][0] - 1 && x <= range[i][1] + 1), `리그 수준(상위 184명 평균, 처음 ${league0.toFixed(1)})의 변화가 실제 역사의 ±1 안 (${SEASONS}시즌, 이 세계/실제, *는 확장 뒤 따라가는 해): ${drift.map((x, i) => `${fx(x)}/${fx(real[i])}${range[i][0] !== range[i][1] ? '*' : ''}`).join(' ')}`);

const g = (a: number) => mean(gap.get(a) ?? []);
const ages = Object.keys(REAL_GAP).map(Number).filter((a) => (gap.get(a)?.length ?? 0) >= 15);
console.log(`     나이별 시즌 종합 - 전성기 (이 세계 / 실제): ${ages.map((a) => `${a}세 ${fx(g(a))}/${fx(REAL_GAP[a])}`).join(' · ')}`);
const off = ages.map((a) => g(a) - REAL_GAP[a]);
check(off.every((x) => Math.abs(x) <= 2), `나이마다 실제와 2 안 (가장 먼 차이 ${fx(off.reduce((m, x) => (Math.abs(x) > Math.abs(m) ? x : m), 0))})`);
const prime = mean([25, 26, 27].flatMap((a) => gap.get(a) ?? []));
const old = mean([31, 32, 33].flatMap((a) => gap.get(a) ?? []));
check(prime - old >= 2, `서른 초반은 20대 중반보다 2 넘게 낮다 (${fx(prime)} → ${fx(old)}, 실제 -2.9 → -7.2)`);

const d = (a: number) => mean(delta.get(a) ?? []);
console.log(`     나이별 한 해 종합 변화: ${[...delta.keys()].sort((a, b) => a - b).filter((a) => a >= 19 && a <= 37).map((a) => `${a}세 ${fx(d(a))}`).join(' · ')}`);
const turn = [...delta.keys()].sort((a, b) => a - b).find((a) => a >= 20 && d(a) <= 0);
check(turn != null && turn >= 26 && turn <= 28, `해마다의 변화가 ${turn}세에 0 아래로 (26~28세)`);

const stars = [...best.values()];
const starGap = mean(stars.map((x) => x.best - x.real));
check(stars.length >= 20 && starGap >= -3 && starGap <= 1, `실제 전성기 85 이상 ${stars.length}명: 이 세계에서 가장 좋았던 해 - 실제 전성기 평균 ${fx(starGap)} (-3 ~ +1)`);

const long = c.retired.filter((r) => r.to - r.from + 1 > 5).map((r) => r.age);
check(long.length >= 30 && mean(long) >= 31 && mean(long) <= 36, `다섯 시즌 넘게 뛴 은퇴 선수 ${long.length}명의 평균 은퇴 나이 ${mean(long).toFixed(1)}세 (31~36)`);
process.exit(failed ? 1 : 0);
