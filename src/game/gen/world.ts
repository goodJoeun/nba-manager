// 가상 세계 생성기 (RELEASE_PLAN.md 4절). 시드 하나로 2026-27 개막의 세계 팩을 만든다: 가상 구단 30개, 개막 로스터, 자유계약 선수, 계약.
//
// 개막 로스터는 '지난 스무 해의 드래프트'를 빠르게 되짚어 만든다:
//   1) 해마다(시작 시즌 - 19 … 시작 시즌) 생성 풀을 만든다 (pool.ts generateClass: 이름 없는 본 표에서 실제 드래프트의 순위별 분포를 따른다)
//   2) 선수마다 들어온 해부터 시작 시즌까지 해마다 성장·하락(aging.ts develop)을 적용하고 한 살씩 먹인다. 뛰는 시간은 그해 종합으로 어림한다.
//      서른 넘어 은퇴하거나(retireChance), 리그에 남지 못할 수준이면 떠난다
//   3) 살아남은 선수를 가치(contracts.ts marketValue) 순으로 로스터(구단마다 14~15명)와 자유계약 선수로 나눈다
//   4) 구단에 나눌 때는 포지션을 맞추며 고르게 나눈 뒤, 맞바꿔 구단 전력(상위 8명 평균)의 퍼짐을 실제 2026-27 개막의 퍼짐에 맞춘다
//   5) 계약: 신인 계약이 남은 선수, 요구 연봉에 흔들림을 준 일반 계약. 구단의 연봉 총액이 사치세 선을 넘지 않게 줄인다
//   6) 선수를 명세(지금 능력치 = 수준 + 포지션 원형 + 개성)로 적는다: 팩은 사람이 고칠 수 있는 꼴이어야 한다
// 실제 2026-27 개막의 눈금(종합 분포, 나이, 구단 전력의 퍼짐)은 실제 팩의 세계를 2026년까지 돌려 잰 값이다 (scripts/release/era-start.ts).
import { makeRng, type Rng } from '../rng.ts';
import { ARCHETYPE, RATING_KEYS } from '../team/generate.ts';
import { develop, retireChance } from '../nba/aging.ts';
import { askOf, marketValue, maxYears, PAY, rookieContract } from '../nba/contracts.ts';
import { ageUp, ovrOf, playerFromSpec, reachOvr } from '../nba/player.ts';
import { generateClass } from '../nba/pool.ts';
import { applyNbaRules, seasonRules } from '../nba/rules.ts';
import type { Contract, NbaPlayer } from '../nba/types.ts';
import type { Ratings } from '../types.ts';
import { VIRTUAL_FRANCHISES } from './franchises.ts';
import { PACK_FORMAT, PACK_VERSION, type EraAdjust, type PackRoster, type WorldPack } from '../world/pack.ts';

export const GEN = {
  start: 2026,
  years: 19, // 되짚는 드래프트의 해 (시작 시즌 - years … 시작 시즌)
  // 그해 뛴 시간의 어림 (종합 -> 분): 육성 배율(aging.ts devFactor)에 쓴다
  minutes: { from: 60, per: 110, max: 2600 },
  leave: { ovr: 57, age: 24, chance: 0.35 }, // 이 나이부터 이 종합 아래면 해마다 이 확률로 리그를 떠난다
  rosters: [14, 15] as [number, number], // 구단마다 로스터 수
  freeAgents: 150,
  posCap: 4, // 한 구단에 같은 포지션은 이만큼까지 (나누는 동안)
  swaps: 25000, // 전력의 퍼짐을 맞추는 맞바꿈 시도
  payJitter: 0.15, // 일반 계약 연봉의 흔들림 (로그 표준편차)
};

// 실제 2026-27 개막의 구단 전력(상위 8명 평균, 강한 순): 실제 팩의 세계 시드 1~3의 평균
export const TEAM_TOP8_2026 = [80.2, 78.8, 78.5, 78.2, 77.9, 77.8, 77.7, 77.4, 77.2, 77.1, 76.8, 76.1, 76, 75.6, 75.3, 75.1, 74.7, 73.9, 73.7, 73.2, 73, 72, 71.4, 70.5, 69.9, 69.9, 69.6, 69.4, 68.9, 68.7];
// 실제 팩의 세계(시드 1·2)가 2026-27 개막에 닿은 로스터 종합의 분위 [분위, 종합] (scripts/release/era-start.ts). world-gen-check가 같은 값을 본다
export const REAL_OVR_Q: [number, number][] = [[0.02, 88], [0.1, 80.5], [0.25, 74], [0.5, 68], [0.75, 65], [0.9, 62]];
// 시작 보정 (rules.ts learnEra가 배운 값): 실제 팩의 세계 시드 1~3이 2026-27 개막에 이른 값의 평균.
// 3점(three)을 2% 낮춰 보았으나 무작위 세계의 첫 시즌 3점 비중이 오히려 47%까지 오른 세계가 있어(구단들의 전술 선택이 흔들린다) 잰 값 그대로 둔다 (2026-12-17)
export const ERA_2026: EraAdjust = { pace: 1.018, three: 0.996, make: 0.004, two: 0.012, tov: 0.979, stl: 0.99, ast: 0.821, minutes: 0.509, ft: 1.048, orb: 1.062, blk: 0.966 };

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const top8 = (ps: NbaPlayer[]) => { const o = ps.map(ovrOf).sort((a, b) => b - a).slice(0, 8); return o.reduce((s, x) => s + x, 0) / Math.max(1, o.length); };
const minutesOf = (p: NbaPlayer) => clamp((ovrOf(p) - GEN.minutes.from) * GEN.minutes.per, 0, GEN.minutes.max);
const posGroup = (pos: number) => (pos <= 2 ? 'g' : pos === 3 ? 'w' : 'b');

interface Born { p: NbaPlayer; year: number; round?: number; pick?: number; joined: number }

// 1~2) 지난 해들의 드래프트와 그 뒤의 성장
function history(rng: Rng, seed: number, start: number): Born[] {
  const used = new Set<string>();
  const out: Born[] = [];
  for (let year = start - GEN.years; year <= start; year++) {
    const cls = generateClass(seed * 31 + 7, year, used);
    // 지명 순서: 예상 지명 순위(mock)에 흔들림을 주고 다시 센다
    const order = cls.prospects.map((s) => ({ s, key: (s.mock ?? 70 + rng.next() * 20) + rng.gauss(0, 4) })).sort((a, b) => a.key - b.key);
    order.forEach(({ s }, i) => {
      const joined = s.arrives && s.arrives > year ? s.arrives : year;
      if (joined > start) return; // 아직 해외에 있다
      const pick = s.mock != null ? i + 1 : undefined;
      const p = playerFromSpec(s, { id: `v${year}-${i + 1}`, season: year, age: s.age + (joined - year), exp: 0, contract: { salary: PAY.min, years: 1 }, rng });
      out.push({ p, year, joined, pick: pick != null && pick <= 60 ? pick : undefined, round: pick != null && pick <= 60 ? (pick <= 30 ? 1 : 2) : undefined });
    });
  }
  // 들어온 해부터 시작 시즌 전까지 해마다 성장·하락, 은퇴·이탈
  const alive: Born[] = [];
  for (const b of out) {
    let gone = false;
    for (let season = b.joined; season < start && !gone; season++) {
      develop(rng, b.p, { minutes: minutesOf(b.p), intensity: 'normal', staff: 1 });
      ageUp(b.p);
      b.p.exp++;
      if (rng.chance(retireChance(b.p, false))) gone = true;
      else if (b.p.age >= GEN.leave.age && ovrOf(b.p) < GEN.leave.ovr && rng.chance(GEN.leave.chance)) gone = true;
    }
    if (!gone) alive.push(b);
  }
  return alive;
}

// 2') 리그의 눈금: 구단 수 × 8명(주전·식스맨)의 평균 종합을 실제 2026-27 개막의 구단 전력 평균에 맞춘다.
// 되짚기는 경기를 치르지 않고 뛴 시간을 어림하므로 성장이 조금 넉넉하다. 모두를 같은 만큼 옮기고 전성기도 같이 옮긴다
function calibrate(alive: Born[], teams: number): Born[] {
  // 분위 맞추기: 선수마다 순위의 분위(로스터에 들 만큼의 선수 수로 나눈 것)에서 실제 2026-27 개막의 종합으로 옮긴다.
  // 한꺼번에 같은 만큼 옮기면(전에 쓴 길) 구단 상위 8명의 평균은 맞아도 별(종합 85+)이 모자라거나 남아, 생성 풀이 들어오며 리그가 부풀거나 꺼졌다.
  // .02 위의 별은 그 자리의 차이만큼, .9 아래(로스터 끝과 자유계약 선수)는 .9의 차이만큼 옮긴다
  const n = Math.round(teams * (GEN.rosters[0] + GEN.rosters[1]) / 2);
  for (let round = 0; round < 3; round++) {
    const order = [...alive].sort((a, b) => ovrOf(b.p) - ovrOf(a.p));
    let worst = 0;
    const qs = REAL_OVR_Q;
    const at = (q: number) => ovrOf(order[Math.min(order.length - 1, Math.round(q * (n - 1)))].p);
    const head = qs[0][1] - at(qs[0][0]), tail = qs.at(-1)![1] - at(qs.at(-1)![0]); // 고치기 전에 재 둔다
    order.forEach((b, i) => {
      const now = ovrOf(b.p);
      const q = i / Math.max(1, n - 1);
      let want: number;
      if (q <= qs[0][0]) want = now + head;
      else if (q >= qs.at(-1)![0]) want = now + tail;
      else {
        const k = qs.findIndex(([x]) => x >= q);
        const [q0, v0] = qs[k - 1], [q1, v1] = qs[k];
        want = v0 + ((q - q0) / (q1 - q0)) * (v1 - v0);
      }
      const delta = want - now;
      worst = Math.max(worst, Math.abs(delta));
      if (Math.abs(delta) < 0.3) return;
      reachOvr(b.p, want, delta < 0 ? 'decay' : 'grow');
      b.p.curve.peak = clamp(b.p.curve.peak + delta, 30, 99);
    });
    if (worst < 0.6) break;
  }
  return alive;
}

// 4) 구단에 나누기
function assign(rng: Rng, ids: string[], players: Born[], sizes: number[]): Record<string, Born[]> {
  const teams: Record<string, Born[]> = Object.fromEntries(ids.map((id) => [id, []]));
  const order = [...ids];
  const left = [...players];
  for (let round = 0; left.length && round < Math.max(...sizes); round++) {
    const seq = round % 2 === 0 ? order : [...order].reverse();
    for (const id of seq) {
      const i = ids.indexOf(id);
      if (teams[id].length >= sizes[i]) continue;
      const count = (g: string) => teams[id].filter((b) => posGroup(b.p.pos) === g).length;
      const caps = { g: GEN.posCap + 1, w: GEN.posCap - 1, b: GEN.posCap + 1 };
      let k = left.findIndex((b) => count(posGroup(b.p.pos)) < caps[posGroup(b.p.pos) as 'g' | 'w' | 'b']);
      if (k < 0) k = 0;
      teams[id].push(left.splice(k, 1)[0]);
    }
  }
  // 전력의 퍼짐: 구단마다 목표(실제 2026-27의 퍼짐을 이 풀의 평균에 옮긴 것)를 정하고, 같은 포지션끼리 맞바꿔 다가간다
  const strength = (id: string) => top8(teams[id].map((b) => b.p));
  const mean = ids.reduce((s, id) => s + strength(id), 0) / ids.length;
  const realMean = TEAM_TOP8_2026.reduce((s, x) => s + x, 0) / TEAM_TOP8_2026.length;
  const ranks = [...ids].sort(() => rng.next() - 0.5);
  const target: Record<string, number> = Object.fromEntries(ranks.map((id, i) => [id, mean + (TEAM_TOP8_2026[Math.round((i * (TEAM_TOP8_2026.length - 1)) / Math.max(1, ids.length - 1))] - realMean)]));
  const err = (id: string) => (strength(id) - target[id]) ** 2;
  for (let n = 0; n < GEN.swaps; n++) {
    const a = ids[Math.floor(rng.next() * ids.length)], b = ids[Math.floor(rng.next() * ids.length)];
    if (a === b) continue;
    const x = Math.floor(rng.next() * teams[a].length), y = teams[b].findIndex((q) => posGroup(q.p.pos) === posGroup(teams[a][x].p.pos) && rng.chance(0.5));
    if (y < 0) continue;
    const before = err(a) + err(b);
    [teams[a][x], teams[b][y]] = [teams[b][y], teams[a][x]];
    if (err(a) + err(b) >= before) [teams[a][x], teams[b][y]] = [teams[b][y], teams[a][x]];
  }
  return teams;
}

// 5) 계약
function contractOf(rng: Rng, b: Born, start: number): Contract {
  const exp = start - b.joined;
  if (b.round === 1 && exp <= 3) return { ...rookieContract(1, b.pick!), years: 4 - exp };
  if (b.round === 2 && exp <= 1) return { ...rookieContract(2, b.pick!), years: 2 - exp };
  const salary = clamp(askOf(b.p) * Math.exp(rng.gauss(0, GEN.payJitter)), PAY.min, PAY.max);
  const most = maxYears(b.p.age);
  return { salary: Math.round(salary * 10000) / 10000, years: 1 + Math.floor(rng.next() ** 1.3 * most) };
}

// 6) 선수 -> 명세 (지금의 능력치를 수준 + 포지션 원형 + 개성으로)
export function specOfPlayer(p: NbaPlayer, teamId: string): PackRoster {
  const arch = ARCHETYPE[p.pos];
  const offset = (k: keyof Ratings) => (k === 'ft' ? 8 : 0) + (arch[k] ?? 0);
  const keys = RATING_KEYS as (keyof Ratings)[];
  const level = Math.round(clamp(keys.reduce((s, k) => s + (p.ratings[k] ?? 0) - offset(k), 0) / keys.length, 30, 99));
  const tweaks: Partial<Ratings> = {};
  for (const k of keys) { const v = (p.ratings[k] ?? 0) - level - offset(k); if (v) tweaks[k] = v; }
  const spec: PackRoster = {
    id: p.id, name: { kr: p.name, en: p.en }, teamId, pos: p.pos, age: p.age, exp: p.exp,
    level, peak: Math.round(clamp(p.curve.peak, 30, 99)), peakAge: p.curve.peakAge, declineAge: Math.max(p.curve.declineAge, p.curve.peakAge + 1),
    consistency: p.hidden.consistency, tweaks, gen: true,
  };
  if (p.ratings.blk != null) spec.blk = p.ratings.blk;
  for (const k of ['shots', 'steals', 'threes', 'fouls'] as const) if (p.hidden[k] != null && p.hidden[k] !== 1) spec[k] = p.hidden[k];
  if (p.byAge) spec.byAge = p.byAge;
  if (p.growW) spec.grow = p.growW;
  if (p.ball) spec.ball = p.ball;
  if (p.trait) spec.trait = p.trait;
  if (p.draft) spec.draft = p.draft;
  if (p.contract) spec.contract = p.contract;
  return spec;
}

export interface GenOptions { seed: number; id?: string; title?: { kr: string; en: string } }

export function generateWorld({ seed, id, title }: GenOptions): WorldPack {
  const start = GEN.start;
  // 종합(ovrOf)은 엔진의 전역 설정(TUNING.reboundSkill)을 읽는다. 분위를 맞추고 가치를 매기기 전에 시작 시즌의 NBA 규칙을 입힌다 (createNbaCareer와 같다).
  // 이것이 없으면 프로세스에서 아직 게임을 만든 적이 없을 때 고교 판 설정으로 잰 종합으로 분위를 맞춰, 같은 시드라도 앞서 게임을 만들었느냐에 따라
  // 세계가 달라지고 게임에서 잰 종합이 실제 눈금보다 1쯤 높았다 (기본 세계 rev 9, 2026-12-17)
  applyNbaRules(start, ERA_2026);
  const rng = makeRng((seed * 2654435761) >>> 0);
  const franchises = VIRTUAL_FRANCHISES.map((f) => ({ ...f, from: start, look: f.look && { ...f.look, colors: [...f.look.colors] as [string, string] } }));
  const ids = franchises.map((f) => f.id);
  const rules = seasonRules(start);
  const alive = calibrate(history(rng, seed, start), franchises.length).sort((a, b) => marketValue(b.p) - marketValue(a.p));
  const sizes = ids.map(() => clamp(GEN.rosters[0] + (rng.chance(0.85) ? 1 : 0), rules.rosterMin, rules.rosterMax));
  const total = sizes.reduce((s, x) => s + x, 0);
  const rostered = alive.slice(0, total);
  const free = alive.slice(total, total + GEN.freeAgents);
  const teams = assign(rng, ids, rostered, sizes);

  const rosters: PackRoster[] = [];
  for (const tid of ids) {
    const list = teams[tid];
    for (const b of list) {
      b.p.contract = contractOf(rng, b, start);
      if (b.round) b.p.draft = { year: b.year, round: b.round, pick: b.pick!, teamId: b.p.contract.rookie ? tid : ids[Math.floor(rng.next() * ids.length)] };
    }
    // 연봉 총액: 사치세 선 아래로 (신인 계약은 두고 일반 계약을 줄인다)
    const pay = list.reduce((s, b) => s + b.p.contract.salary, 0);
    if (pay > PAY.taxLine) {
      const fixed = list.filter((b) => b.p.contract.rookie).reduce((s, b) => s + b.p.contract.salary, 0);
      const k = (PAY.taxLine - fixed) / Math.max(0.01, pay - fixed);
      for (const b of list) if (!b.p.contract.rookie) b.p.contract.salary = Math.max(PAY.min, Math.round(b.p.contract.salary * k * 10000) / 10000);
    }
    for (const b of list) rosters.push(specOfPlayer(b.p, tid));
  }
  const freeAgents = free.map((b) => {
    if (b.round) b.p.draft = { year: b.year, round: b.round, pick: b.pick!, teamId: ids[Math.floor(rng.next() * ids.length)] };
    const s = specOfPlayer(b.p, '');
    delete s.contract;
    return s;
  });

  return {
    format: PACK_FORMAT, version: PACK_VERSION, id: id ?? `random-${seed}`, rev: 1, seed,
    title: title ?? { kr: `무작위 세계 ${seed}`, en: `Random World ${seed}` },
    league: { name: { kr: '리그', en: 'League' }, short: '리그' },
    startSeason: start, era: { ...ERA_2026 },
    franchises, rosters, freeAgents,
  };
}
