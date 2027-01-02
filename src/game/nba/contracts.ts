// 계약과 자유계약 시장, 선수의 트레이드 가치 (docs/NBA_PLAN.md 10.2절. 트레이드의 판단과 찾기는 trade.ts).
// 연봉은 그 시즌 샐러리캡에 대한 비율이다 (rules.ts capOf). 시대가 바뀌어도 같은 눈금으로 비교된다.
//   신인: 1라운드는 순위별 정액 4년, 2라운드는 최저 연봉 2년
//   재계약: 계약이 끝나면 구단이 붙잡을지(가치와 연봉 총액), 선수가 남을지(팀 성적·출전 시간·구단 수준)를 따진다.
//           신인 계약이 끝난 선수는 구단이 붙잡으면 남는다 (제한적 FA)
//   FA 시장: 가치가 높은 선수부터, 캡 여유가 있거나 최저 연봉으로 데려갈 수 있는 구단들이 제안하고 선수가 고른다
//   소프트캡: 자기 선수와의 재계약은 캡을 넘겨도 된다. AI 구단은 사치세 선(taxLine) 아래로만 붙잡는다
//   트레이드: 트레이드 뒤 캡을 넘는 구단은 보낸 연봉의 125% + 캡의 1%까지만 받는다 (salaryFits). 선수의 가치는 아래 playerWorth
import { ovrOf } from './player.ts';
import { winPct } from './playoffs.ts';
import type { Rng } from '../rng.ts';
import type { Contract, NbaPlayer, NbaTeam, Record82, TeamMode, TradeWindow } from './types.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export const PAY = {
  min: 0.012, max: 0.3,
  // 가치(종합 + 젊은 선수의 성장 기대) -> 연봉 (캡 대비). 사이는 직선
  curve: [[60, 0.012], [64, 0.02], [68, 0.035], [72, 0.06], [76, 0.095], [80, 0.14], [84, 0.2], [88, 0.26], [92, 0.3]] as [number, number][],
  oldFrom: 32, oldCut: 0.08, // 이 나이부터 해마다 이만큼 깎아 부른다
  rookieTop: 0.08, rookieLast: 0.02, rookieYears: 4, secondYears: 2,
  taxLine: 1.18, // AI 구단이 재계약으로 넘기지 않는 연봉 총액 (캡의 배수)
  // 최저 연봉 총액 (캡의 배수). 실제 리그에도 최저 팀 연봉이 있다 (지금은 캡의 90%, 모자란 만큼을 선수들에게 준다).
  // 연봉을 덜어 내는 트레이드로 이 아래가 될 수 없고(trade.ts legal), 개막 때 이 아래면 모자란 만큼을 선수들 연봉에 나눠 더한다(league.ts offseason)
  floor: 0.4,
};

const lerp = (curve: [number, number][], x: number) => {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) if (x <= curve[i][0]) {
    const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
    return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
  }
  return curve.at(-1)![1];
};

// 구단들이 보는 선수의 가치 (재계약·FA·연봉·확장 드래프트): 지금 종합 + 앞으로 클 몫. 서른이 넘으면 깎는다.
// 앞으로 클 몫은 나이로 본 리그 평균(GROW_AHEAD)에, 선수가 리그에서 뛴 해만큼 알아본 실제 전성기까지 남은 몫(전성기 - 1.5 - 종합)을 섞는다.
// 섞는 비중은 트레이드의 어림과 같다 (OUTLOOK.seen, 16절 10번). 이것이 없으면 트레이드에서는 비싸게 보는 곧 클 선수를 재계약 때 놓아준다
const GROW_AHEAD: Record<number, number> = { 19: 9, 20: 8, 21: 6.5, 22: 5, 23: 3.5, 24: 2.2, 25: 1.2, 26: 0.5 };
export function upside(p: NbaPlayer) {
  const ahead = GROW_AHEAD[p.age] ?? 0;
  const w = p.age < OUTLOOK.peakAge ? seenWeight(p.exp) : 0;
  return w > 0 ? (1 - w) * ahead + w * (p.curve.peak - 1.5 - ovrOf(p)) : ahead;
}
export const marketValue = (p: NbaPlayer) => ovrOf(p) + upside(p) * 0.6 - Math.max(0, p.age - 30) * 0.8;
// 이 수준·나이의 선수가 부르는 연봉 (캡 대비)
export const fairPay = (value: number, age: number) => clamp(lerp(PAY.curve, value) * (1 - PAY.oldCut * Math.max(0, age - PAY.oldFrom + 1)), PAY.min, PAY.max);
export const askOf = (p: NbaPlayer) => fairPay(marketValue(p), p.age);
export const yearsFor = (p: NbaPlayer, rng: Rng) => (p.age <= 26 ? rng.int(3, 5) : p.age <= 30 ? rng.int(2, 4) : p.age <= 33 ? rng.int(1, 2) : 1);
// 화면의 감독이 정하는 계약 연수의 상한: AI 구단이 고르는 연수(yearsFor)의 위쪽 끝. 선수는 이보다 길게 묶이지 않으려 한다
export const maxYears = (age: number) => (age <= 26 ? 5 : age <= 30 ? 4 : age <= 33 ? 2 : 1);

export const rookieContract = (round: number, pick: number): Contract => round === 1
  ? { salary: PAY.rookieTop - ((PAY.rookieTop - PAY.rookieLast) * (pick - 1)) / 29, years: PAY.rookieYears, rookie: true }
  : { salary: PAY.min, years: PAY.secondYears, rookie: true };

// 방출한 선수에게 남은 연봉 (ahead: 몇 해 뒤의 시즌)
export const deadPay = (team: NbaTeam, ahead = 0) => (team.dead ?? []).reduce((s, d) => s + (d.pay[ahead] ?? 0), 0);
export const payroll = (team: NbaTeam) => team.players.reduce((s, p) => s + p.contract.salary, 0) + deadPay(team);

// 선수가 이 구단에 남거나 오고 싶은 정도 (0~1 남짓): 팀 성적, 구단 수준, 뛸 자리
// 지난 시즌 승률 1.0 차이당 매력. 선수는 이기는 팀을 고른다: 이것이 작으면(0.6) 캡 여유가 있는 약팀으로 좋은 선수가 고루 흩어져 구단 전력이 실제보다 고르다
// (개막 로스터의 구단 전력 퍼짐: 상위 8명 종합 평균의 표준편차가 실제보다 10~25% 작았다. docs/PROGRESS.md '리그 전체 검수')
export const APPEAL = { win: 1.2 };
export function retention(team: NbaTeam, p: NbaPlayer) {
  const pr = p.minutesPromise?.team === team.id ? p.minutesPromise : undefined;
  if (pr?.fulfilled === true) return { reason: '출전 약속을 지켜 신뢰가 높습니다', weight: 0.09 };
  if (pr?.fulfilled === false) return { reason: '출전 약속을 지키지 못했습니다', weight: -0.14 };
  const better = team.players.filter(x => x !== p && ovrOf(x) > ovrOf(p) + 1).length;
  if (p.age < 25 && better >= 8) return { reason: '성장을 위해 더 많은 출전을 원합니다', weight: 0 };
  if (better < 5) return { reason: '주전으로 뛸 가능성이 높습니다', weight: 0 };
  return { reason: better < 8 ? '꾸준한 교체 출전을 기대합니다' : '로테이션 경쟁이 치열합니다', weight: 0 };
}
export function appeal(team: NbaTeam, winPct: number, p: NbaPlayer) {
  const better = team.players.filter((x) => x !== p && ovrOf(x) > ovrOf(p) + 1).length;
  const role = better < 5 ? 0.25 : better < 8 ? 0.1 : -0.1;
  return 0.5 + APPEAL.win * (winPct - 0.5) + 0.25 * ((team.prestige - 50) / 50) + role + (p.minutesPromise && team.players.includes(p) ? retention(team, p).weight : 0);
}

// FA 제도: 1987년 여름(1987-88 시즌을 앞둔 오프시즌)까지는 계약이 끝난 선수도 원 소속 구단이 같은 조건을 내면 붙잡았다 (우선 협상권).
// 제약 없는 FA는 1988년 단체 협약부터다 (그해 여름 톰 체임버스가 처음으로 옮겼다)
export const FREE_AGENCY = { restrictedUntil: 1987 };
// 선수가 움직이는 정도 (시대): 제약 없는 FA가 생긴 뒤에도 1990년대 중반까지는 스타가 거의 옮기지 않았다. 실제로 종합 상위 10명 가운데 이듬해 구단이 바뀐 선수는
// 시즌당 1984~93 0.11명, 1994~2003 0.30명, 2004~13 1.0명, 2014~24 1.5명이다 (docs/PROGRESS.md '리그 전체 검수'). 구단은 버드 예외로 자기 선수를 캡을 넘겨 붙잡았다.
// 계약이 끝난 선수가 떠날 확률과 AI 구단이 리그의 스타를 트레이드 시장에 내놓을 확률에 곱한다: from년까지 early, to년에 1
export const MOVEMENT = { early: 0.1, from: 1998, to: 2006, stars: 10 };
export const movement = (season: number) => MOVEMENT.early + (1 - MOVEMENT.early) * clamp((season - MOVEMENT.from) / (MOVEMENT.to - MOVEMENT.from), 0, 1);
// 계약이 끝난 선수가 다른 구단을 찾아 떠날 확률 (제한적 FA가 아니면): 팀 성적·구단 수준·뛸 자리(appeal)와 시대의 이적 활발함(movement).
// rec: 끝난(시즌 중이면 지금까지의) 이 구단 성적
export const leaveChance = (team: NbaTeam, rec: Record82 | undefined, p: NbaPlayer, next: number) => (1 - clamp(appeal(team, rec ? winPct(rec) : 0.5, p) + 0.15, 0.15, 0.95)) * movement(next);
export const restrictedFa = (p: NbaPlayer, next: number) => !!p.contract.rookie || next <= FREE_AGENCY.restrictedUntil;

// ---------- 연봉 협상과 감독이 먼저 꺼내는 연장 (화면의 감독만, 2026-12-11) ----------
// 재계약: 감독은 시즌 끝의 요구 연봉의 low~high배를 부른다 (ResignPlan의 share).
//   낮춰 부르면 요구보다 (1 - share)만큼 적은 것을 폭 (width[0] + width[1] × 매력)으로 나눈 비율만큼 거절한다
//   (매력이 보통이면 95%는 넷에 셋, 90%는 반, 80%는 거의 모두 거절. 이기는 팀·이름난 구단·뛸 자리가 있으면 덜 거절한다).
//   거절하면 제한적 FA는 다른 구단의 오퍼시트를 구단이 맞춰 요구의 sheet배를 주고(구단주가 허락하는 총액 안이면), 아니면 시장으로 나간다.
//   높여 부르면 떠날 확률에 (1 - (share - 1) × over)를 곱한다. 제한적 FA는 어차피 남으므로 높여 부르지 않는다
// 연장: 계약이 extYears해 넘게 남지 않은 선수(신인 계약은 마지막 해만)에게 시즌 중에 한 번 꺼낸다. 선수는 그 계약이 끝날 때의 요구 연봉 어림에
//   premium(마지막 해 1.1배, 두 해 남으면 1.15배)을 얹어 부른다 (people.ts의 연장 요청과 같은 값). 감독은 extLow~extHigh배로 부르고,
//   선수는 extBase + extAppeal × (매력 - 0.5) + (사기 - 보통)/100 - extUpside × 앞으로 클 몫(upside)의 확률로 받아들인다
//   (곧 클 젊은 선수는 시장에서 제 값을 받으려 한다). 낮춰 부르면 재계약과 같은 폭으로 더 거절하고, 높여 부르면 남은 몫의 (share - 1) × 4만큼 더 받아들인다
export const NEGO = {
  low: 0.8, high: 1.2, step: 0.05,
  width: [0.12, 0.18] as [number, number],
  over: 2.5, sheet: 1.1,
  extYears: 2, premium: [1.1, 1.15],
  extLow: 0.85, extHigh: 1.1,
  extBase: 0.55, extAppeal: 0.4, extUpside: 0.03,
};
const round4 = (x: number) => Math.round(x * 10000) / 10000;
// 요구보다 낮게 부른 연봉을 받아들일 확률 (appealNow: 선수가 보는 구단의 매력)
export const acceptOf = (share: number, appealNow: number) =>
  share >= 1 ? 1 : clamp(1 - (1 - share) / (NEGO.width[0] + NEGO.width[1] * clamp(appealNow, 0, 1)), 0, 1);
// 높여 부를 때 떠날 확률에 곱하는 값
export const overpayKeep = (share: number) => (share > 1 ? Math.max(0, 1 - (share - 1) * NEGO.over) : 1);
// 감독이 연장을 꺼낼 수 있는 선수 (계약이 끝나는 해가 가깝다. 신인 계약은 마지막 해만)
export const canExtend = (p: NbaPlayer) => p.exp >= 1 && !p.contract.ext && p.contract.years >= 1 && p.contract.years <= (p.contract.rookie ? 1 : NEGO.extYears);
// 연장을 꺼냈을 때 선수가 부르는 연봉과 가장 긴 연수 (지금 계약이 끝날 때의 나이)
export const extensionAsk = (p: NbaPlayer) => Math.min(PAY.max, round4(askAfter(p, p.contract.years) * NEGO.premium[Math.min(p.contract.years, NEGO.premium.length) - 1]));
export const extensionMaxYears = (p: NbaPlayer) => maxYears(p.age + p.contract.years);
// 부른 연봉의 share배로 연장을 꺼낼 때 받아들일 확률. moraleGap: 사기 - 보통
export function extensionChance(p: NbaPlayer, share: number, appealNow: number, moraleGap: number) {
  const base = clamp(NEGO.extBase + NEGO.extAppeal * (appealNow - 0.5) + moraleGap / 100 - NEGO.extUpside * Math.max(0, upside(p)), 0.15, 0.95);
  return share >= 1 ? base + (1 - base) * Math.min(1, (share - 1) * 4) : base * acceptOf(share, appealNow);
}

// 트레이드의 연봉 맞추기 (실제 규칙의 간단한 판): 트레이드 뒤 연봉 총액이 캡 아래면 얼마든 받고, 넘으면 보낸 연봉의 match배 + extra까지만 받는다
export const TRADE_CAP = { match: 1.25, extra: 0.01 };
export const salaryFits = (payrollBefore: number, out: number, inc: number) => payrollBefore - out + inc <= 1 || inc <= out * TRADE_CAP.match + TRADE_CAP.extra;

// ---------- 앞날의 어림과 트레이드 가치 ----------

// 구단들이 어림하는 앞날의 종합. 선수마다 정해진 실제 전성기(curve.peak)는 모르고, 리그 전체에서 잰 평균을 쓴다
// (AI 구단만 도는 세계 둘을 43시즌 돌려 쟀다: 시즌 개막 로스터·FA의 선수가 t년 뒤 개막에 어떤 종합인지).
//   change   나이별로 1~6년 뒤 종합의 평균 변화 (리그에 남은 선수)
//   stay     나이별로 1~6년 뒤에도 리그에 남아 있을 확률. 종합이 높으면 덜 떠나고 낮으면 더 떠난다 (aging.ts의 은퇴 배율과 같은 쪽)
//   pedigree 경력 3년 안의 지명 선수: 지명 순위로 본 기대(90 - 6.9 × ln 순위)가 지금 종합보다 높을수록 더 큰다. 변화에 b × (기대 - 종합 - 그 경력의 평균 차이)를 더한다.
//            기대보다 훨씬 잘하는 선수도 나이로 보는 변화 아래로는 (젊으면 0 아래로는) 내려가지 않는다고 본다
//   sd       t년 뒤 종합의 흔들림 (어림이 틀리는 폭). 가치가 별 선수 쪽으로 가파르므로 흔들림이 크면 기대 가치가 조금 오른다
//   seen     리그가 알아본 전성기 (16절 10번, 2026-12-10 사용자 결정): 선수가 리그에서 뛴 해만큼 구단들이 그의 실제 전성기(이 세계의 curve.peak)를
//            알아본다. 경력 해(exp)마다 이만큼을 전성기를 알 때의 어림 쪽으로 섞는다. 신인은 모르고, 3년 차쯤이면 반쯤, 6년 차가 넘으면 거의 안다.
//            재계약·FA의 가치(marketValue)도 같은 비중으로 섞는다.
//            전성기 나이(peakAge) 전의 선수만 달라진다 (그 뒤는 전성기를 알아도 나이로 보는 변화를 따른다).
//            이것이 없으면 실제 전성기를 아는 감독이 곧 클 선수를 싸게 사고 기대만 높은 선수를 비싸게 팔아 약체로 해마다 57승을 거둔다 (PROGRESS.md 4단계)
export const OUTLOOK = {
  change: {
    19: [1.7, 3.6, 5.0, 6.4, 7.3, 8.2], 20: [1.5, 3.0, 4.2, 5.1, 5.9, 6.3], 21: [1.2, 2.5, 3.4, 4.2, 4.6, 4.8], 22: [0.8, 1.8, 2.6, 3.2, 3.4, 3.1],
    23: [0.8, 1.5, 2.0, 2.1, 1.8, 1.1], 24: [0.6, 0.9, 1.0, 0.5, -0.3, -0.9], 25: [0.3, 0.3, -0.4, -1.3, -2.1, -2.9], 26: [-0.1, -0.8, -1.8, -2.8, -3.9, -5.2],
    27: [-0.7, -1.9, -3.1, -4.4, -5.9, -7.3], 28: [-1.2, -2.6, -4.0, -5.7, -7.2, -8.7], 29: [-1.5, -3.2, -5.0, -6.7, -8.3, -9.5], 30: [-1.8, -3.8, -5.7, -7.5, -9.1, -10.3],
    31: [-2.1, -4.2, -6.2, -7.9, -9.4, -11.0], 32: [-2.3, -4.6, -6.6, -8.3, -10.0, -11.5], 33: [-2.5, -4.8, -6.8, -8.8, -10.5, -12.0], 34: [-2.6, -5.0, -7.2, -9.3, -11.2, -13.0],
    35: [-2.7, -5.2, -7.5, -10.0, -12.0, -14.0], 36: [-2.8, -5.5, -8.0, -11.0, -13.0, -15.0],
  } as Record<number, number[]>,
  stay: {
    19: [1, 0.99, 0.97, 0.95, 0.92, 0.89], 20: [1, 0.99, 0.95, 0.93, 0.88, 0.83], 21: [1, 0.98, 0.94, 0.9, 0.85, 0.8], 22: [1, 0.96, 0.88, 0.82, 0.76, 0.7],
    23: [1, 0.95, 0.88, 0.82, 0.76, 0.68], 24: [1, 0.96, 0.9, 0.85, 0.76, 0.62], 25: [1, 0.96, 0.9, 0.82, 0.68, 0.56], 26: [1, 0.96, 0.88, 0.75, 0.62, 0.5],
    27: [1, 0.94, 0.81, 0.68, 0.54, 0.4], 28: [0.99, 0.88, 0.74, 0.59, 0.43, 0.27], 29: [0.98, 0.84, 0.67, 0.48, 0.3, 0.16], 30: [0.97, 0.78, 0.56, 0.35, 0.18, 0.09],
    31: [0.92, 0.68, 0.42, 0.22, 0.1, 0.05], 32: [0.87, 0.55, 0.29, 0.14, 0.06, 0.02], 33: [0.78, 0.43, 0.2, 0.09, 0.03, 0.01], 34: [0.68, 0.34, 0.15, 0.05, 0.01, 0],
    35: [0.6, 0.3, 0.1, 0.03, 0, 0], 36: [0.5, 0.18, 0.05, 0.01, 0, 0], 37: [0.35, 0.1, 0.02, 0, 0, 0],
  } as Record<number, number[]>,
  stayByOvr: [[66, 1.7], [72, 1], [80, 0.6], [99, 0.35]] as [number, number][], // 종합이 이 값 아래면 떠날 확률(-ln 남을 확률)에 곱한다
  pedigree: { b: [[0.15, 0.31, 0.43, 0.55, 0.64, 0.73], [0.08, 0.17, 0.26, 0.38, 0.45, 0.53], [0.02, 0.04, 0.15, 0.24, 0.3, 0.35], [0, 0.02, 0.08, 0.14, 0.2, 0.28]], meanGap: [5.9, 4.9, 3.1, 1.9] },
  sd: [2.2, 3.4, 4.6, 5.5, 6.2, 6.8],
  peakAge: 26, // 전성기를 알 때(peak) 이 나이까지 그 쪽으로 다가간다고 본다 (aging.ts와 같은 모양)
  seen: [0, 0.3, 0.5, 0.65, 0.75, 0.85, 0.9],
};
export const pedigreeOf = (pick: number) => Math.max(58, 90 - 6.9 * Math.log(pick));

// 트레이드가 보는 선수의 모습 (실제 선수가 아닌 '그 순위의 신인'도 같은 식으로 값을 매긴다). seen: 리그가 알아본 전성기와 그 비중
export interface Profile { ovr: number; age: number; exp: number; pick?: number; salary: number; years: number; rookie?: boolean; ext?: { salary: number; years: number }; injuredDays: number; seen?: { peak: number; w: number } }
export const seenWeight = (exp: number) => OUTLOOK.seen[clamp(exp, 0, OUTLOOK.seen.length - 1)];
export const profileOf = (p: NbaPlayer): Profile => ({
  ovr: ovrOf(p), age: p.age, exp: p.exp, pick: p.draft?.pick, salary: p.contract.salary, years: p.contract.years, rookie: p.contract.rookie, ext: p.contract.ext, injuredDays: p.injuredDays,
  seen: { peak: p.curve.peak, w: seenWeight(p.exp) },
});

const table = (t: Record<number, number[]>, age: number) => t[clamp(Math.round(age), 19, Math.max(...Object.keys(t).map(Number)))];

// t년(1~6) 뒤의 종합 어림. peak을 주면(드래프트 때 스카우팅한 값, 역사를 아는 감독) 그 전성기 쪽으로 다가가게 본다.
// 주지 않으면 리그의 어림: 나이·지명 순위로 본 평균에 리그가 알아본 전성기(seen)를 경력만큼 섞는다
export function outlook(x: Profile, t: number, peak?: number): number {
  if (peak == null && x.seen && x.seen.w > 0 && x.age < OUTLOOK.peakAge) {
    const w = x.seen.w;
    return (1 - w) * outlook({ ...x, seen: undefined }, t) + w * outlook(x, t, x.seen.peak);
  }
  if (peak != null) {
    let o = x.ovr, a = x.age;
    for (let i = 0; i < t; i++, a++) {
      if (a < OUTLOOK.peakAge) o += (peak - 1.5 - o) * Math.min(1, 1.35 / (OUTLOOK.peakAge - a + 0.5));
      else o += table(OUTLOOK.change, a)[0];
    }
    return o;
  }
  const base = table(OUTLOOK.change, x.age)[t - 1];
  let d = base;
  if (x.pick && x.exp <= 3 && x.age <= 26) d += OUTLOOK.pedigree.b[x.exp][t - 1] * (pedigreeOf(x.pick) - x.ovr - OUTLOOK.pedigree.meanGap[x.exp]);
  // 지명 순위보다 훨씬 잘하는 젊은 선수(신인 때 이미 92인 3순위)를 직선 그대로 늘이면 몇 해 만에 10씩 떨어진다고 본다.
  // 이미 그 수준에 이르렀다는 뜻이니 덜 클 뿐 떨어지지는 않는다고 본다 (나이로 보는 변화가 0 아래면 그만큼까지)
  return x.ovr + Math.max(d, Math.min(base, 0));
}
// 시즌이 끝날 때 부를 연봉의 어림 (리그의 눈: 한 해 뒤의 종합은 outlook, 나이는 한 살 많다). 시즌 중의 재계약 화면과 연장 요청(people.ts)이 쓴다.
// AI 리그 둘 × 8시즌, 계약 마지막 해의 상위 8명 905명: 실제 요구 연봉 / 어림 = 1.00 (나이대별 0.99~1.02, 흔들림 0.14~0.25).
// 지금의 요구 연봉(askOf)으로 보면 0.84다 (29~32세 0.72, 33세부터 0.64): 서른이 넘은 선수는 시즌이 끝나면 덜 부른다
export function askNextOf(p: NbaPlayer) { return askAfter(p, 1); }
// t시즌이 끝날 때 부를 연봉의 어림 (계약이 두 해 남은 선수의 연장은 t = 2)
export function askAfter(p: NbaPlayer, t: number) {
  const ovr = outlook(profileOf(p), t), age = p.age + t;
  const w = age < OUTLOOK.peakAge ? seenWeight(p.exp + t) : 0;
  const ahead = GROW_AHEAD[age] ?? 0;
  const up = w > 0 ? (1 - w) * ahead + w * (p.curve.peak - 1.5 - ovr) : ahead;
  return fairPay(ovr + up * 0.6 - Math.max(0, age - 30) * 0.8, age);
}
// t년 뒤에도 리그에 남아 있을 확률
export function stayOf(x: Profile, t: number) {
  const s = table(OUTLOOK.stay, x.age)[t - 1];
  const k = OUTLOOK.stayByOvr.find(([o]) => x.ovr < o)?.[1] ?? OUTLOOK.stayByOvr.at(-1)![1];
  return s ** k;
}

// 한 시즌의 값: 종합에 대해 지수로 가파르다 (pivot 70 → 1, 75 → 2, 80 → 4.2, 85 → 8.5, 90 → 17, 95 → 36). 벤치 수준(floor 62)이 0.
// 흔들림(sd)이 있으면 가파른 만큼 기대 가치가 오르는데, 그 절반만 친다 (구단은 위험을 조금 피한다)
export const WORTH = {
  pivot: 70, steep: 7, floor: 62, risk: 0.5,
  // 운영 상태별 시간 가중치 (올해, 1년 뒤 … 5년 뒤). 우승권은 올해, 재건은 2~4년 뒤를 크게 본다
  // 재건의 올해 가중치는 0.35에서 0.5로 올렸다 (2026-12-18): 재건 구단이 당장 쓸 선수를 너무 버려 최하위가 실제보다 약했다 (scripts/balance/bottom-teams.ts)
  time: { contend: [1, 0.75, 0.55, 0.4, 0.3, 0.2], middle: [0.85, 0.75, 0.6, 0.5, 0.4, 0.3], rebuild: [0.5, 0.65, 0.75, 0.7, 0.6, 0.5] } as Record<TeamMode, number[]>,
  // 계약이 끝난 뒤의 해: 붙잡을 확률 (신인 계약이 끝나면 제한적 FA라 대개 남는다)
  retain: { rookie: 0.9, young: 0.7, old: 0.5, oldAge: 30 },
  money: { contend: 6, middle: 10, rebuild: 14 } as Record<TeamMode, number>, // 캡 1배의 연봉 득실이 가치 몇인가 (재건하는 구단일수록 돈을 아낀다)
};
export const starValue = (ovr: number, sd = 0) =>
  Math.max(0, Math.exp((ovr - WORTH.pivot) / WORTH.steep + (WORTH.risk * sd * sd) / (2 * WORTH.steep ** 2)) - Math.exp((WORTH.floor - WORTH.pivot) / WORTH.steep));

export interface Worth { now: number; later: number } // 올해의 값, 그 뒤 해들의 값
export interface WorthWhen { window: TradeWindow; left: number; daysLeft: number } // left: 정규 시즌이 남은 비율, daysLeft: 시즌이 끝날 때까지 남은 날

// 선수 한 명의 트레이드 가치 (운영 상태의 눈으로): 해마다 (시간 가중치 × 남아 있을 확률 × 붙잡을 확률 × 한 시즌의 값) + 계약 득실.
// 시즌 중에는 우승권이 아니면 올해의 값을 남은 시즌만큼만 친다. 다친 선수는 돌아올 때까지를 뺀다
export function worthOf(x: Profile, mode: TeamMode, when: WorthWhen, peak?: number): Worth {
  const time = WORTH.time[mode], R = WORTH.retain;
  let now = 0, later = 0;
  for (let t = 0; t < time.length; t++) {
    const o = t === 0 ? x.ovr : outlook(x, t, peak);
    let w = time[t] * (t === 0 ? 1 : stayOf(x, t));
    if (t === 0) {
      if (when.window !== 'offseason' && mode !== 'contend') w *= when.left;
      if (x.injuredDays) w *= Math.max(0, 1 - x.injuredDays / when.daysLeft);
    }
    const signed = t < x.years + (x.ext?.years ?? 0); // 합의한 연장도 맺은 계약이다
    const salary = t < x.years ? x.salary : x.ext?.salary ?? x.salary;
    const keep = signed ? 1 : x.rookie && !x.ext ? R.rookie : x.age + t <= R.oldAge ? R.young : R.old;
    let v = w * keep * starValue(o, t === 0 ? 0 : OUTLOOK.sd[t - 1]);
    if (signed) v += w * WORTH.money[mode] * (fairPay(o, x.age + t) - salary);
    if (t === 0) now += v; else later += v;
  }
  return { now, later };
}
export const playerWorth = (p: NbaPlayer, mode: TeamMode, when: WorthWhen, peak?: number) => worthOf(profileOf(p), mode, when, peak);

// 그 순위(전체 순번)에서 뽑힐 신인의 모습: 이 세계에서 잰 신인의 종합·나이 (1순위 76·20세, 10순위 66·21세, 30순위 61·22세)
export const rookieProfile = (slot: number, teams: number): Profile => {
  const round = slot <= teams ? 1 : 2;
  const c = rookieContract(round, round === 1 ? slot : slot - teams);
  return { ovr: Math.max(59, 76 - 4.4 * Math.log(slot)), age: Math.round(20.3 + 0.45 * Math.log(slot)), exp: 0, pick: slot, salary: c.salary, years: c.years, rookie: true, injuredDays: 0 };
};
