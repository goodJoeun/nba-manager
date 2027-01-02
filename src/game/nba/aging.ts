// 선수의 성장, 하락, 은퇴 (docs/NBA_PLAN.md 7절). 시즌이 끝날 때 한 번 적용한다.
//
// 전성기(curve.peak)는 데이터에서 가장 좋았던 시즌의 수준이다. 실제 선수는 그 수준에 한두 해 닿을 뿐, 전성기 나이대의 보통 해는 3쯤 낮고
// 스물여덟부터 조금씩 내려간다 (1990~2023 출전 1000분 이상 시즌: 25~27세 -2.9, 29세 -4.3, 31세 -6.4, 33세 -8.4).
// 그래서 선수가 다가가는 수준(plateau)을 전성기보다 primeGap 낮게 두고 해마다 흔들어(hold), 좋은 해에 전성기에 닿게 한다.
// 이것이 없으면 모두가 가장 좋았던 해의 수준으로 여러 해를 버텨 리그 전체가 해마다 부푼다 (1984 → 1994 구단 상위 8명 평균 +1.6).
// 성장: 전성기 나이(peakAge) 전에는 지금 종합과 plateau의 차이를 남은 햇수에 나눠 다가간다 (front배 빠르게: 실제로도 20대 초반에 많이 큰다).
//       얼마나 다가가는지는 육성 배율이 정한다: 뛴 시간(가장 크다), 훈련 강도, 코치진, 성격. 벤치에 묵히면 전성기에 못 미친 채 나이를 먹는다.
//       전성기 나이를 넘겨서도 plateau에 못 미쳤으면 조금씩 따라잡는다 (늦게 피는 선수).
//       육성 배율은 속도만이 아니라 전성기 자체도 조금 옮긴다 (potential): 전성기 나이 전의 해마다 (배율 - pivot) × rate만큼,
//       모두 합쳐 ±max 안에서. 출전 시간·훈련·코치를 잘 챙긴 유망주는 기대를 넘고, 벤치에 묵힌 유망주는 기대에 못 미친다 (devShift에 쌓는다)
// 하락: 하락 나이(declineAge)부터 해마다 커진다. 운동 능력이 먼저 떨어진다 (player.ts DECAY_W).
// 은퇴: 서른 넘어 기량이 벤치 수준 아래로 내려가면 은퇴 확률이 생기고 나이가 많을수록 높다. 실제 은퇴 나이 쪽으로 조금 끌어당긴다.
import { ovrOf, reachOvr } from './player.ts';
import type { Rng } from '../rng.ts';
import type { NbaPlayer, TrainingIntensity } from './types.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export const AGING = {
  front: 1.35, // 남은 햇수보다 이만큼 빨리 다가간다 (1이면 전성기 나이에 딱 닿는다)
  // 뛴 시간에 따른 육성 배율: 0분 base, full분(평균 20분 × 80경기) 1, 그 위로는 max까지
  play: { base: 0.62, full: 1600, max: 1.15 },
  intensity: { light: 0.9, normal: 1, hard: 1.15 } as Record<TrainingIntensity, number>, // 세게 하면 더 크지만 더 다친다 (league.ts BODY.intensityInjury)
  trait: { worker: 1.08, lazy: 0.9, genius: 1.04 } as Record<string, number>,
  noise: 1.1, // 해마다의 운 (종합)
  primeGap: 1.5, // 전성기 나이대에 머무는 수준 = 전성기 - primeGap
  erosion: { from: 27, perYear: 0.9 }, // 이 나이부터 하락 나이 전까지도 머무는 수준이 해마다 이만큼 내려간다
  late: 0.3, // 전성기 나이를 넘긴 뒤 머무는 수준까지 남은 차이를 해마다 이만큼 따라잡는다 (육성 배율을 곱한다)
  settle: 0.35, // 머무는 수준보다 높으면 해마다 이만큼 되돌아간다
  hold: 1.3, // 전성기 구간의 해마다 흔들림. 되돌림과 함께 여러 해 가운데 좋은 해는 전성기에 닿는다
  potential: { rate: 1, pivot: 1, max: 3 }, // 육성 배율이 전성기를 옮기는 정도 (pivot은 AI 구단 선수들의 평균 배율쯤: 리그 전체는 부풀지 않는다)
  decline: { base: 1.6, perYear: 0.55, max: 7, noise: 0.9, ironman: 0.8 },
};

export interface DevContext { minutes: number; intensity: TrainingIntensity; staff: number; extra?: number } // extra: 감독의 결정으로 더한 몫 (people.ts)

// 육성 배율 (화면에도 보여 줄 수 있게 따로 둔다)
export function devFactor(p: NbaPlayer, c: DevContext) {
  const P = AGING.play;
  const play = Math.min(P.max, P.base + (1 - P.base) * (c.minutes / P.full));
  return clamp(play * AGING.intensity[c.intensity] * c.staff * (AGING.trait[p.trait ?? ''] ?? 1) * (1 + (c.extra ?? 0)), 0.45, 1.4);
}

// 선수가 다가가는(전성기 나이대에 머무는) 수준
export const plateauOf = (p: NbaPlayer) => p.curve.peak - AGING.primeGap - AGING.erosion.perYear * Math.max(0, p.age - AGING.erosion.from + 1);

// 한 시즌이 끝났을 때의 성장·하락. 돌려주는 값: 종합의 변화
export function develop(rng: Rng, p: NbaPlayer, c: DevContext) {
  const before = ovrOf(p);
  const { peakAge, declineAge } = p.curve;
  const f = devFactor(p, c);
  const plateau = plateauOf(p);
  let target = before;
  if (p.age >= declineAge) {
    const D = AGING.decline;
    const drop = Math.min(D.max, D.base + D.perYear * (p.age - declineAge)) * (p.trait === 'ironman' ? D.ironman : 1) + rng.gauss(0, D.noise);
    target = before - Math.max(0, drop);
  } else if (p.age < peakAge) {
    const P = AGING.potential;
    const shift = clamp((p.devShift ?? 0) + P.rate * (f - P.pivot), -P.max, P.max) - (p.devShift ?? 0);
    p.devShift = (p.devShift ?? 0) + shift;
    p.curve.peak = Math.min(99, p.curve.peak + shift);
    const years = peakAge - p.age;
    const step = (plateau + shift - before) * Math.min(1, AGING.front / (years + 0.5)) * f;
    // 어린 선수가 개인 훈련을 실전에서 소화하면 전성기까지 남은 성장분 일부를 앞당긴다.
    // 잠재력 자체를 올리지 않고, 20분 안팎의 로테이션 이상으로 무리하게 뛰게 할 유인을 줄인다.
    const days = Object.values(p.practice ?? {}).reduce((s, n) => s + n, 0);
    const experience = clamp((c.minutes - 300) / 1200, 0, 1) * Math.min(1, days / 160);
    const runway = clamp((plateau - before - step) / 6, 0, 1);
    const acceleration = experience * runway * clamp((26 - p.age) / 4, 0, 1);
    target = before + step + acceleration + rng.gauss(0, AGING.noise);
  } else if (before < plateau) {
    target = before + (plateau - before) * AGING.late * f + rng.gauss(0, AGING.hold);
  } else {
    target = before + (plateau - before) * AGING.settle + rng.gauss(0, AGING.hold);
  }
  target = Math.min(99, target);
  if (target > before) reachOvr(p, target, 'grow');
  else if (target < before) reachOvr(p, target, 'decay');
  return ovrOf(p) - before;
}

// 은퇴 확률. 나이·기량, 실제 은퇴 나이
// 나이별 기준은 실제로 다음 시즌에 뛰지 못한 비율(20경기 넘게 뛴 선수, 1985~2022: 30~32세 0.15, 33~35세 0.22, 36세 넘어 0.36)보다 낮다.
// 그 가운데 일부는 팀을 찾지 못해서다 (아래 unsigned). 예전 값(33세 0.08 ~ 36세 0.32)에서는 33~35세 종합 70~75인 선수의 0.36이 떠났다 (실제 0.05)
export const RETIRE = {
  byAge: [[30, 0.01], [32, 0.03], [33, 0.05], [34, 0.08], [35, 0.12], [36, 0.18], [37, 0.26], [38, 0.36], [39, 0.5], [40, 0.65]] as [number, number][],
  bench: 66, // 이보다 낮으면 은퇴를 더 생각한다
  low: 1.3, good: 0.6, star: 0.3, // 기량에 따른 배율 (bench 아래, bench+6 위, bench+14 위)
  pastReal: 2.2, beforeReal: 0.5, // 실제 은퇴 나이를 넘겼으면 / 아직 두 해 넘게 남았으면
  maxAge: 43,
};
export function retireChance(p: NbaPlayer, unsigned: boolean) {
  if (p.age >= RETIRE.maxAge) return 1;
  const ovr = ovrOf(p);
  if (unsigned && (p.age >= 30 || ovr < 58)) return 0.85; // 팀을 찾지 못한 선수
  const base = [...RETIRE.byAge].reverse().find(([a]) => p.age >= a)?.[1] ?? 0;
  if (!base) return 0;
  const skill = ovr < RETIRE.bench ? RETIRE.low : ovr >= RETIRE.bench + 14 ? RETIRE.star : ovr >= RETIRE.bench + 6 ? RETIRE.good : 1;
  const real = p.real?.retire;
  const history = real == null ? 1 : p.age >= real ? RETIRE.pastReal : p.age < real - 2 ? RETIRE.beforeReal : 1;
  return clamp(base * skill * history, 0, 0.97);
}
