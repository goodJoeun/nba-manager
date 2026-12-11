// 볼 점유: 선수가 제 기량을 내려면 공을 얼마나 오래 쥐어야 하는가, 공이 없을 때 기량이 얼마나 남는가 (NBA_PLAN 5.1절).
// 두 값은 전성기 기록에서 셈해 명세에 적혀 있다 (scripts/nba/calibrate-ball.ts). 엔진은 이 값을 쓰지 않는다:
// 주도형이 모이면 저마다 덜 쏘아 합이 줄어드는 것은 엔진이 슛을 나누는 방식에서 이미 실제만큼 나온다 (scripts/nba/ball-replay.ts).
// 여기는 그 짜임을 화면에 보이기 위한 자리다: 선수의 유형과 코트 위 다섯의 점유.
import type { NbaPlayer } from './types.ts';

export type BallType = 'solo' | 'lead' | 'both' | 'quick' | 'off';
export type BallState = 'lack' | 'ok' | 'tight' | 'crowded';
export const BALL = {
  // 볼 점유 필요도의 선 (이 값부터 그 유형). 리그의 중간은 0.25, 열에 하나가 0.49를 넘는다
  types: [['solo', 0.7], ['lead', 0.5], ['both', 0.33], ['quick', 0.2], ['off', 0]] as [BallType, number][],
  offBall: [0.72, 0.55], // 오프볼 가치: 이 위는 상, 그 아래는 중, 그 아래는 하
  // 코트 위에서 볼 점유 필요도가 가장 높은 셋의 합. 실제 구단들에서 1.0 아래는 기대보다 공격이 덜 나왔고(주도할 선수가 없다),
  // 1.7을 넘으면 100번의 공격권에 1.5점쯤 덜 나왔다 (5.1절)
  lack: 1.0, tight: 1.5, crowded: 1.7,
  unknown: [0.25, 0.62] as [number, number], // 값이 없는 선수 (생성 선수): 리그의 중간
};
export const BALL_TYPE_LABEL: Record<BallType, string> = { solo: '독점형', lead: '주도형', both: '양립형', quick: '간결형', off: '오프볼형' };
// 유형의 뜻 (화면의 설명)
export const BALL_TYPE_INFO: Record<BallType, string> = {
  solo: '공을 오래 쥐고 스스로 만들어야 제 기량이 나온다. 같은 코트에 공을 쥐려는 선수가 많으면 가장 많이 깎인다.',
  lead: '공을 쥐고 공격을 이끈다. 주도형·독점형이 셋 모이면 저마다 덜 쏘아 합이 줄어든다.',
  both: '공을 쥐어도, 동료에게 맡겨도 기량이 난다.',
  quick: '짧게 받아 처리한다. 주도형 옆에서 효율이 오른다.',
  off: '공 없이 움직여 받아 넣는다. 공을 쥐려는 동료가 있어야 산다.',
};
export const OFF_BALL_INFO = ['공이 없을 때 기량이 많이 줄어든다', '공이 없을 때 기량이 조금 줄어든다', '공이 없어도 기량이 남는다 (받아 쏘기·컷·풋백)'];
export const BALL_STATE_SHORT: Record<BallState, string> = { lack: '부족', ok: '알맞음', tight: '조금 많음', crowded: '너무 많음' };
export const BALL_STATE_TEXT: Record<BallState, string> = {
  lack: '공격을 주도할 선수가 부족하다',
  ok: '볼 점유가 알맞다',
  tight: '공을 쥐려는 선수가 조금 많다',
  crowded: '공을 쥐려는 선수가 너무 많다',
};

export const ballOf = (p: Pick<NbaPlayer, 'ball'>) => p.ball ?? BALL.unknown;
export const ballType = (p: Pick<NbaPlayer, 'ball'>): BallType => BALL.types.find(([, from]) => ballOf(p)[0] >= from)![0];
// 오프볼 가치의 등급: 2 상, 1 중, 0 하
export const offBallGrade = (p: Pick<NbaPlayer, 'ball'>) => { const v = ballOf(p)[1]; return v >= BALL.offBall[0] ? 2 : v >= BALL.offBall[1] ? 1 : 0; };
export const ballLabel = (p: Pick<NbaPlayer, 'ball'>) => `${BALL_TYPE_LABEL[ballType(p)]} · 오프볼 ${'하중상'[offBallGrade(p)]}`;
export const ballInfo = (p: Pick<NbaPlayer, 'ball'>) => `${BALL_TYPE_LABEL[ballType(p)]}: ${BALL_TYPE_INFO[ballType(p)]} 오프볼 ${'하중상'[offBallGrade(p)]}: ${OFF_BALL_INFO[offBallGrade(p)]}.`;

// 코트 위 다섯(선발)의 짜임
export function lineupBall(five: Pick<NbaPlayer, 'ball'>[]) {
  const top3 = five.map((p) => ballOf(p)[0]).sort((a, b) => b - a).slice(0, 3).reduce((s, v) => s + v, 0);
  const state: BallState = top3 < BALL.lack ? 'lack' : top3 >= BALL.crowded ? 'crowded' : top3 >= BALL.tight ? 'tight' : 'ok';
  return { top3: Math.round(100 * top3) / 100, state, text: BALL_STATE_TEXT[state] };
}
