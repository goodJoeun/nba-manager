// NBA 판 선수: 데이터(RosterSpec·ProspectSpec)에서 만들기, 능력치 = 들어올 때의 능력치 + 성장 - 하락, 기록.
// 성장과 하락은 능력치마다 비중이 다르다 (docs/NBA_PLAN.md 7절):
//   성장: 실제 기록이 있는 선수는 자기 전성기 시즌들의 능력치 모양 쪽으로 자란다 (명세의 grow, build-data.ts). 커리는 슛이, 야니스는 골밑과 운동 능력이 큰다.
//         기록이 없는 선수(추정·생성 선수)는 GROW_W: 기술(골밑·슛·드리블)과 이해(공격IQ·수비IQ·팀 수비)가 크게, 키는 그대로.
//         실제 비율에서 만든 전문 능력치(패스·리바운드·블록·지구력)는 조금만
//   하락: 운동 능력(스피드·점프·지구력·마무리·블록)이 먼저 크게, 기술은 천천히, 공격IQ·수비IQ는 그대로
// 능력치의 상한은 RATING_MAX(99)다 (draft.ts)
import { composites } from '../match/engine.ts';
import { RATING_KEYS } from '../team/generate.ts';
import { RATING_MAX, rollPeak, specRatings } from './draft.ts';
import type { Rng } from '../rng.ts';
import type { BasePlayer, Hidden, RatingKey, Ratings } from '../types.ts';
import type { AgeTendency, CareerLine, Contract, NbaPlayer, ProspectSpec, RosterSpec, StatTotals } from './types.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

type Key = RatingKey | 'blk';
export const GROW_W: Record<Key, number> = {
  hgt: 0, str: 0.8, spd: 0.4, jmp: 0.4, end: 0.5, ins: 1, dnk: 0.8, ft: 0.6, mid: 1, tp: 1,
  oiq: 1.2, diq: 1.2, mdf: 1, tdf: 1.1, drb: 1, pss: 0.5, reb: 0.4, blk: 0.3,
};
export const DECAY_W: Record<Key, number> = {
  hgt: 0, str: 0.4, spd: 1.6, jmp: 1.6, end: 1.3, ins: 0.7, dnk: 1.4, ft: 0.2, mid: 0.4, tp: 0.4,
  oiq: 0, diq: 0.1, mdf: 1.2, tdf: 0.6, drb: 0.9, pss: 0.3, reb: 0.8, blk: 1.2,
};
// 성장 비중을 배열로 적을 때의 순서 (명세의 grow, 선수의 growW)
export const GROW_KEYS: Key[] = [...RATING_KEYS, 'blk'];

export function ratingsOf(p: Pick<NbaPlayer, 'base' | 'grow' | 'decay' | 'growW'>): Ratings {
  const r = {} as Ratings;
  GROW_KEYS.forEach((k, i) => {
    const b = p.base[k];
    if (b == null) return;
    r[k as RatingKey] = Math.round(clamp(b + p.grow * (p.growW?.[i] ?? GROW_W[k]) - p.decay * DECAY_W[k], 5, RATING_MAX));
  });
  return r;
}
export const refresh = (p: NbaPlayer) => { p.ratings = ratingsOf(p); return p; };

// NBA 판 종합 (docs/NBA_PLAN.md 13.4). 고교 판 종합(engine.ts overall)은 공격 55·수비 45의 직선 식이라, 상한 99 아래에서 종합 95를 넘으려면
// 거의 모든 능력치가 99여야 했다 (커리의 힘·리바운드까지). NBA 판은 같은 공격·수비 묶음을 엔진에서 잰 힘의 몫으로 섞는다
// (scripts/balance/nba-power.ts: 보통 주전 하나를 능력치가 제각각인 선수로 바꿔 82경기를 돌리고 득실 변화를 맞춘다, 1984·2016 규칙의 평균).
//   - 가장 나은 슛은 knee를 넘으면 힘이 제곱으로 커진다: 슛이 가장 좋은 선수에게 공이 몰려 그 실력이 더 많은 슛에 쓰인다.
//     FM이 17을 넘는 능력치에 CA를 더 매기는 것과 같은 모양이라, 장기가 뛰어난 선수는 다른 능력치가 보통이어도 종합이 높다
//   - 블록(실제 블록 비율에서 환산한 능력치)도 엔진에서 득실을 움직인다
// 종합 = a + b × 힘. a·b는 실제 선수들(1984 개막 로스터와 드래프트 풀의 전성기)의 힘을 고교 판 종합에 거꾸로 맞춰 정한다:
// 고교 판 종합이 같던 선수들은 평균적으로 새 종합도 같다 (종합 85 아래). 종합의 눈금(build-data.ts OVR_CURVE)은 그대로 쓴다
export const NBA_OVR = { offense: 5.7, defense: 6.12, star: 28.84, knee: 0.75, blocking: 3.13, a: -2.26, b: 6.94 };
export function nbaPower(p: BasePlayer) {
  const c = composites(p), w = NBA_OVR;
  const best = Math.max(c.rim, c.post, c.mid, c.three);
  const offense = best * 0.6 + (c.ballHandling + c.passing) * 0.2;
  const defense = Math.max(c.defInterior, c.defPerimeter) * 0.45 + Math.max(c.helpInterior, c.helpPerimeter) * 0.25 + c.rebounding * 0.3;
  return w.offense * offense + w.star * Math.max(0, best - w.knee) ** 2 + w.defense * defense + w.blocking * c.blocking;
}
export const nbaOverall = (p: BasePlayer) => Math.round(clamp(NBA_OVR.a + NBA_OVR.b * nbaPower(p), 1, 99));
export const ovrOf = (p: Pick<NbaPlayer, 'id' | 'name' | 'pos' | 'ratings'>) => nbaOverall(p);

// 종합이 target이 되는 성장(또는 하락) 값을 찾는다. 종합은 둘 다에 대해 단조라 이분 탐색으로 푼다
export function reachOvr(p: NbaPlayer, target: number, field: 'grow' | 'decay') {
  const sign = field === 'grow' ? 1 : -1;
  const at = (x: number) => nbaOverall({ ...p, ratings: ratingsOf({ ...p, [field]: x }) });
  let lo = p[field] - 40, hi = p[field] + 40;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if ((at(mid) - target) * sign < 0) lo = mid; else hi = mid;
  }
  p[field] = Math.max(0, (lo + hi) / 2);
  refresh(p);
}

export const emptyStats = (): StatTotals => ({ gp: 0, gs: 0, sec: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0 });
export const STAT_KEYS = Object.keys(emptyStats()) as (keyof StatTotals)[];
export const perGame = (s: StatTotals, k: keyof StatTotals) => (s.gp ? s[k] / s.gp : 0);
export const rebounds = (s: Pick<StatTotals, 'orb' | 'drb'>) => s.orb + s.drb;
// 한 경기 기여 (존 홀린저의 게임 스코어). 상과 가치 판단에 쓴다
export const gameScore = (s: StatTotals) =>
  s.pts + 0.4 * s.fgm - 0.7 * s.fga - 0.4 * (s.fta - s.ftm) + 0.7 * s.orb + 0.3 * s.drb + s.stl + 0.7 * s.ast + 0.7 * s.blk - 0.4 * s.pf - s.tov;

interface MakeOptions { id?: string; season: number; age: number; exp: number; contract: Contract; rng?: Rng; base?: Ratings }

// 데이터 명세 -> 선수. rng를 주면 능력치를 조금 흔들고(드래프트 풀) 이 세계의 전성기를 정한다 (rollPeak). 없으면 데이터 그대로 (1984-85 개막 로스터)
export function playerFromSpec(spec: ProspectSpec | RosterSpec, o: MakeOptions): NbaPlayer {
  const base = o.base ?? specRatings(spec, o.rng);
  const rolled = o.rng ? rollPeak(o.rng, spec as ProspectSpec) : { peak: spec.peak };
  const p: NbaPlayer = {
    id: o.id ?? spec.id, name: spec.name.kr || spec.name.en, en: spec.name.en, pos: spec.pos,
    ratings: base, base, grow: 0, decay: 0,
    potential: 50, hidden: hiddenOf(spec, o.age),
    condition: 100, injuredDays: 0, progress: {}, focus: null, trait: spec.trait,
    age: o.age, exp: o.exp,
    curve: { peak: Math.max(rolled.peak, nbaOverall({ id: '', name: '', pos: spec.pos, ratings: base })), peakAge: spec.peakAge, declineAge: spec.declineAge },
    realId: spec.id,
    real: {
      pick: 'real' in spec ? spec.real?.pick : (spec as RosterSpec).draft?.pick,
      teamId: 'real' in spec ? spec.real?.teamId : (spec as RosterSpec).draft?.teamId,
      peak: spec.expected ?? spec.peak, ceiling: spec.expected == null ? spec.ceiling : undefined, retire: spec.retire,
    },
    contract: o.contract, since: o.season, stats: emptyStats(), career: [],
  };
  if ('gen' in spec && spec.gen) { delete p.realId; delete p.real; } // 생성 선수 (pool.ts)
  if ('fragile' in rolled && rolled.fragile) p.fragile = rolled.fragile;
  if (spec.grow) p.growW = [...spec.grow];
  if (spec.byAge) p.byAge = spec.byAge;
  if (spec.ball) p.ball = spec.ball;
  return p;
}

// 나이에 따른 숨은 성향 (types.ts AgeTendency)
export function tendencyAt(points: number[], age: number) {
  if (age <= points[0]) return points[1];
  for (let i = 2; i < points.length; i += 2) {
    if (age <= points[i]) {
      const t = (age - points[i - 2]) / (points[i] - points[i - 2]);
      return Math.exp(Math.log(points[i - 1]) * (1 - t) + Math.log(points[i + 1]) * t);
    }
  }
  return points[points.length - 1];
}
function setTendencies(h: Hidden, byAge: AgeTendency | undefined, age: number) {
  for (const k of ['shots', 'threes', 'fouls'] as const) {
    const points = byAge?.[k];
    if (points) h[k] = Math.round(100 * tendencyAt(points, age)) / 100;
  }
  return h;
}
export const ageTendencies = (p: NbaPlayer) => setTendencies(p.hidden, p.byAge, p.age);
// 명세의 숨은 능력치 (그 나이의 성향)
export const hiddenOf = (spec: ProspectSpec | RosterSpec, age: number): Hidden =>
  setTendencies({ consistency: spec.consistency, shots: spec.shots, steals: spec.steals, threes: spec.threes, fouls: spec.fouls }, spec.byAge, age);
// 한 살 먹는다 (숨은 성향도 그 나이의 값으로)
export const ageUp = (p: NbaPlayer) => { p.age++; ageTendencies(p); };

// 이번 시즌 기록을 커리어 기록 한 줄로 넘긴다
export function closeSeason(p: NbaPlayer, season: number, teamId: string, playoffs?: StatTotals) {
  if (p.stats.gp || playoffs?.gp) {
    const line: CareerLine = { season, teamId, age: p.age, ovr: ovrOf(p), ...p.stats };
    if (p.movedFrom?.length) line.teams = [...p.movedFrom, teamId];
    if (playoffs?.gp) line.playoffs = playoffs;
    p.career.push(line);
  }
  p.stats = emptyStats();
  delete p.movedFrom;
}
