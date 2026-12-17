// 구단별 난이도 (NBA_PLAN 15절 6단계): 새 게임의 구단 고르기에 보인다.
// 전력 순위 하나로만 매기면 늙은 강팀과 젊은 약팀의 앞날을 놓친다. 둘을 리그 안의 표준 점수로 섞는다:
//   지금   구단 전력 (종합 상위 8명 평균, teamStrength)
//   앞날   3년 뒤 종합의 어림(contracts.ts outlook, 리그가 보는 눈) 상위 8명 평균. 젊은 유망주가 많으면 오르고 주축이 늙었으면 내린다
//   여유   다음 시즌에 이미 묶인 연봉(남은 해가 2년 넘는 계약, 연장, 정리한 선수의 잔여 연봉)을 뺀 몫 (캡 = 1). 화면에 보이기만 한다
// 몫(DIFFICULTY.w)은 AI끼리 돌린 리그(기본 세계·무작위 세계 둘 × 시드 둘, 다섯 시즌)에서 개막의 점수와 그 뒤 승률의 순위 상관으로 잰 값이다
// (scripts/balance/nba-difficulty.ts, 2026-12-17). 다섯 시즌 평균 승률과의 상관: 전력만 0.65, 앞날만 0.70, 지금 .2 · 앞날 .8이 0.72로 가장 높다
// (2년 차부터만 보면 0.52 → 0.59). 연봉 여유는 거꾸로 간다(-0.44): 강팀일수록 연봉이 차 있다. 그래서 점수에는 넣지 않는다.
import { teamStrength } from './league.ts';
import { deadPay, outlook, profileOf } from './contracts.ts';
import type { NbaCareer, NbaTeam } from './types.ts';

export const DIFFICULTY = {
  horizon: 3, // 앞날을 보는 햇수
  w: { now: 0.2, later: 0.8, room: 0 },
  // 점수 순위의 분위로 나눈다 (23개 구단이면 4·11·18위까지, 30개면 5·14·23위까지가 한 칸이다)
  cuts: [0.18, 0.48, 0.79],
  labels: ['쉬움', '보통', '어려움', '매우 어려움'],
};

export interface TeamOutlook { now: number; later: number; room: number }
export interface Difficulty extends TeamOutlook { score: number; rank: number; level: number }

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const top8 = (xs: number[]) => mean([...xs].sort((a, b) => b - a).slice(0, 8));

export function teamOutlook(team: NbaTeam, horizon = DIFFICULTY.horizon): TeamOutlook {
  const later = top8(team.players.map((p) => outlook(profileOf(p), horizon)));
  const tied = team.players.reduce((s, p) => s + (p.contract.years >= 2 ? p.contract.salary : p.contract.ext?.salary ?? 0), 0) + deadPay(team, 1);
  return { now: teamStrength(team), later, room: 1 - tied };
}

export const levelOf = (rank: number, n: number) => {
  const x = rank / n;
  const i = DIFFICULTY.cuts.findIndex((c) => x <= c);
  return i < 0 ? DIFFICULTY.cuts.length : i;
};

// 리그의 모든 구단(ids)의 난이도. 점수가 높을수록 쉽다
export function difficulties(c: NbaCareer, ids: string[], w = DIFFICULTY.w): Map<string, Difficulty> {
  const o = ids.map((id) => ({ id, ...teamOutlook(c.teams[id]) }));
  const z = (k: keyof TeamOutlook) => {
    const m = mean(o.map((x) => x[k])), sd = Math.sqrt(mean(o.map((x) => (x[k] - m) ** 2))) || 1;
    return new Map(o.map((x) => [x.id, (x[k] - m) / sd]));
  };
  const zn = z('now'), zl = z('later'), zr = z('room');
  const scored = o.map((x) => ({ ...x, score: w.now * zn.get(x.id)! + w.later * zl.get(x.id)! + w.room * zr.get(x.id)! })).sort((a, b) => b.score - a.score);
  return new Map(scored.map((x, i) => [x.id, { now: x.now, later: x.later, room: x.room, score: x.score, rank: i + 1, level: levelOf(i + 1, scored.length) }]));
}
