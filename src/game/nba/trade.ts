// 트레이드 (docs/NBA_PLAN.md 10.2절, 15절 4단계): 선수와 지명권을 묶어 주고받는다. 화면 없이 AI 구단끼리, 그리고 무인 검사용 감독과 돈다.
//
// 가치: 구단마다 자기 운영 상태(우승권·중간·재건, teamMode)의 눈으로 본다.
//   선수   앞으로 여러 시즌의 종합을 어림해 시즌마다 값을 매기고, 운영 상태의 시간 가중치로 더한다 (contracts.ts playerWorth).
//          어림은 나이·지명 순위로 본 리그 평균에, 선수가 리그에서 뛴 해만큼 알아본 실제 전성기를 섞는다 (contracts.ts OUTLOOK.seen).
//   지명권 원래 구단의 전력 전망으로 지명 순위를 어림하고(먼 해일수록 가운데로, 흔들림이 크다) 그 자리 신인의 가치를 낸다 (pickWorth).
// 판단: 로스터 전체의 가치를 깊이 가중치(주전이 크고 벤치 끝은 작다)로 더해, 트레이드로 어떻게 바뀌는지 본다 (judge).
//   주는 가치 = 보내는 선수가 빠져서 줄어드는 몫, 받는 가치 = 빠진 로스터에 들어온 선수를 더해 늘어나는 몫 (로스터가 넘치면 가장 못한 선수를 내보낸 뒤로 센다).
//   받는 구단은 받는 가치 ≥ 주는 가치 × 1.05 + 조금일 때 받는다. 그래서 나쁜 선수 여럿은 벤치 끝에 앉아 값이 거의 없고 별 하나를 얻지 못한다.
// 규칙 (legal): 트레이드 뒤 연봉 총액이 캡을 넘는 구단은 보낸 연봉의 125% + 캡의 1%까지만 받는다 (contracts.ts salaryFits). AI는 사치세 선을 넘겨 받지 않는다.
//   로스터 한도(넘치면 두 명까지 내보낸다), 4년 뒤 드래프트까지의 1·2라운드 지명권, 1라운드 지명권이 두 해 잇달아 없게 할 수 없다(스테피언 규칙),
//   이번 창에 받은 선수는 다시 보낼 수 없고, 이번 오프시즌에 FA로 데려온 선수도 보낼 수 없다.
// 창 (tradeWindow): 오프시즌(FA 뒤), 시즌 중(정규 시즌의 35%), 트레이드 마감(60%). 구단마다 감독이 나설지 정하고(Manager.shop) 상대 몇 곳에 맞는 거래를 찾는다 (findDeal).
// 화면의 감독은 개막 전부터 마감 전까지 아무 날에나 제안한다 (league.ts answerTrade). 상대가 받지 않으면 받을 만하게 고친 역제안을 낸다 (counterOffer).
import { DRAFT_CLASSES } from './data/draft-classes.ts';
import { pickKey, parsePick } from './draft.ts';
import { payroll, PAY, playerWorth, rookieProfile, salaryFits, WORTH, worthOf, type Worth, type WorthWhen } from './contracts.ts';
import { ballOf } from './ball.ts';
import { ovrOf } from './player.ts';
import { seasonRules } from './rules.ts';
import type { Rng } from '../rng.ts';
import type { Manager } from './league.ts';
import type { NbaCareer, NbaPlayer, NbaTeam, TeamMode, TradeRecord, TradeWindow } from './types.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const era = (season: number) => clamp((season - 1984) / 35, 0, 1); // 1984년 0 → 2019년부터 1

export const TRADE = {
  margin: 1.05, // 받는 구단: 받는 가치 ≥ 주는 가치 × margin + minGain
  propose: 1.0, // 제안하는 AI 구단: 자기 눈으로 손해가 아니면 (+ minGain)
  // 최소 이득: 시대가 갈수록 작은 이득에도 트레이드한다 (연봉 맞추기·2라운드 지명권만 오가는 거래가 흔해졌다)
  minGain: (season: number) => 0.15 - 0.1 * era(season),
  horizon: 4, // 다음 드래프트부터 이만큼의 해 (4 = 올해 드래프트와 그 뒤 3년)
  rounds: 2, // 주고받는 지명권 라운드 (3라운드는 값이 없어 다루지 않는다)
  maxPlayers: 4, maxPicks: 3, // 한쪽이 한 번에 보내는 수
  waive: 2, // 로스터가 넘치면 이만큼까지 내보낸다
  floor: PAY.floor, // 최저 연봉 총액 (캡의 배수): 연봉을 덜어 내는 트레이드로 이 아래가 될 수 없다 (재건 구단이 연봉을 끝없이 비우지 않게)
  // 깊이 가중치: 가치 순위별로 곱한다. 올해(now)는 주전 다섯이 크고, 앞날(later)은 로스터가 바뀌므로 덜 가파르다
  depthNow: [1, 1, 1, 1, 1, 0.9, 0.8, 0.65, 0.45, 0.3, 0.2, 0.12, 0.08, 0.05, 0.05],
  depthLater: [1, 1, 1, 1, 1, 1, 1, 0.9, 0.8, 0.65, 0.5, 0.35, 0.25, 0.2, 0.15],
  // 지명권: 원래 구단의 순위 전망. 다음 드래프트는 지금 순위, 먼 해일수록 가운데로 (해마다 keep만큼 남긴다). 흔들림(순위 단위)은 해마다 커진다
  pick: { keep: 0.55, sd: { offseason: 4.5, midseason: 3.5, deadline: 2.5 } as Record<TradeWindow, number>, sdPerYear: 3.5, discount: 0.88 },
  // 운영 상태 (teamMode): 전력(상위 8명 평균)이 리그 평균에서 떨어진 정도를 리그의 표준편차로 나눈 값. 시즌 중에는 성적을 섞는다
  mode: { contend: 0.45, rebuild: -0.55, record: 0.6, recordFull: 60, oldCore: 30.5 },
  tax: { contend: 1.25, middle: PAY.taxLine, rebuild: PAY.taxLine } as Record<TeamMode, number>, // AI가 트레이드로 넘기지 않는 연봉 총액
  // AI가 창마다 나설 확률 (운영 상태별)과 찾아보는 상대 수. 시대가 갈수록 트레이드가 잦다 (activity)
  shop: {
    offseason: { contend: 0.5, middle: 0.3, rebuild: 0.55 },
    midseason: { contend: 0.3, middle: 0.12, rebuild: 0.3 },
    deadline: { contend: 0.6, middle: 0.2, rebuild: 0.6 },
  } as Record<TradeWindow, Record<TeamMode, number>>,
  partners: (season: number) => Math.round(6 + 6 * era(season)),
  perTeam: (_season: number) => 1, // 한 구단이 한 창에서 할 수 있는 트레이드 수 (2로 늘려도 두 번째 거래는 드물었다)
  // 실제로도 시대가 갈수록 트레이드가 잦다 (한 시즌에 두 구단 이상에서 뛴 선수: 1980년대 30명 안팎 → 2020년대 80명 안팎, scripts/nba/real-movers.ts)
  // 우승권은 보강하고 재건하는 구단은 판다: 트레이드가 구단 전력의 차이를 벌린다 (트레이드를 끈 세계는 승수 표준편차가 1~2 작다)
  activity: (season: number) => 1.2 + 0.9 * era(season),
  windowAt: { midseason: 0.35, deadline: 0.6 }, // 정규 시즌의 이만큼이 지났을 때
  counter: { steps: 4, beam: 16 }, // 역제안: 고치는 수와 이어 가는 갈래 (counterOffer). 3·4보다 평균 비용이 25~35% 작고 한 건에 10~20ms
  // 볼 점유의 넘침 (NBA_PLAN 5.1절, ballCrowd): 많이 뛸 선수들의 볼 점유 필요도 가운데 큰 셋의 합이 from을 넘으면, 넘은 0.1마다 시즌의 값을 perSeason × 0.1만큼
  // 덜 본다 (seasons만큼의 해, 운영 상태의 시간 가중치로). 엔진은 넘침의 값을 이미 치르게 한다: 이 세계의 개막 로스터를 가치의 휘어짐을 떼고 보면
  // 1.4~1.7은 1.6~1.9승, 1.7 이상은 4.2승을 기대보다 덜 이겼다 (1.3부터 1.0당 9승쯤, 가치 1은 0.5승쯤). 이것을 보지 않으면 주도형이 셋 모인 구단이 실제의 두세 배였다.
  // 모자람(1.0 아래)은 엔진이 값을 치르게 하지 않으므로(+0.8승) 보지 않는다
  ball: { from: 1.3, perSeason: 17, seasons: 2 },
};

// 화면의 감독이 지킬 연봉 총액: 구단주가 허락하는 선. AI 구단이 트레이드로 넘기지 않는 선(tax)과 같아 운영 상태에 따라 다르다 (우승권은 더 쓴다)
export const budgetOf = (team: NbaTeam) => TRADE.tax[team.mode ?? 'middle'];

// ---------- 운영 상태 ----------

const strengthOf = (team: NbaTeam) => mean(team.players.map(ovrOf).sort((a, b) => b - a).slice(0, 8));

// 우승권(contend) · 중간(middle) · 재건(rebuild). 전력이 리그 평균보다 표준편차의 0.45배 위면 우승을 노리고, 0.55배 아래면 재건한다.
// 시즌 중에는 지금까지의 승률을 (60경기면 60%까지) 섞는다. 주전이 늙었고(상위 다섯의 평균 나이 30.5세 이상) 우승권이 아니면 재건으로 돌린다
export function teamMode(c: NbaCareer, team: NbaTeam): TeamMode {
  const all = Object.values(c.teams).map(strengthOf);
  const avg = mean(all);
  const sd = Math.sqrt(mean(all.map((x) => (x - avg) ** 2))) || 1;
  let z = (strengthOf(team) - avg) / sd;
  const r = c.standings[team.id];
  const gp = r ? r.w + r.l : 0;
  if (c.phase === 'regular' && gp) {
    const k = TRADE.mode.record * Math.min(1, gp / TRADE.mode.recordFull);
    z = (1 - k) * z + k * ((r.w / gp - 0.5) / 0.15);
  }
  if (z >= TRADE.mode.contend) return 'contend';
  const core = [...team.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 5);
  if (z <= TRADE.mode.rebuild || (z < 0.2 && mean(core.map((p) => p.age)) >= TRADE.mode.oldCore)) return 'rebuild';
  return 'middle';
}

// ---------- 지명권 ----------

const nextDraft = (c: NbaCareer) => c.season + 1;
// 주고받을 수 있는 해: 다음 드래프트부터 horizon년, 마지막 드래프트(데이터가 있는 해)까지
export const tradableYears = (c: NbaCareer) => {
  const ys: number[] = [];
  for (let y = nextDraft(c); y < nextDraft(c) + TRADE.horizon; y++) if (DRAFT_CLASSES[y] && y <= c.lastSeason) ys.push(y);
  return ys;
};
export const pickOwner = (c: NbaCareer, key: string) => c.pickOwners?.[key] ?? parsePick(key).from;
// 이 구단이 가진 지명권 (자기 것 + 받아 온 것)
export function picksOf(c: NbaCareer, teamId: string): string[] {
  const keys: string[] = [];
  for (const y of tradableYears(c)) for (let r = 1; r <= TRADE.rounds; r++) for (const from of Object.keys(c.teams)) {
    const key = pickKey(y, r, from);
    if (pickOwner(c, key) === teamId) keys.push(key);
  }
  return keys;
}
function setOwner(c: NbaCareer, key: string, teamId: string) {
  const owners = (c.pickOwners ??= {});
  if (parsePick(key).from === teamId) delete owners[key];
  else owners[key] = teamId;
}

// 구단의 순위 전망 (나쁜 쪽부터 1): 전력과 시즌 중이면 승률
function projectedRanks(c: NbaCareer): Record<string, number> {
  const score = (t: NbaTeam) => {
    const r = c.standings[t.id];
    const gp = r ? r.w + r.l : 0;
    if (c.phase !== 'regular' || !gp) return strengthOf(t);
    return strengthOf(t) + Math.min(0.85, gp / 70) * (r.w / gp - 0.5) * 12; // 승률 0.1 = 전력 1.2
  };
  return Object.fromEntries(Object.values(c.teams).sort((a, b) => score(a) - score(b)).map((t, i) => [t.id, i + 1]));
}

// 지명권 한 장의 가치: 순위 전망 둘레의 정규분포로 그 자리 신인(contracts.ts rookieProfile)의 가치를 평균하고, 기다리는 해만큼 깎는다
function pickWorth(c: NbaCareer, key: string, mode: TeamMode, when: WorthWhen, ranks: Record<string, number>, rookie: (slot: number, mode: TeamMode) => number) {
  const { year, round, from } = parsePick(key);
  const n = Object.keys(c.teams).length;
  const ahead = year - nextDraft(c);
  const mid = (n + 1) / 2;
  const m = mid + ((ranks[from] ?? mid) - mid) * TRADE.pick.keep ** ahead;
  const sd = Math.min(n / 2, TRADE.pick.sd[when.window] + TRADE.pick.sdPerYear * ahead);
  let sum = 0, wsum = 0;
  for (let k = 1; k <= n; k++) {
    const w = Math.exp(-0.5 * ((k - m) / sd) ** 2);
    sum += w * rookie(k + (round - 1) * n, mode);
    wsum += w;
  }
  return (sum / wsum) * TRADE.pick.discount ** (ahead + 1);
}

// ---------- 시장 (한 창 동안의 값) ----------

export interface TradeView {
  mode: TeamMode;
  player(p: NbaPlayer): Worth;
  pick(key: string): number;
}

// 한 창 동안 AI 구단들이 함께 쓰는 값 (운영 상태별로 한 번씩 셈한다). left: 정규 시즌이 남은 몫 (화면의 감독이 아무 날에나 제안할 때)
export function makeMarket(c: NbaCareer, window: TradeWindow, left = window === 'offseason' ? 1 : 1 - TRADE.windowAt[window]) {
  const daysLeft = Math.max(1, (Math.max(...c.schedule.map((f) => f.day), 0) - c.dayIndex) + 20);
  const when: WorthWhen = { window, left, daysLeft };
  const ranks = projectedRanks(c);
  const players = new Map<string, Worth>();
  const rookies = new Map<string, number>();
  const picks = new Map<string, number>();
  const teams = Object.keys(c.teams).length;
  const rookie = (slot: number, mode: TeamMode) => {
    const k = `${mode}|${slot}`;
    let v = rookies.get(k);
    if (v == null) { const w = worthOf(rookieProfile(slot, teams), mode, { window: 'offseason', left: 1, daysLeft: 999 }); v = w.now + w.later; rookies.set(k, v); }
    return v;
  };
  return {
    when, ranks,
    player(p: NbaPlayer, mode: TeamMode, peak?: number): Worth {
      const k = `${mode}|${p.id}|${peak ?? ''}`;
      let v = players.get(k);
      if (!v) { v = playerWorth(p, mode, when, peak); players.set(k, v); }
      return v;
    },
    pick(key: string, mode: TeamMode) {
      const k = `${mode}|${key}`;
      let v = picks.get(k);
      if (v == null) { v = pickWorth(c, key, mode, when, ranks, rookie); picks.set(k, v); }
      return v;
    },
  };
}
export type Market = ReturnType<typeof makeMarket>;

// AI 구단의 눈: 자기 운영 상태로 시장의 값을 읽는다
export const aiTradeView = (market: Market, mode: TeamMode): TradeView => ({
  mode,
  player: (p) => market.player(p, mode),
  pick: (key) => market.pick(key, mode),
});

// ---------- 판단 ----------

export interface Deal {
  teams: [NbaTeam, NbaTeam];
  players: [NbaPlayer[], NbaPlayer[]]; // players[i]: 구단 i가 보내는 선수
  picks: [string[], string[]]; // picks[i]: 구단 i가 보내는 지명권
}
export interface Judgement { given: number; received: number; waived: NbaPlayer[]; need: number } // need: 그 시즌의 최소 이득

// 로스터의 가치: 한도(max) 안의 선수만, 올해와 앞날을 따로 순위 매겨 깊이 가중치를 곱한다. 볼 점유가 넘치면 그 값을 뺀다
const keptOf = (view: TradeView, list: NbaPlayer[], max: number) => list.map((p) => ({ p, w: view.player(p) })).sort((a, b) => total(b.w) - total(a.w)).slice(0, max);
function rosterWorth(view: TradeView, list: NbaPlayer[], max: number) {
  const kept = keptOf(view, list, max);
  const now = kept.map((x) => x.w.now).sort((a, b) => b - a);
  const later = kept.map((x) => x.w.later).sort((a, b) => b - a);
  const dn = TRADE.depthNow, dl = TRADE.depthLater;
  let s = 0;
  now.forEach((x, i) => { s += x * (dn[i] ?? dn.at(-1)!); });
  later.forEach((x, i) => { s += x * (dl[i] ?? dl.at(-1)!); });
  return s - crowdCost(view.mode, ballCrowd(kept));
}

// 많이 뛸 선수들의 볼 점유 필요도 가운데 큰 셋의 합. 출전 시간은 올해 가치의 순위에 깊이 가중치(depthNow)를 곱해 어림한다
// (주전 다섯 1, 여섯째 0.9 … 실제 구단을 잴 때 2,000분 아래를 그만큼 줄인 것과 같은 꼴이다)
export function ballCrowd(kept: { p: NbaPlayer; w: Worth }[]) {
  const dn = TRADE.depthNow;
  return [...kept].sort((a, b) => b.w.now - a.w.now).map((x, i) => ballOf(x.p)[0] * (dn[i] ?? dn.at(-1)!))
    .sort((a, b) => b - a).slice(0, 3).reduce((s, v) => s + v, 0);
}
// 이 거래로 구단 i가 보는 넘침의 값이 얼마나 바뀌는가 (양수: 넘침이 커져 그만큼 덜 본다). 화면이 상대의 답을 풀이하는 데 쓴다
export function crowdChange(c: NbaCareer, deal: Deal, i: 0 | 1, view: TradeView) {
  const team = deal.teams[i];
  const after = [...team.players.filter((p) => !deal.players[i].includes(p)), ...deal.players[1 - i]];
  const max = Math.max(seasonRules(c.season).rosterMax, team.players.length);
  const cost = (list: NbaPlayer[]) => crowdCost(view.mode, ballCrowd(keptOf(view, list, max)));
  return cost(after) - cost(team.players);
}
export const crowdCost = (mode: TeamMode, top3: number) => {
  const over = top3 - TRADE.ball.from;
  return over > 0 ? over * TRADE.ball.perSeason * WORTH.time[mode].slice(0, TRADE.ball.seasons).reduce((s, v) => s + v, 0) : 0;
};

// 구단 i가 이 거래에서 주고받는 가치 (자기 눈으로). 로스터가 넘치면 가치가 가장 낮은 선수부터 내보낸 뒤로 센다
export function judge(c: NbaCareer, deal: Deal, i: 0 | 1, view: TradeView): Judgement {
  const team = deal.teams[i];
  const out = deal.players[i], inc = deal.players[1 - i];
  const rest = team.players.filter((p) => !out.includes(p));
  const after = [...rest, ...inc];
  // 한도: 원래 넘쳐 있던 로스터(오프시즌의 드래프트 직후)는 그만큼까지 둔다. 넘치는 선수는 가치가 낮은 쪽부터 내보낸다
  const max = Math.max(seasonRules(c.season).rosterMax, team.players.length);
  const waived = after.length > max ? [...after].sort((a, b) => total(view.player(a)) - total(view.player(b))).slice(0, after.length - max) : [];
  const base = rosterWorth(view, rest, max);
  const given = rosterWorth(view, team.players, max) - base + deal.picks[i].reduce((s, k) => s + view.pick(k), 0);
  const received = rosterWorth(view, after, max) - base + deal.picks[1 - i].reduce((s, k) => s + view.pick(k), 0);
  return { given, received, waived, need: TRADE.minGain(c.season) };
}
const total = (w: Worth) => w.now + w.later;
export const accepts = (j: Judgement, margin = TRADE.margin) => j.received >= j.given * margin + j.need;

// 규칙에 맞는지. 어긋나면 까닭, 맞으면 null
export type LegalOpts = { aiTax?: [number | null, number | null]; blocked?: Set<string> };
export const legal = (c: NbaCareer, deal: Deal, opts: LegalOpts = {}): string | null => ruleBreak(c, deal, opts)?.why ?? null;
// 어긋나는 규칙과 그 규칙에 걸린 구단 (화면이 어느 쪽을 고쳐야 하는지 알린다)
export function ruleBreak(c: NbaCareer, deal: Deal, opts: LegalOpts = {}): { why: string; side: 0 | 1 } | null {
  const rules = seasonRules(c.season);
  const years = new Set(tradableYears(c));
  for (const i of [0, 1] as const) {
    const team = deal.teams[i], other = deal.teams[1 - i];
    const out = deal.players[i], inc = deal.players[1 - i];
    const no = (why: string) => ({ why, side: i });
    if (out.length > TRADE.maxPlayers || deal.picks[i].length > TRADE.maxPicks) return no('한 번에 보내는 수');
    if (!out.length && !deal.picks[i].length) return no('빈손');
    if (out.some((p) => !team.players.includes(p))) return no('없는 선수');
    if (out.some((p) => opts.blocked?.has(p.id))) return no('이번 창에 받았거나 새로 계약한 선수');
    for (const k of deal.picks[i]) {
      const { year, round } = parsePick(k);
      if (!years.has(year) || round > TRADE.rounds || pickOwner(c, k) !== team.id) return no('지명권');
    }
    const size = team.players.length - out.length + inc.length;
    if (inc.length > out.length && size > Math.max(rules.rosterMax, team.players.length) + TRADE.waive) return no('로스터 한도');
    if (size < rules.rosterMin - 2) return no('로스터가 너무 적다');
    const sOut = out.reduce((s, p) => s + p.contract.salary, 0), sIn = inc.reduce((s, p) => s + p.contract.salary, 0);
    if (!salaryFits(payroll(team), sOut, sIn)) return no('연봉 맞추기');
    const tax = opts.aiTax?.[i];
    if (tax != null && sIn > sOut && payroll(team) - sOut + sIn > tax) return no('사치세 선');
    if (sOut > sIn && payroll(team) - sOut + sIn < TRADE.floor) return no('최저 연봉 총액');
    // 스테피언 규칙: 1라운드 지명권을 보내는 구단은 두 해 잇달아 1라운드 지명권이 없게 되면 안 된다
    if (deal.picks[i].some((k) => parsePick(k).round === 1)) {
      const has = (y: number) => Object.keys(c.teams).some((from) => {
        const k = pickKey(y, 1, from);
        if (deal.picks[i].includes(k)) return false;
        return pickOwner(c, k) === team.id || deal.picks[1 - i].includes(k);
      });
      const ys = [...years].sort((a, b) => a - b);
      for (let j = 0; j + 1 < ys.length; j++) if (!has(ys[j]) && !has(ys[j + 1])) return no('스테피언 규칙');
    }
    void other;
  }
  return null;
}

// ---------- 찾기 ----------

type Asset = { p: NbaPlayer; k?: undefined } | { k: string; p?: undefined };
const assetValue = (view: TradeView, a: Asset) => (a.p ? total(view.player(a.p)) : view.pick(a.k!));

export interface Side { team: NbaTeam; view: TradeView; margin: number; tax: number | null }

// 제안하는 구단(a)이 상대(b)와 맞는 거래를 찾는다. 씨앗 하나(받고 싶은 것 또는 주고 싶은 것)에서 시작해,
// 상대가 받을 때까지 상대가 나보다 크게 보는 것을 더하고, 내가 손해면 상대가 덜 아끼는 것을 더 받고, 연봉이 안 맞으면 연봉이 큰 선수를 끼운다.
// 맞으면 내가 보내는 것을 하나씩 빼 보며 더 줄일 수 있으면 줄인다
export function findDeal(c: NbaCareer, a: Side, b: Side, blocked: Set<string>, rng: Rng, seeds = 3): Deal | null {
  const assetsOf = (s: Side): Asset[] => [
    ...s.team.players.filter((p) => !blocked.has(p.id)).map((p) => ({ p })),
    ...picksOf(c, s.team.id).map((k) => ({ k })),
  ];
  const A = assetsOf(a), B = assetsOf(b);
  // 씨앗: 받고 싶은 것 (내 눈 - 상대 눈이 큰 상대 자산), 주고 싶은 것 (상대 눈 - 내 눈이 큰 내 자산)
  const wants = B.filter((x) => x.p).map((x) => ({ x, s: assetValue(a.view, x) - assetValue(b.view, x) * TRADE.margin })).filter((x) => assetValue(a.view, x.x) > 0.3).sort((p, q) => q.s - p.s).slice(0, seeds);
  const offers = A.map((x) => ({ x, s: assetValue(b.view, x) - assetValue(a.view, x) })).filter((x) => x.s > 0 && assetValue(b.view, x.x) > 0.3).sort((p, q) => q.s - p.s).slice(0, Math.max(1, seeds - 1));
  const starts: { get?: Asset; give?: Asset }[] = [...wants.map((w) => ({ get: w.x })), ...offers.map((o) => ({ give: o.x }))];
  if (rng.chance(0.5)) starts.reverse();
  for (const start of starts) {
    const deal: Deal = { teams: [a.team, b.team], players: [[], []], picks: [[], []] };
    const add = (side: 0 | 1, x: Asset) => (x.p ? deal.players[side].push(x.p) : deal.picks[side].push(x.k!));
    if (start.get) add(1, start.get);
    if (start.give) add(0, start.give);
    const made = balance(c, deal, a, b, A, B, blocked);
    if (made) return made;
  }
  return null;
}

const inDeal = (deal: Deal, side: 0 | 1, x: Asset) => (x.p ? deal.players[side].includes(x.p) : deal.picks[side].includes(x.k!));

function balance(c: NbaCareer, deal: Deal, a: Side, b: Side, A: Asset[], B: Asset[], blocked: Set<string>): Deal | null {
  const opts = { aiTax: [a.tax, b.tax] as [number | null, number | null], blocked };
  const room = (side: 0 | 1, x: Asset) => (x.p ? deal.players[side].length < TRADE.maxPlayers : deal.picks[side].length < TRADE.maxPicks);
  for (let step = 0; step < 10; step++) {
    const ja = judge(c, deal, 0, a.view), jb = judge(c, deal, 1, b.view);
    const okA = accepts(ja, a.margin), okB = accepts(jb, b.margin);
    const why = legal(c, deal, opts);
    if (okA && okB && !why) return trim(c, deal, a, b, opts);
    if (!okB) {
      // 상대가 받지 않는다: 내 자산 가운데 상대가 나보다 크게 보는 것을 더 준다
      const cand = A.filter((x) => !inDeal(deal, 0, x) && room(0, x)).map((x) => ({ x, r: assetValue(b.view, x) / Math.max(0.05, assetValue(a.view, x)) })).filter((x) => assetValue(b.view, x.x) > 0.05).sort((p, q) => q.r - p.r);
      if (!cand.length || cand[0].r < 0.6) return null;
      (cand[0].x.p ? deal.players[0].push(cand[0].x.p) : deal.picks[0].push(cand[0].x.k!));
      continue;
    }
    if (!okA) {
      // 내가 손해다: 상대 자산 가운데 상대가 덜 아끼는 것을 더 받는다
      const cand = B.filter((x) => !inDeal(deal, 1, x) && room(1, x)).map((x) => ({ x, r: assetValue(a.view, x) / Math.max(0.05, assetValue(b.view, x)) })).filter((x) => assetValue(a.view, x.x) > 0.05).sort((p, q) => q.r - p.r);
      if (!cand.length || cand[0].r < 1) return null;
      (cand[0].x.p ? deal.players[1].push(cand[0].x.p) : deal.picks[1].push(cand[0].x.k!));
      continue;
    }
    // 둘 다 받지만 규칙에 어긋난다: 연봉이나 로스터를 맞춘다
    if (why === '연봉 맞추기' || why === '사치세 선' || why === '로스터 한도') {
      // 너무 많이 받는 쪽이 연봉이 크고 자기에게 값이 작은 선수를 끼워 보낸다
      const sal = (i: 0 | 1) => deal.players[i].reduce((s, p) => s + p.contract.salary, 0);
      const over: 0 | 1 = why === '로스터 한도'
        ? (deal.teams[0].players.length - deal.players[0].length + deal.players[1].length > deal.teams[1].players.length - deal.players[1].length + deal.players[0].length ? 0 : 1)
        : (sal(1) > sal(0) ? 0 : 1);
      const side = over === 0 ? a : b, list = over === 0 ? A : B;
      const cand = list.filter((x) => x.p && !inDeal(deal, over, x) && room(over, x)).map((x) => ({ p: x.p!, r: (why === '로스터 한도' ? 0.01 : x.p!.contract.salary) / (0.2 + total(side.view.player(x.p!))) })).sort((p, q) => q.r - p.r);
      if (!cand.length) return null;
      deal.players[over].push(cand[0].p);
      continue;
    }
    return null;
  }
  return null;
}

// 상대(1)가 받지 않은 제안을 상대가 받을 만하게 고친다 (화면의 감독에게 내는 역제안). 한 번에 하나씩, 제안한 쪽(0)이 하나를 더 보내거나
// 상대가 보내는 것을 하나 빼서 네 번까지 고쳐 본다. 고칠 때마다 아까운 만큼 상대의 마음을 많이 움직이는 길 몇 갈래(TRADE.counter.beam)를 이어 가며,
// 상대가 받고 규칙에 맞는 것 가운데 제안한 쪽의 눈으로 잃는 값(더 보낸 것과 덜 받은 것)이 가장 작은 것을 낸다. 없으면 null.
// 한 번에 닫히는 것만 보면 '패트릭 유잉에게 마이클 조던'처럼 하나로 메우는 큰 선수만 나온다
export function counterOffer(c: NbaCareer, deal: Deal, views: [TradeView, TradeView], opts: LegalOpts, spare: { players: NbaPlayer[]; picks: string[] }): Deal | null {
  const extra: Asset[] = [...spare.players.filter((p) => !opts.blocked?.has(p.id)).map((p) => ({ p })), ...spare.picks.map((k) => ({ k }))];
  const lean = (d: Deal) => { const j = judge(c, d, 1, views[1]); return j.received - j.given * TRADE.margin - j.need; }; // 0 이상이면 상대가 받는다
  const movesOf = (cur: Deal) => {
    const out: { next: Deal; cost: number }[] = [];
    for (const x of extra) {
      if (inDeal(cur, 0, x)) continue;
      if (x.p ? cur.players[0].length >= TRADE.maxPlayers : cur.picks[0].length >= TRADE.maxPicks) continue;
      out.push({ next: { teams: cur.teams, players: [x.p ? [...cur.players[0], x.p] : cur.players[0], cur.players[1]], picks: [x.k ? [...cur.picks[0], x.k] : cur.picks[0], cur.picks[1]] }, cost: assetValue(views[0], x) });
    }
    const theirs: Asset[] = [...cur.players[1].map((p) => ({ p })), ...cur.picks[1].map((k) => ({ k }))];
    if (theirs.length > 1) for (const x of theirs) {
      out.push({ next: { teams: cur.teams, players: [cur.players[0], cur.players[1].filter((p) => p !== x.p)], picks: [cur.picks[0], cur.picks[1].filter((k) => k !== x.k)] }, cost: assetValue(views[0], x) });
    }
    return out;
  };
  let best: { deal: Deal; cost: number } | null = null;
  let paths = [{ deal, cost: 0, lean: lean(deal) }];
  for (let step = 0; step < TRADE.counter.steps && paths.length; step++) {
    const next: { deal: Deal; cost: number; lean: number; gain: number }[] = [];
    for (const path of paths) {
      for (const m of movesOf(path.deal)) {
        const cost = path.cost + m.cost;
        if (best && cost >= best.cost) continue;
        const l = lean(m.next);
        if (l >= 0 && !legal(c, m.next, opts)) { best = { deal: m.next, cost }; continue; }
        if (l > path.lean) next.push({ deal: m.next, cost, lean: l, gain: (l - path.lean) / Math.max(0.05, m.cost) });
      }
    }
    paths = next.sort((a, b) => b.gain - a.gain).slice(0, TRADE.counter.beam);
  }
  return best?.deal ?? null;
}

// 제안한 구단(0)이 보내는 것 가운데 빼도 상대가 받는 것은 뺀다 (값이 큰 것부터)
function trim(c: NbaCareer, deal: Deal, a: Side, b: Side, opts: Parameters<typeof legal>[2]): Deal {
  const items: Asset[] = [...deal.players[0].map((p) => ({ p })), ...deal.picks[0].map((k) => ({ k }))].sort((x, y) => assetValue(a.view, y) - assetValue(a.view, x));
  for (const x of items) {
    if (deal.players[0].length + deal.picks[0].length <= 1) break;
    const next: Deal = { teams: deal.teams, players: [deal.players[0].filter((p) => p !== x.p), deal.players[1]], picks: [deal.picks[0].filter((k) => k !== x.k), deal.picks[1]] };
    if (accepts(judge(c, next, 1, b.view), b.margin) && accepts(judge(c, next, 0, a.view), a.margin) && !legal(c, next, opts)) deal = next;
  }
  return deal;
}

// ---------- 거래 ----------

// 거래를 실행한다: 선수와 지명권을 옮기고, 넘치는 로스터는 가치가 낮은 선수부터 내보낸다 (FA 시장으로)
export function executeTrade(c: NbaCareer, deal: Deal, window: TradeWindow, views: [TradeView, TradeView], waive: (team: NbaTeam, p: NbaPlayer) => void): TradeRecord {
  const rosterMax = seasonRules(c.season).rosterMax;
  const limits = deal.teams.map((t) => Math.max(rosterMax, t.players.length));
  const inSeason = c.phase === 'regular';
  for (const i of [0, 1] as const) {
    const from = deal.teams[i], to = deal.teams[1 - i];
    for (const p of deal.players[i]) {
      from.players.splice(from.players.indexOf(p), 1);
      if (inSeason && p.stats.gp) (p.movedFrom ??= []).push(from.id);
      p.since = c.season;
      to.players.push(p);
    }
    for (const k of deal.picks[i]) setOwner(c, k, to.id);
  }
  for (const i of [0, 1] as const) {
    const team = deal.teams[i];
    // 감독이 정한 선발에서 떠난 선수의 자리만 비운다 (그 자리는 경기마다 종합과 포지션으로 채운다)
    if (team.lineup) { team.lineup = team.lineup.map((id) => (id && team.players.some((p) => p.id === id) ? id : null)); if (team.lineup.every((id) => !id)) delete team.lineup; }
    while (team.players.length > limits[i]) {
      const cut = [...team.players].sort((x, y) => total(views[i].player(x)) - total(views[i].player(y)))[0];
      waive(team, cut);
    }
  }
  const rec: TradeRecord = {
    season: c.season, window, ...(inSeason ? { day: c.dayIndex } : {}), teams: [deal.teams[0].id, deal.teams[1].id],
    players: [deal.players[0].map((p) => p.id), deal.players[1].map((p) => p.id)],
    picks: [[...deal.picks[0]], [...deal.picks[1]]],
    names: Object.fromEntries([...deal.players[0], ...deal.players[1]].map((p) => [p.id, p.name])),
  };
  (c.trades ??= []).push(rec);
  return rec;
}

// 사람이 읽는 한 줄 ('BOS ← 래리 버드 / CHI ← 2026 1R(CHI)')
export function describeTrade(r: TradeRecord) {
  const side = (i: 0 | 1) => [...r.players[1 - i].map((id) => r.names[id] ?? id), ...r.picks[1 - i].map((k) => { const x = parsePick(k); return `${x.year} ${x.round}R(${x.from})`; })].join(', ');
  return `${r.teams[0]} ← ${side(0)} / ${r.teams[1]} ← ${side(1)}`;
}

// 기록용 한 줄 (실행 전에): 구단(운영 상태 주는 가치→받는 가치) ← 받은 선수(나이·종합), 지명권
function dealLine(c: NbaCareer, deal: Deal, views: [TradeView, TradeView]) {
  const side = (i: 0 | 1) => {
    const j = judge(c, deal, i, views[i]);
    const got = [...deal.players[1 - i].map((p) => `${p.name}(${p.age}·${ovrOf(p)}${p.injuredDays ? `·부상${p.injuredDays}` : ''})`), ...deal.picks[1 - i].map((k) => { const x = parsePick(k); return `${x.year} ${x.round}R(${x.from})`; })];
    return `${deal.teams[i].id}[${views[i].mode} ${j.given.toFixed(1)}→${j.received.toFixed(1)}] ← ${got.join(', ')}`;
  };
  return `${side(0)} / ${side(1)}`;
}

// ---------- 창 ----------

// 트레이드 창 하나: 운영 상태를 새로 매기고, 나서는 구단마다 상대 몇 곳을 찾아본다. 돌려주는 값: 이루어진 거래
export function tradeWindow(c: NbaCareer, rng: Rng, managerOf: (id: string) => Manager, window: TradeWindow, opts: { blocked?: Set<string>; waive: (team: NbaTeam, p: NbaPlayer) => void; log?: (line: string) => void }): TradeRecord[] {
  const market = makeMarket(c, window);
  const teams = Object.values(c.teams);
  for (const t of teams) t.mode = managerOf(t.id).mode(c, t);
  const views = new Map(teams.map((t) => [t.id, managerOf(t.id).tradeView(c, t, market)]));
  const blocked = new Set(opts.blocked ?? []);
  const done: TradeRecord[] = [];
  const count = new Map<string, number>();
  const limit = TRADE.perTeam(c.season);
  const full = (id: string) => (count.get(id) ?? 0) >= limit;
  const order = teams.map((t) => ({ t, r: rng.next() })).sort((x, y) => x.r - y.r).map((x) => x.t);
  for (const team of order) {
    const m = managerOf(team.id);
    const tries = m.shop(c, team, window, rng);
    if (!tries || full(team.id)) continue;
    // 상대: 운영 상태가 반대인 구단을 먼저 (우승권 ↔ 재건), 나머지는 무작위
    const fit = (o: NbaTeam) => (team.mode === 'contend' && o.mode === 'rebuild') || (team.mode === 'rebuild' && o.mode === 'contend') ? 1 : 0;
    const partners = teams.filter((o) => o !== team && !full(o.id)).map((o) => ({ o, r: rng.next() + fit(o) })).sort((x, y) => y.r - x.r).slice(0, tries).map((x) => x.o);
    for (const other of partners) {
      const om = managerOf(other.id);
      const a: Side = { team, view: views.get(team.id)!, margin: TRADE.propose, tax: m.taxLimit?.(c, team) ?? null };
      const b: Side = { team: other, view: views.get(other.id)!, margin: TRADE.margin, tax: om.taxLimit?.(c, other) ?? null };
      const deal = findDeal(c, a, b, blocked, rng);
      if (!deal) continue;
      if (om.accept && !om.accept(c, other, deal, judge(c, deal, 1, b.view))) continue;
      const line = opts.log ? dealLine(c, deal, [a.view, b.view]) : '';
      const rec = executeTrade(c, deal, window, [a.view, b.view], opts.waive);
      for (const p of [...deal.players[0], ...deal.players[1]]) blocked.add(p.id);
      done.push(rec);
      for (const id of [team.id, other.id]) count.set(id, (count.get(id) ?? 0) + 1);
      opts.log?.(`${c.season} ${window} ${line}`);
      break;
    }
  }
  return done;
}
