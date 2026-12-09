// 계약과 자유계약 시장 (docs/NBA_PLAN.md 10.2절의 간단한 판. 트레이드는 아직 없다).
// 연봉은 그 시즌 샐러리캡에 대한 비율이다 (rules.ts capOf). 시대가 바뀌어도 같은 눈금으로 비교된다.
//   신인: 1라운드는 순위별 정액 4년, 2라운드는 최저 연봉 2년
//   재계약: 계약이 끝나면 구단이 붙잡을지(가치와 연봉 총액), 선수가 남을지(팀 성적·출전 시간·구단 수준)를 따진다.
//           신인 계약이 끝난 선수는 구단이 붙잡으면 남는다 (제한적 FA)
//   FA 시장: 가치가 높은 선수부터, 캡 여유가 있거나 최저 연봉으로 데려갈 수 있는 구단들이 제안하고 선수가 고른다
//   소프트캡: 자기 선수와의 재계약은 캡을 넘겨도 된다. AI 구단은 사치세 선(taxLine) 아래로만 붙잡는다
import { ovrOf } from './player.ts';
import type { Rng } from '../rng.ts';
import type { Contract, NbaPlayer, NbaTeam } from './types.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export const PAY = {
  min: 0.012, max: 0.3,
  // 가치(종합 + 젊은 선수의 성장 기대) -> 연봉 (캡 대비). 사이는 직선
  curve: [[60, 0.012], [64, 0.02], [68, 0.035], [72, 0.06], [76, 0.095], [80, 0.14], [84, 0.2], [88, 0.26], [92, 0.3]] as [number, number][],
  oldFrom: 32, oldCut: 0.08, // 이 나이부터 해마다 이만큼 깎아 부른다
  rookieTop: 0.08, rookieLast: 0.02, rookieYears: 4, secondYears: 2,
  taxLine: 1.18, // AI 구단이 재계약으로 넘기지 않는 연봉 총액 (캡의 배수)
};

const lerp = (curve: [number, number][], x: number) => {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) if (x <= curve[i][0]) {
    const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
    return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
  }
  return curve.at(-1)![1];
};

// 구단들이 보는 선수의 가치: 지금 종합 + 나이에 따른 성장 기대 (실제 전성기는 모른다). 서른이 넘으면 깎는다
const GROW_AHEAD: Record<number, number> = { 19: 9, 20: 8, 21: 6.5, 22: 5, 23: 3.5, 24: 2.2, 25: 1.2, 26: 0.5 };
export function marketValue(p: NbaPlayer) {
  const ovr = ovrOf(p);
  return ovr + (GROW_AHEAD[p.age] ?? 0) * 0.6 - Math.max(0, p.age - 30) * 0.8;
}
export const askOf = (p: NbaPlayer) => clamp(lerp(PAY.curve, marketValue(p)) * (1 - PAY.oldCut * Math.max(0, p.age - PAY.oldFrom + 1)), PAY.min, PAY.max);
export const yearsFor = (p: NbaPlayer, rng: Rng) => (p.age <= 26 ? rng.int(3, 5) : p.age <= 30 ? rng.int(2, 4) : p.age <= 33 ? rng.int(1, 2) : 1);

export const rookieContract = (round: number, pick: number): Contract => round === 1
  ? { salary: PAY.rookieTop - ((PAY.rookieTop - PAY.rookieLast) * (pick - 1)) / 29, years: PAY.rookieYears, rookie: true }
  : { salary: PAY.min, years: PAY.secondYears, rookie: true };

export const payroll = (team: NbaTeam) => team.players.reduce((s, p) => s + p.contract.salary, 0);

// 선수가 이 구단에 남거나 오고 싶은 정도 (0~1 남짓): 팀 성적, 구단 수준, 뛸 자리
export function appeal(team: NbaTeam, winPct: number, p: NbaPlayer) {
  const better = team.players.filter((x) => x !== p && ovrOf(x) > ovrOf(p) + 1).length;
  const role = better < 5 ? 0.25 : better < 8 ? 0.1 : -0.1;
  return 0.5 + 0.6 * (winPct - 0.5) + 0.25 * ((team.prestige - 50) / 50) + role;
}
