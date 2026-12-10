// NBA 판 선수: 데이터(RosterSpec·ProspectSpec)에서 만들기, 능력치 = 들어올 때의 능력치 + 성장 - 하락, 기록.
// 성장과 하락은 능력치마다 비중이 다르다 (docs/NBA_PLAN.md 7절):
//   성장: 기술(골밑·슛·드리블)과 이해(공격IQ·수비IQ·팀 수비)가 크게, 키는 그대로. 실제 비율에서 만든 전문 능력치(패스·리바운드·블록·지구력)는 조금만
//   하락: 운동 능력(스피드·점프·지구력·마무리·블록)이 먼저 크게, 기술은 천천히, 공격IQ·수비IQ는 그대로
import { overall } from '../match/engine.ts';
import { RATING_KEYS } from '../team/generate.ts';
import { rollPeak, specRatings } from './draft.ts';
import type { Rng } from '../rng.ts';
import type { RatingKey, Ratings } from '../types.ts';
import type { CareerLine, Contract, NbaPlayer, ProspectSpec, RosterSpec, StatTotals } from './types.ts';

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
const KEYS: Key[] = [...RATING_KEYS, 'blk'];

export function ratingsOf(p: Pick<NbaPlayer, 'base' | 'grow' | 'decay'>): Ratings {
  const r = {} as Ratings;
  for (const k of KEYS) {
    const b = p.base[k];
    if (b == null) continue;
    r[k as RatingKey] = Math.round(clamp(b + p.grow * GROW_W[k] - p.decay * DECAY_W[k], 5, 99));
  }
  return r;
}
export const refresh = (p: NbaPlayer) => { p.ratings = ratingsOf(p); return p; };
export const ovrOf = (p: Pick<NbaPlayer, 'id' | 'name' | 'pos' | 'ratings'>) => overall(p);

// 종합이 target이 되는 성장(또는 하락) 값을 찾는다. 종합은 둘 다에 대해 단조라 이분 탐색으로 푼다
export function reachOvr(p: NbaPlayer, target: number, field: 'grow' | 'decay') {
  const sign = field === 'grow' ? 1 : -1;
  const at = (x: number) => overall({ ...p, ratings: ratingsOf({ ...p, [field]: x }) });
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
    potential: 50, hidden: { consistency: spec.consistency, shots: spec.shots, steals: spec.steals },
    condition: 100, injuredDays: 0, progress: {}, focus: null, trait: spec.trait,
    age: o.age, exp: o.exp,
    curve: { peak: Math.max(rolled.peak, overall({ id: '', name: '', pos: spec.pos, ratings: base })), peakAge: spec.peakAge, declineAge: spec.declineAge },
    realId: spec.id,
    real: {
      pick: 'real' in spec ? spec.real?.pick : (spec as RosterSpec).draft?.pick,
      teamId: 'real' in spec ? spec.real?.teamId : (spec as RosterSpec).draft?.teamId,
      peak: spec.peak, ceiling: spec.ceiling, retire: spec.retire,
    },
    contract: o.contract, since: o.season, stats: emptyStats(), career: [],
  };
  if ('fragile' in rolled && rolled.fragile) p.fragile = rolled.fragile;
  return p;
}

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
