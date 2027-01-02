// 리그 한 바퀴 (docs/NBA_PLAN.md 4·7·10절, 15절 2·4단계): 정규 시즌(시즌 중·마감 트레이드) → 플레이오프 → 시즌 결산 → 성장·은퇴 → 계약 → 확장 → 드래프트 → FA → 트레이드 → 다음 시즌.
// 화면 없이도 돌도록 하루 단위(playDay)로 진행한다. 구단 운영의 판단(드래프트, 출전 순서, 재계약, FA, 트레이드, 훈련 강도)은 Manager가 내린다:
// AI 구단은 aiManager, 사용자의 구단은 화면(userManager)이나 무인 검사용 감독(scripts/balance/nba-rebuild.ts)이 맡는다.
// 화면의 감독(live)이면 드래프트에서 그 구단의 차례에 멈추고(phase 'draft'), 화면이 고르면(draftChoose) 오프시즌의 나머지를 이어 간다.
import { simulateGame, TUNING } from '../match/engine.ts';
import { makeRng, type Rng } from '../rng.ts';
import { composites } from '../match/engine.ts';
import { adjustSeries, reviewSeries } from './seriesPlan.ts';
import { recordStarts, retainPairs } from './cohesion.ts';
import { applyPractice, recordGrowth, planOf, planTactics, practice, target } from './plans.ts';
import { develop, retireChance } from './aging.ts';
import { HONOR, seasonAwards } from './awards.ts';
import {
  acceptOf, askOf, appeal, canExtend, deadPay, extensionAsk, extensionChance, extensionMaxYears, FREE_AGENCY, leaveChance, marketValue, MOVEMENT, movement, NEGO, overpayKeep, PAY, payroll, maxYears, restrictedFa,
  rookieContract, upside, yearsFor,
} from './contracts.ts';
import { addMorale, keepPromise, MORALE, moraleAfterGame, moraleDrift, moraleOf, moraleOffDay, resolveEvent, rollEvent, safeChoice, winExpect } from './people.ts';
import { goalFor, jobOffers, OWNER, reviewSeason } from './owner.ts';
import { aiChoice, draftBoard, draftDone, draftOrder, gameRounds, onTheClock, openDraft, parsePick, userSelect } from './draft.ts';
import { draftClass } from './pool.ts';
import { alignmentOf, franchise, franchiseName, franchiseNick, franchisesIn, world, worldRef } from '../world/world.ts';
import { ageUp, closeSeason, emptyStats, gameScore, ovrOf, playerFromSpec, STAT_KEYS } from './player.ts';
import { firstRound, nextGame, nextRound, seedConference, seriesLoser, seriesOver, seriesWinner, shuffleTie, winPct, type Club } from './playoffs.ts';
import { applyNbaRules, learnEra, seasonRules, type LeagueAverages, type SeasonRules } from './rules.ts';
import { GAMES, makeSchedule } from './schedule.ts';
import { accepts, aiTradeView, budgetOf, counterOffer, crowdChange, executeTrade, findDeal, judge, makeMarket, picksOf, ruleBreak, teamMode, TRADE, tradeWindow, type Deal, type Judgement, type LegalOpts, type Market, type Side, type TradeView } from './trade.ts';
import type { BoxTeam, Composites, Defense, EngineTeam, Focus, GameResult } from '../types.ts';
import type {
  Conference, IncomingOffer, MarketOffer, Move, MoveKind, NbaCareer, NbaPlayer, NbaTeam, Prospect, ProspectSpec, Record82, RetiredPlayer, SeasonSummary, StandingLine, StatTotals, TeamMode, TradeRecord, TradeWindow, TrainingIntensity,
} from './types.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

// ---------- 감독 ----------

export interface Manager {
  draft(c: NbaCareer, team: NbaTeam, pool: Prospect[]): Prospect; // 남은 풀에서 고른다
  scout?(c: NbaCareer, team: NbaTeam, specs: ProspectSpec[]): Record<string, number>; // 드래프트 전 스카우팅에 쓴 날 (선수 id -> 날 수). 사용자 구단만
  rotation(c: NbaCareer, team: NbaTeam, p: NbaPlayer): number; // 출전 순서 점수 (높을수록 먼저 뛴다)
  keep(c: NbaCareer, team: NbaTeam, p: NbaPlayer, ask: number): boolean; // 계약이 끝난 선수를 붙잡을지
  offer(c: NbaCareer, team: NbaTeam, p: NbaPlayer, ask: number): number | null; // FA에게 줄 연봉 (없으면 제안하지 않는다)
  value(c: NbaCareer, team: NbaTeam, p: NbaPlayer): number; // 로스터에 둘 가치 (낮은 선수부터 내보낸다)
  training(c: NbaCareer, team: NbaTeam, rng: Rng): TrainingIntensity;
  staff(c: NbaCareer, team: NbaTeam): number;
  // 트레이드 (trade.ts)
  mode(c: NbaCareer, team: NbaTeam): TeamMode; // 운영 상태: 우승권·중간·재건
  tradeView(c: NbaCareer, team: NbaTeam, market: Market): TradeView; // 자산을 보는 눈 (AI는 운영 상태로 시장의 값을 읽는다)
  shop(c: NbaCareer, team: NbaTeam, window: TradeWindow, rng: Rng): number; // 이번 창에 트레이드를 찾아볼 상대 구단 수 (0이면 나서지 않는다)
  accept?(c: NbaCareer, team: NbaTeam, deal: Deal, j: Judgement): boolean; // 들어온 제안을 받을지 (없으면 받는 가치 ≥ 주는 가치 × 1.05)
  taxLimit?(c: NbaCareer, team: NbaTeam): number | null; // 트레이드로 연봉을 더 받을 때 넘기지 않는 연봉 총액 (없으면 제한 없음)
  rest?(c: NbaCareer, team: NbaTeam, rng: Rng): Set<string>; // 오늘 정규 시즌 경기에 쉬게 할 선수 id (없으면 아무도 쉬지 않는다)
  live?: boolean; // 사람이 화면에서 정한다: 드래프트에서 이 구단의 차례가 오면 멈추고 화면의 선택(draftChoose)을 기다린다
}
export type GameKind = 'regular' | 'playoff' | 'final';
// onGame: 경기가 끝날 때마다 (화면이 우리 구단의 박스스코어를 소식으로 만든다)
// played: 화면에서 직접 지휘해 이미 끝낸 경기 (liveGame으로 만든 것). 오늘 그 대진을 치를 때 엔진을 다시 돌리지 않고 이 결과를 쓴다
export interface LeagueContext {
  managers?: Record<string, Manager>;
  log?: (line: string) => void;
  onGame?: (kind: GameKind, home: string, away: string, g: GameResult) => void;
  played?: { home: string; away: string; result: GameResult };
}
const managerOf = (ctx: LeagueContext, id: string) => ctx.managers?.[id] ?? aiManager;

// 로스터에서 이 선수의 자리: 가치가 나보다 높은 선수 수
const depthRank = (team: NbaTeam, p: NbaPlayer, value: (x: NbaPlayer) => number) => team.players.filter((x) => x !== p && value(x) > value(p)).length;
// AI 구단이 로스터 자리를 매기는 가치 (붙잡기·FA 제안·내보내기·채우기): 지금 종합 + 클 몫의 ahead배 - 서른 넘은 해마다 운영 상태의 old.
// 연봉과 FA 시장의 순서는 시장 가치(marketValue: 클 몫 0.6배, 서른 넘어 해마다 0.8)를 쓴다. 로스터 자리까지 시장 가치로 매기면 보통 노장이
// 젊은 하위 지명자에게 밀려 일찍 떠났다: 33~35세 종합 64~69인 선수가 다음 시즌에도 뛴 비율이 0.20 (실제 0.81), 30~32세 0.59 (0.89).
// 실제 구단은 끝자리에 검증된 노장을 쓰고, 재건하는 구단만 젊은 선수에게 자리를 준다
export const ROSTER = { ahead: 0.4, old: { contend: 0, middle: 0.2, rebuild: 0.8 } as Record<TeamMode, number> };
export const rosterValue = (team: NbaTeam, p: NbaPlayer) => ovrOf(p) + ROSTER.ahead * upside(p) - ROSTER.old[team.mode ?? 'middle'] * Math.max(0, p.age - 30);

export const AI = {
  keepDepth: 9, // 가치가 팀 안에서 이 순위 안이면 붙잡는다
  keepYoung: { age: 25, ovr: 66 }, // 젊고 이만하면 순위와 상관없이 붙잡는다
  faDepth: 10, // 들어오면 팀 안에서 이 순위 안에 들 선수에게 제안한다
  intensity: [['normal', 0.7], ['hard', 0.15], ['light', 0.15]] as [TrainingIntensity, number][],
  staff: { base: 0.94, perPrestige: 0.0012 },
  mle: 0.085, // 캡을 넘긴 구단이 한 오프시즌에 한 번 줄 수 있는 연봉 (중간 규모 예외)
  // 운영 상태에 따른 재계약: 우승권은 상위 다섯 명을 트레이드 연봉 한도(TRADE.tax.contend)까지 붙잡고, 재건하는 구단은 서른셋 넘은 선수를 (팀의 상위 셋이 아니면) 보낸다.
  // 문턱은 30세였다. 가상 세계의 최하위가 평균 14.1승으로 실제(2004~2025, 82경기 환산 16.7승)보다 약해 33세로 올렸다 (2026-12-18, scripts/balance/bottom-teams.ts).
  // 규칙을 아예 빼면 최하위는 더 맞지만(15.6승) 노장이 너무 남아 nba-aging-check의 나이별 '전성기와의 차이'가 기준(2)을 넘는다
  contendKeepTop: 5, rebuildLetGo: 33,
};

export const aiManager: Manager = {
  draft: (_c, team, pool) => aiChoice(team, pool),
  rotation: (_c, _team, p) => ovrOf(p),
  rest(c, team, rng) {
    const out = new Set<string>();
    const healthy = team.players.filter((p) => !p.injuredDays);
    const top = [...healthy].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, REST.top);
    const locked = topSeedLocked(c).has(team.id);
    const load = loadRest(c.season);
    for (const p of top) {
      const chance = locked ? REST.chance : load * (p.age >= LOAD.oldAge ? LOAD.old : 1);
      if (chance > 0 && healthy.length - out.size > REST.keep && rng.chance(chance)) out.add(p.id);
    }
    return out;
  },
  keep(c, team, p, ask) {
    const rank = depthRank(team, p, (x) => rosterValue(team, x));
    const mode = team.mode ?? 'middle';
    let wanted = rank < AI.keepDepth || (p.age <= AI.keepYoung.age && ovrOf(p) >= AI.keepYoung.ovr);
    if (mode === 'rebuild' && p.age >= AI.rebuildLetGo && rank >= 3) wanted = false;
    const limit = mode === 'contend' && rank < AI.contendKeepTop ? TRADE.tax.contend : PAY.taxLine;
    return wanted && payroll(team) - p.contract.salary + ask <= limit;
  },
  offer(c, team, p, ask) {
    const rules = seasonRules(c.season);
    // 로스터의 가장 약한 선수보다 FA.edge 넘게 나으면 데려온다 (로스터가 찼으면 이것만 본다. 넘친 만큼은 오프시즌 끝에 내보낸다)
    const upgrade = aiManager.value(c, team, p) > Math.min(...team.players.map((x) => aiManager.value(c, team, x))) + FA.edge;
    const short = team.players.length < rules.rosterMin;
    const fits = depthRank(team, p, (x) => rosterValue(team, x)) < AI.faDepth;
    if (team.players.length >= rules.rosterMax ? !upgrade : !short && !fits && !upgrade) return null;
    const space = 1 - payroll(team);
    if (space >= ask) return ask;
    if (ask <= PAY.min * 1.5) return PAY.min;
    if (space >= ask * 0.7) return space;
    if (!usedMle.has(team.id) && payroll(team) + Math.min(ask, AI.mle) <= PAY.taxLine) return Math.min(ask, AI.mle);
    return short ? PAY.min : null;
  },
  value: (_c, team, p) => rosterValue(team, p) + (p.contract.rookie && p.draft?.round === 1 && p.exp === 0 ? 30 : 0),
  training(_c, _team, rng) {
    let x = rng.next();
    for (const [k, w] of AI.intensity) { if (x < w) return k; x -= w; }
    return 'normal';
  },
  staff: (_c, team) => AI.staff.base + AI.staff.perPrestige * team.prestige,
  mode: (c, team) => teamMode(c, team),
  tradeView: (c, team, market) => aiTradeView(market, team.mode ?? teamMode(c, team)),
  shop: (c, team, window, rng) => (rng.chance(TRADE.shop[window][team.mode ?? 'middle'] * TRADE.activity(c.season)) ? TRADE.partners(c.season) : 0),
  taxLimit: (_c, team) => TRADE.tax[team.mode ?? 'middle'],
};
// 화면의 감독: 드래프트는 직접 고르고(live), 훈련 강도는 화면에서 정한 대로 둔다. 트레이드는 화면에서 감독이 낸다(makeTrade). AI의 창에서는 나서지도 받지도 않는다.
// 재계약은 시즌 중에 정해 둔 것(c.resign), FA는 시장에서 멈춰 낸 제안(closeMarket)을 쓴다. 정하지 않은 재계약, 프런트에 맡긴 시장, 로스터 정리·휴식은 구단 프런트(AI)가 맡는다. 전술은 팀의 ownTactics가 켜져 있으면 감독이 정한 것을 쓴다 (coachTactics)
export const userManager: Manager = { ...aiManager, live: true, training: (_c, team) => team.training, shop: () => 0, accept: () => false };

const usedMle = new Set<string>(); // 이번 오프시즌에 중간 규모 예외를 쓴 구단 (오프시즌마다 비운다)
const signedNow = new Set<string>(); // 이번 오프시즌에 FA로 데려온 선수 (그 오프시즌에는 트레이드할 수 없다)

// ---------- 처음 ----------

// 구단 수준(전통)은 팩의 구단 명세에 있다 (없으면 50). 창단 구단은 40에서 시작한다
const EXPANSION_PRESTIGE = 40;

const nextId = (c: NbaCareer) => `g${c.nextId++}`;
const rngOf = (c: NbaCareer) => makeRng((c.seed * 1_000_003 + c.counter++ * 7919) >>> 0);

function newTeam(id: string, prestige: number): NbaTeam {
  return { id, players: [], tactics: {}, prestige, tradition: prestige, training: 'normal', staff: 1, stash: [] };
}

// 열린 세계(world/world.ts openWorld)의 개막 로스터로 시작한다.
// firing: 구단주의 신임이 바닥나면 해임된다 (새 게임의 '해임 있음'). 무인 진행과 확인 스크립트는 따로 켜지 않으면 해임이 없다
// lastSeason: 결산에서 멈추는 시즌. 없으면 팩의 것, 팩에도 없으면 멈추지 않는다 (NO_END)
export const NO_END = 9999;
export function createNbaCareer({ seed = 1, userTeamId = null, lastSeason, firing = false }: { seed?: number; userTeamId?: string | null; lastSeason?: number; firing?: boolean } = {}, ctx: LeagueContext = {}): NbaCareer {
  const w = world();
  const start = w.startSeason;
  const c: NbaCareer = {
    version: 2, pack: worldRef(), seed, counter: 0, nextId: 1, season: start, phase: 'regular', userTeamId,
    teams: {}, freeAgents: [], schedule: [], dayIndex: 0, standings: {}, history: [], retired: [], titles: {}, lastSeason: lastSeason ?? w.lastSeason ?? NO_END,
    era: { pace: 1, three: 1, make: 0, two: 0, ...(w.era ? structuredClone(w.era) : {}) },
  };
  if (userTeamId && firing) c.firing = true;
  const rng = rngOf(c);
  // 종합(ovrOf)은 엔진의 전역 설정(TUNING.reboundSkill)을 읽는다. 연봉을 매기기 전에 NBA 규칙을 먼저 입힌다.
  // 이것이 없으면 프로세스에서 처음 만든 세계만 고교 판 설정으로 잰 종합으로 연봉을 받아, 같은 시드라도 앞서 만든 세계가 있느냐에 따라 세계가 달라진다
  applyNbaRules(c.season, c.era);
  for (const f of franchisesIn(start)) c.teams[f.id] = newTeam(f.id, f.tradition ?? 50);
  for (const spec of w.rosters) {
    if (!c.teams[spec.teamId]) continue;
    // 계약이 적혀 있지 않으면 나이로 남은 해를, 수준으로 연봉을 정한다 (난수 흐름은 계약이 없을 때만 쓴다: 실제 팩의 세계가 팩으로 옮기기 전과 같다)
    const years = spec.contract ? spec.contract.years : spec.age <= 25 ? rng.int(2, 5) : spec.age <= 30 ? rng.int(1, 4) : rng.int(1, 2);
    const p = playerFromSpec(spec, { season: start, age: spec.age, exp: spec.exp, contract: spec.contract ? { ...spec.contract } : { salary: 0, years } });
    if (spec.draft) p.draft = spec.draft;
    if (!spec.contract) p.contract.salary = askOf(p);
    // 개막 로스터의 전성기는 명세 그대로다 (이미 전성기를 지난 선수도 많다)
    c.teams[spec.teamId].players.push(p);
  }
  for (const spec of w.freeAgents ?? []) {
    const p = playerFromSpec(spec, { season: start, age: spec.age, exp: spec.exp, contract: { salary: 0, years: 1 } });
    if (spec.draft) p.draft = spec.draft;
    p.contract.salary = askOf(p);
    c.freeAgents.push(p);
  }
  startSeason(c, rng, ctx);
  return c;
}

// ---------- 시즌 시작 ----------

export const clubsOf = (season: number): Club[] => franchisesIn(season).map((f) => ({ id: f.id, ...alignmentOf(f, season) }));
const emptyRecord = (): Record82 => ({ w: 0, l: 0, confW: 0, confL: 0, homeW: 0, homeL: 0, pf: 0, pa: 0, streak: 0 });

// 리그 평균 (구단마다 종합 상위 8명의 능력 묶음): 엔진의 기준점을 시즌의 리그에 맞춘다 (rules.ts leaguePivots)
export function leagueAverages(c: NbaCareer): LeagueAverages {
  const cs = Object.values(c.teams).flatMap((t) => [...t.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 8).map(composites));
  const avg = (f: (x: Composites) => number) => mean(cs.map(f));
  return { three: avg((x) => x.three), soft: avg((x) => x.defPerimeter - x.defInterior), passing: avg((x) => x.passing), blocking: avg((x) => x.blocking) };
}

function startSeason(c: NbaCareer, rng: Rng, ctx: LeagueContext) {
  c.averages = leagueAverages(c);
  applyNbaRules(c.season, c.era, c.averages);
  const clubs = clubsOf(c.season);
  c.schedule = makeSchedule(rng, clubs);
  c.dayIndex = 0;
  c.standings = Object.fromEntries(clubs.map((x) => [x.id, emptyRecord()]));
  c.playoffs = undefined;
  c.phase = 'regular';
  const next = draftClass(c.seed, c.season + 1);
  c.board = next ? { year: next.year, offsets: draftBoard(rng, next) } : undefined;
  for (const team of Object.values(c.teams)) {
    const m = managerOf(ctx, team.id);
    retainPairs(team);
    team.training = m.training(c, team, rng);
    team.staff = m.staff(c, team);
    for (const p of team.players) { p.condition = 100; p.stats = emptyStats(); if (p.minutesPromise?.fulfilled != null) delete p.minutesPromise; }
    coachTactics(team, seasonRules(c.season));
    team.mode = m.mode(c, team);
  }
  if (c.userTeamId) c.goal = goalFor(c, c.userTeamId); // 구단주가 올해 목표를 정한다 (owner.ts)
}

// AI 감독의 전술: 주전 구성에 맞게 (고교 판 school.ts pickTactics와 같은 생각). 지역방어는 허용된 시대에만
// AI 구단의 전술: 주전 다섯의 골밑·외곽 쏠림이 lean보다 크면 그쪽을 공격 중심으로, 골밑 수비가 외곽 수비보다 zoneGap만큼 나으면 지역방어
export const AI_TACTICS = { lean: 0.03, zoneGap: 0.04 };
// 코치진이 전술을 다시 짠다. 감독이 직접 정한 구단(ownTactics)은 그대로 두되, 그 시대에 허용되지 않는 지역방어는 맨투맨으로 돌린다
function coachTactics(team: NbaTeam, rules: SeasonRules) {
  if (!team.ownTactics) team.tactics = pickTactics(team, rules);
  else if (!rules.zone && team.tactics.defense === 'zone') team.tactics = { ...team.tactics, defense: 'man' };
}
export function pickTactics(team: NbaTeam, rules: SeasonRules) {
  const top = [...team.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 5);
  if (top.length < 5) return {};
  const cs = top.map(composites);
  const avg = (f: (c: Composites) => number) => mean(cs.map(f));
  const lean = avg((x) => Math.max(x.rim, x.post)) - avg((x) => Math.max(x.mid, x.three));
  const focus: Focus = lean > AI_TACTICS.lean ? 'inside' : lean < -AI_TACTICS.lean ? 'outside' : 'balanced';
  let defense: Defense = 'man';
  if (rules.zone && avg((x) => x.defInterior) - avg((x) => x.defPerimeter) > AI_TACTICS.zoneGap) defense = 'zone';
  return { focus, defense, pace: 0 };
}

// ---------- 하루 ----------

// 정규 시즌의 휴식: 콘퍼런스 1번 시드를 확정한 구단은 남은 경기에 주축을 쉬게 한다 (실제 리그의 흔한 관행).
// 실제 기록에서 득실 +11~13인 팀(2023-24 보스턴 64승, 2024-25 오클라호마시티 68승)도 73승에 못 미쳤다.
// 일찍 확정할수록(압도적인 팀일수록) 쉬는 경기가 많아, 75승이 넘는 시즌이 나오지 않게 한다. 사용자 구단은 감독(화면)이 정한다
export const REST = {
  top: 3, // 종합 상위 몇 명이 쉬는가
  chance: 0.5, // 한 경기에 한 명이 쉴 확률
  keep: 8, // 다치지 않고 뛸 선수가 이보다 적어지면 더 쉬게 하지 않는다
};
// 플레이오프: 로테이션을 bench명으로 줄이고, 주축은 정규 시즌보다 더 지쳐서야 쉬고 덜 쉬고 돌아온다 (교체 기준 tiredEnergy·restedEnergy를 이만큼 낮춘다).
// 실제 플레이오프는 8~9명이 뛰고 스타는 정규 시즌보다 3~5분 더 뛴다
// edge: 정규 시즌 득실이 1점 나은 구단의 슛 성공 확률을 이만큼 올리고 상대는 이만큼 내린다 (홈 이점 homeMake와 같은 방식, 차이는 edgeCap점까지).
// 실제 1라운드에서 높은 시드는 정규 시즌 승률로 셈한 기대(log5와 홈 이점, 0.75)보다 더 이겼다(0.78). 이 세계는 플레이오프도 정규 시즌과
// 똑같이 갈려 기대보다 덜 이겼다(0.70). 플레이오프에서 강팀이 제 실력을 더 내는 까닭(짧은 로테이션·스타의 출전·집중)을 엔진이 다 담지 못해 결과로 맞춘다
// 0.002에서 1라운드 높은 시드의 승률 0.77(실제 0.78), 1번 시드의 1라운드 탈락 7%(9%), 4번 시드 아래의 우승 9%(3%). 0.001은 0.75·11%·13%, 0.003은 0.77·6%·5%
export const PLAYOFF = { bench: 9, tired: 0.1, rested: 0.1, edge: 0.002, edgeCap: 10 };
// 요즘 시대의 부하 관리: 2012-13 시즌부터 차츰 늘어 2016-17부터는 종합 상위 셋이 경기마다 chance의 확률로 쉰다 (oldAge가 넘으면 old배).
// 실제로 종합 상위 20명이 뛴 경기는 2013-14까지 82경기에 75~78경기였고 2014-15부터 70경기 안팎이다
export const LOAD = { from: 2012, full: 2016, chance: 0.07, oldAge: 31, old: 1.5 };
export const loadRest = (season: number) => LOAD.chance * clamp((season - LOAD.from + 1) / (LOAD.full - LOAD.from + 1), 0, 1);
// 콘퍼런스 1번 시드를 확정한 구단: 같은 콘퍼런스의 어느 구단이 남은 경기를 다 이겨도 따라잡지 못한다 (동률은 확정으로 보지 않는다)
const lockedCache = new WeakMap<NbaCareer, { key: string; ids: Set<string> }>();
export function topSeedLocked(c: NbaCareer): Set<string> {
  const key = `${c.season}-${c.dayIndex}`;
  const hit = lockedCache.get(c);
  if (hit?.key === key) return hit.ids;
  const left: Record<string, number> = {};
  for (const f of c.schedule) if (!f.score && !f.playIn) for (const id of [f.home, f.away]) left[id] = (left[id] ?? 0) + 1;
  const ids = new Set<string>();
  const clubs = clubsOf(c.season);
  for (const conf of new Set(clubs.map((x) => x.conference))) {
    const cs = clubs.filter((x) => x.conference === conf).map((x) => x.id);
    const lead = cs.reduce((a, b) => (c.standings[b].w > c.standings[a].w ? b : a));
    if (cs.every((o) => o === lead || c.standings[lead].w > c.standings[o].w + (left[o] ?? 0))) ids.add(lead);
  }
  lockedCache.set(c, { key, ids });
  return ids;
}

// 출전 순서: 다섯 자리의 합이 가장 좋은 주전 조합 + 나머지는 점수 순. 다친 선수와 쉬는 선수는 뺀다 (모자라면 쉬는 선수, 그다음 다친 선수도 뛴다).
// 감독이 정한 선발(team.lineup, 화면의 '선발')이 있으면 그 자리는 그 선수가 뛴다. 그 선수가 다쳤거나 쉬거나 팀을 떠났으면 그 자리만 위처럼 채운다
// (다친 선수의 지정은 남아 있어 나으면 다시 선발로 돌아온다). AI 구단은 선발을 정하지 않는다
export function rotationOf(c: NbaCareer, team: NbaTeam, ctx: LeagueContext, rest: Set<string> = new Set()): NbaPlayer[] {
  const m = managerOf(ctx, team.id);
  const healthy = team.players.filter((p) => !p.injuredDays && !rest.has(p.id));
  const pool = healthy.length >= 5 ? healthy : [...healthy, ...team.players.filter((p) => !healthy.includes(p)).sort((a, b) => a.injuredDays - b.injuredDays)].slice(0, Math.max(5, healthy.length));
  const score = new Map(pool.map((p) => [p, m.rotation(c, team, p)]));
  const fit = (p: NbaPlayer, pos: number) => score.get(p)! * (1 - 0.08 * Math.abs(p.pos - pos));
  const fixed: (NbaPlayer | null)[] = [];
  for (let i = 0; i < 5; i++) {
    const p = team.lineup?.[i] ? healthy.find((x) => x.id === team.lineup![i]) : undefined;
    fixed.push(p && !fixed.includes(p) ? p : null); // 같은 선수가 두 자리에 적혀 있으면 앞자리만
  }
  const free = pool.filter((p) => !fixed.includes(p));
  const candidates = [1, 2, 3, 4, 5].map((pos) => (fixed[pos - 1] ? [fixed[pos - 1]!] : [...free].sort((a, b) => fit(b, pos) - fit(a, pos)).slice(0, 4)));
  let best: NbaPlayer[] = [];
  let bestScore = -Infinity;
  const search = (slot: number, chosen: NbaPlayer[], s: number) => {
    if (slot === 5) { if (s > bestScore) { bestScore = s; best = [...chosen]; } return; }
    for (const p of candidates[slot]) {
      if (chosen.includes(p)) continue;
      chosen.push(p); search(slot + 1, chosen, s + fit(p, slot + 1)); chosen.pop();
    }
  };
  search(0, [], 0);
  if (best.length < 5) best = [...pool].sort((a, b) => score.get(b)! - score.get(a)!).slice(0, 5);
  const bench = pool.filter((p) => !best.includes(p)).sort((a, b) => score.get(b)! - score.get(a)!);
  return [...best, ...bench];
}

// 오늘 경기가 있다면 나설 주전 다섯 (쉬게 할 선수는 경기 날 정하므로 빼지 않는다). 화면이 선발과 그 짜임을 보이는 데 쓴다
export const startersOf = (c: NbaCareer, team: NbaTeam) => rotationOf(c, team, {}).slice(0, 5);

// 화면의 감독이 선발 자리(slot 0~4: PG·SG·SF·PF·C)에 선수를 세운다. 이미 다른 자리의 선발이면 두 선수가 자리를 바꾼다.
// 나머지 자리는 지금의 주전을 그대로 지정한다 (다친 선수의 지정은 남긴다). 다친 선수는 세우지 못한다
export function setStarter(c: NbaCareer, slot: number, id: string) {
  const team = c.userTeamId ? c.teams[c.userTeamId] : null;
  const p = team?.players.find((x) => x.id === id);
  if (!team || !p || p.injuredDays || slot < 0 || slot > 4 || !Number.isInteger(slot)) return false;
  const onRoster = (x: string | null | undefined) => !!x && team.players.some((q) => q.id === x);
  const now = startersOf(c, team).map((x) => x.id);
  const lineup = now.map((cur, i) => (onRoster(team.lineup?.[i]) ? team.lineup![i]! : cur));
  const from = lineup.indexOf(id);
  if (from >= 0 && from !== slot) lineup[from] = lineup[slot];
  lineup[slot] = id;
  team.lineup = lineup.map((x, i) => (lineup.indexOf(x) === i ? x : null)); // 건강한 선수가 다섯이 안 되는 날에도 한 선수가 두 자리에 서지 않게
  return true;
}
// 선발을 코치진에게 맡긴다 (경기마다 종합과 포지션으로 정한다)
export function autoLineup(c: NbaCareer) {
  const team = c.userTeamId ? c.teams[c.userTeamId] : null;
  if (!team?.lineup) return false;
  delete team.lineup;
  return true;
}

const engineTeam = (c: NbaCareer, team: NbaTeam, ctx: LeagueContext, rest?: Set<string>): EngineTeam => {
  const players = rotationOf(c, team, ctx, rest).map((p) => (p.injuredDays ? { ...p, injuredDays: 0 } : p));
  return { id: team.id, name: team.id, players, starts: team.starts, tactics: c.userTeamId === team.id ? planTactics(team, players) : team.tactics };
};

// 경기 뒤: 지침과 부상 (docs/NBA_PLAN.md 8절)
export const BODY = {
  gameCost: 14, // 풀타임(48분) 한 경기의 컨디션 소모
  overnight: 7, // 밤사이 회복
  offDay: { light: 7, normal: 5, hard: 2 } as Record<TrainingIntensity, number>, // 경기 없는 날의 추가 회복 (훈련 강도에 따라)
  injury: 0.012, // 36분 뛴 경기의 부상 확률
  intensityInjury: { light: 0.85, normal: 1, hard: 1.2 } as Record<TrainingIntensity, number>,
  // 부상 기간(일)의 분포: [확률, 최소, 최대]. 마지막 줄은 시즌을 접는 큰 부상 (전성기가 깎이고 하락이 앞당겨진다)
  days: [[0.55, 1, 6], [0.3, 7, 20], [0.12, 21, 60], [0.03, 61, 200]] as [number, number, number][],
  severe: { peakLoss: [3, 8], decline: 1 },
};

function injure(rng: Rng, p: NbaPlayer, sec: number, intensity: TrainingIntensity) {
  const chance = BODY.injury * (sec / 2160) * (p.fragile ?? 1) * BODY.intensityInjury[intensity] * (1 + 0.04 * Math.max(0, p.age - 30)) * (p.trait === 'ironman' ? 0.5 : 1) * (1.4 - 0.4 * (p.condition / 100));
  if (!rng.chance(chance)) return;
  let x = rng.next();
  for (const [w, lo, hi] of BODY.days) {
    if (x < w) {
      p.injuredDays = Math.max(p.injuredDays, rng.int(lo, hi));
      if (lo >= 61) {
        p.curve.peak = Math.max(40, p.curve.peak - rng.int(BODY.severe.peakLoss[0], BODY.severe.peakLoss[1]));
        p.curve.declineAge -= BODY.severe.decline;
      }
      return;
    }
    x -= w;
  }
}

function addStats(to: StatTotals, line: BoxTeam['players'][number]) {
  if (!line.sec) return;
  to.gp++;
  if (line.starter) to.gs++;
  for (const k of STAT_KEYS) if (k !== 'gp' && k !== 'gs') to[k] += (line as unknown as Record<string, number>)[k] ?? 0;
}


// 한 경기의 준비: 두 팀의 출전 명단(오늘 쉬는 선수를 뺀 출전 순서), 이 경기에서만 덧입히는 조정 계수, 엔진의 시드.
// 난수는 쉬게 할 선수(홈, 원정 순)와 시드에만 쓴다. 리그가 치르는 경기와 화면이 직접 지휘하는 경기(liveGame)가 같은 방식으로 꾸린다
export interface GameSetup { kind: GameKind; home: string; away: string; teams: [EngineTeam, EngineTeam]; seed: number; tuning?: Record<string, number> }
function setupGame(c: NbaCareer, rng: Rng, ctx: LeagueContext, home: string, away: string, kind: GameKind): GameSetup {
  const ht = c.teams[home], at = c.teams[away];
  const rest = (t: NbaTeam) => (kind === 'regular' ? managerOf(ctx, t.id).rest?.(c, t, rng) : undefined);
  const hr = rest(ht), ar = rest(at);
  // 감독이 명시적으로 기용한 건강한 선수를 개막전부터 임의로 쉬게 하지 않는다.
  for (const [t, rested] of [[ht, hr], [at, ar]] as const) {
    if (!rested || t.id !== c.userTeamId) continue;
    for (const p of t.players) {
      if (p.condition >= 90 && (target(planOf(p, t.id)) || t.lineup?.includes(p.id))) rested.delete(p.id);
    }
  }
  const po = kind !== 'regular';
  // 플레이오프에는 선발을 유지하고 기용 시간이 지정된 벤치 선수를 먼저 남긴다.
  const shorten = (t: NbaTeam) => !ctx.managers?.[t.id] || !!ctx.managers[t.id].live;
  const side = (t: NbaTeam, r?: Set<string>) => {
    const e = engineTeam(c, t, ctx, r);
    if (!po || !shorten(t)) return e;
    adjustSeries(c, e, PLAYOFF.bench);
    const minutes = e.tactics?.minutes;
    const bench = e.players.slice(5);
    if (minutes) bench.sort((a, b) => (minutes[b.id] ?? 0) - (minutes[a.id] ?? 0));
    return { ...e, players: [...e.players.slice(0, 5), ...bench].slice(0, PLAYOFF.bench) };
  };
  const mov = (id: string) => { const r = c.standings[id]; return r && r.w + r.l ? (r.pf - r.pa) / (r.w + r.l) : 0; };
  const edge = PLAYOFF.edge * clamp(mov(home) - mov(away), -PLAYOFF.edgeCap, PLAYOFF.edgeCap);
  const tuning = po ? { tiredEnergy: TUNING.tiredEnergy - PLAYOFF.tired, restedEnergy: TUNING.restedEnergy - PLAYOFF.rested, homeMake: TUNING.homeMake + edge } : undefined;
  const teams: [EngineTeam, EngineTeam] = [side(ht, hr), side(at, ar)];
  return { kind, home, away, teams, seed: rng.int(0, 2 ** 31 - 1), tuning };
}

// 경기를 치르고(given이 있으면 그 결과를 쓰고) 기록·컨디션·부상을 반영한다
function playGame(c: NbaCareer, rng: Rng, ctx: LeagueContext, home: string, away: string, kind: GameKind) {
  const ht = c.teams[home], at = c.teams[away];
  const given = ctx.played && ctx.played.home === home && ctx.played.away === away ? ctx.played.result : null;
  let g: GameResult;
  if (given) g = given;
  else {
    const s = setupGame(c, rng, ctx, home, away, kind);
    g = simulateGame(s.teams[0], s.teams[1], { seed: s.seed, tuning: s.tuning });
  }
  ctx.onGame?.(kind, home, away, g);
  const byId = new Map([...ht.players, ...at.players].map((p) => [p.id, p]));
  g.box.forEach((box, side) => {
    const team = side === 0 ? ht : at;
    recordStarts(team, box);
    for (const line of box.players) {
      const p = byId.get(line.id);
      if (!p) continue;
      if (kind === 'regular') addStats(p.stats, line);
      else {
        addStats((c.postStats ??= {})[p.id] ??= emptyStats(), line);
        if (kind === 'final') addStats((c.finalsStats ??= {})[p.id] ??= emptyStats(), line);
      }
      if (line.sec) {
        p.condition = Math.max(0, p.condition - BODY.gameCost * (line.sec / 2880) * (p.trait === 'ironman' ? 0.8 : 1));
        injure(rng, p, line.sec, team.training);
      }
    }
  });
  // 사람 감독의 구단: 기대와 견준 승패와 출전 시간으로 사기가 오르내린다 (people.ts)
  const human = humanOf(c, ctx);
  if (human === home || human === away) {
    const side = human === home ? 0 : 1, me = c.teams[human], them = c.teams[side === 0 ? away : home];
    const won = side === 0 ? g.score.home > g.score.away : g.score.away > g.score.home;
    if (kind === 'regular') for (const line of g.box[side].players) {
      const player = me.players.find(p => p.id === line.id);
      const pr = player?.minutesPromise;
      if (!player || !pr || pr.team !== me.id || pr.fulfilled != null) continue;
      pr.seconds += line.sec;
      if (++pr.games === 5) {
        pr.fulfilled = pr.seconds >= 5 * 12 * 60;
        addMorale(player, pr.fulfilled ? 6 : -14);
      }
    }
    moraleAfterGame(me, new Map(g.box[side].players.map((line) => [line.id, line.sec])), won, kind !== 'regular', winExpect(teamStrength(me) - teamStrength(them), side === 0));
  }
  return g;
}

// 화면에서 사람이 맡은 구단 (사기와 사건은 이 구단에만 생긴다). 없으면 null
const humanOf = (c: NbaCareer, ctx: LeagueContext) => (c.userTeamId && managerOf(ctx, c.userTeamId).live ? c.userTeamId : null);

// 우리 구단이 오늘 치를 경기 (playDay가 오늘 치르는 경기 가운데 하나). 없으면 null
export function userPairing(c: NbaCareer): { kind: GameKind; home: string; away: string } | null {
  const me = c.userTeamId;
  if (!me || c.finished) return null;
  const mine = (f: { home: string; away: string }) => f.home === me || f.away === me;
  if (c.phase === 'regular') {
    const f = c.schedule.find((x) => x.day === c.dayIndex && !x.score && mine(x));
    return f ? { kind: 'regular', home: f.home, away: f.away } : null;
  }
  if (c.phase !== 'playoffs' || !c.playoffs) return null;
  const po = c.playoffs;
  if (po.playIn?.some((f) => !f.score)) {
    const f = po.playIn.find((x) => !x.score && !x.home.startsWith('?') && !x.away.startsWith('?') && mine(x));
    return f ? { kind: 'playoff', home: f.home, away: f.away } : null;
  }
  const s = po.series.find((x) => x.round === po.round && !seriesOver(x) && (x.high === me || x.low === me));
  if (!s) return null;
  const { home, away } = nextGame(s);
  return { kind: po.round === 4 ? 'final' : 'playoff', home, away };
}

// 화면이 직접 지휘할 우리 구단의 오늘 경기. 리그가 치르는 경기와 같은 방식으로 꾸리되(쉬는 선수, 플레이오프 로테이션과 조정 계수),
// 난수는 하루의 난수(rngOf)를 건드리지 않고 오늘의 커리어 상태(시드, counter)에서 따로 뽑는다. 그래서 커리어를 다시 불러와도 같은 경기가 만들어져,
// 저장해 둔 조작(match/replay.ts)을 다시 넣어 이어 할 수 있다. 팀 이름은 중계 문구에 쓰이므로 구단 별칭으로 둔다.
// 경기가 끝나면 그 결과를 ctx.played에 담아 playDay를 부른다
export function liveGame(c: NbaCareer, ctx: LeagueContext): GameSetup | null {
  const pair = userPairing(c);
  if (!pair) return null;
  const rng = makeRng(Math.floor(unitHash(`live:${c.seed}:${c.counter}:${pair.home}:${pair.away}`) * 2 ** 32));
  const s = setupGame(c, rng, ctx, pair.home, pair.away, pair.kind);
  const nick = (id: string) => franchiseNick(franchise(id), c.season);
  return { ...s, teams: [{ ...s.teams[0], name: nick(pair.home) }, { ...s.teams[1], name: nick(pair.away) }] };
}

function record(c: NbaCareer, home: string, away: string, hs: number, as: number) {
  const h = c.standings[home], a = c.standings[away];
  const sameConf = alignmentOf(franchise(home), c.season).conference === alignmentOf(franchise(away), c.season).conference;
  const homeWon = hs > as;
  const [w, l] = homeWon ? [h, a] : [a, h];
  w.w++; l.l++;
  if (sameConf) { w.confW++; l.confL++; }
  if (homeWon) h.homeW++; else h.homeL++;
  h.pf += hs; h.pa += as; a.pf += as; a.pa += hs;
  w.streak = w.streak > 0 ? w.streak + 1 : 1;
  l.streak = l.streak < 0 ? l.streak - 1 : -1;
}

// human: 사람 감독의 구단 (경기가 없는 날이면 훈련 강도로 사기가 오르내린다)
function overnight(c: NbaCareer, played: Set<string>, human: string | null) {
  for (const team of Object.values(c.teams)) {
    const extra = played.has(team.id) ? 0 : BODY.offDay[team.training];
    if (team.id === human && !played.has(team.id)) moraleOffDay(team);
    for (const p of team.players) {
      p.condition = Math.min(100, p.condition + BODY.overnight + extra);
      if (p.injuredDays && !--p.injuredDays) delete p.absence;
    }
    moraleDrift(team.players);
  }
  for (const p of c.freeAgents) if (p.injuredDays && !--p.injuredDays) delete p.absence;
  moraleDrift(c.freeAgents);
}

// 하루를 진행한다. 정규 시즌이면 그날의 경기, 플레이오프면 진행 중인 시리즈마다 한 경기. 플레이오프가 끝나면 시즌을 넘긴다.
// 돌려주는 값: 오늘 치른 경기 수 (0이면 시즌이 넘어갔다)
export function playDay(c: NbaCareer, ctx: LeagueContext = {}) {
  if (c.finished) return 0;
  if (c.jobs) { takeJob(c, ctx, c.jobs.offers[0] ?? null); return 1; } // 해임된 뒤 고르지 않고 넘기면 첫 제안을 받는다
  if (c.phase === 'draft') { draftChoose(c, ctx, null); return 1; } // 화면의 감독 차례에 그냥 하루를 넘기면 AI의 눈으로 대신 고른다
  if (c.phase === 'market') { closeMarket(c, ctx, !c.market?.offers.length); return 1; } // FA 시장에서 그냥 넘기면 낸 제안으로 (없으면 프런트에 맡겨) 시장을 마친다
  if (c.event) resolveEvent(c, safeChoice(c.event.key)); // 고르지 않은 사건은 무난한 쪽으로 (화면은 고르기 전에 넘기지 않는다)
  const rng = rngOf(c);
  const human = humanOf(c, ctx);
  const played = new Set<string>();
  if (c.phase === 'regular') {
    const today = c.schedule.filter((f) => f.day === c.dayIndex && !f.score);
    for (const f of today) {
      const g = playGame(c, rng, ctx, f.home, f.away, 'regular');
      f.score = [g.score.home, g.score.away];
      record(c, f.home, f.away, g.score.home, g.score.away);
      played.add(f.home); played.add(f.away);
    }
    if (human) for (const p of c.teams[human].players) practice(p, c.teams[human]);
    c.dayIndex++;
    if (!c.schedule.some((f) => !f.score)) startPlayoffs(c, rng);
    overnight(c, played, human);
    if (c.dayIndex % 20 === 0) for (const team of Object.values(c.teams)) coachTactics(team, seasonRules(c.season));
    // 트레이드 창: 정규 시즌의 35%(시즌 중)와 60%(마감)가 지난 날 밤
    if (c.phase === 'regular') {
      const last = c.schedule.reduce((m, f) => Math.max(m, f.day), 0);
      for (const w of ['midseason', 'deadline'] as const) if (c.dayIndex === Math.round(last * TRADE.windowAt[w])) runTrades(c, ctx, rng, w);
    }
    fillInjured(c, ctx);
    if (human) keepPromise(c); // 트레이드를 요구한 선수와의 약속: 떠났으면 지켰고, 마감이 지나도 남았으면 어겼다
    if (human && c.phase === 'regular') c.event = rollEvent(c) ?? undefined; // 다음 날 아침 감독에게 올 사건
    if (human) { tendOffers(c, ctx); if (tradeOpen(c)) rollOffers(c, ctx); } // 다음 날 아침 감독에게 올 트레이드 제안
    return today.length;
  }
  if (c.phase === 'playoffs') {
    const po = c.playoffs!;
    let games = 0;
    if (po.playIn?.some((f) => !f.score)) {
      for (const f of po.playIn.filter((x) => !x.score && !x.home.startsWith('?') && !x.away.startsWith('?'))) {
        const g = playGame(c, rng, ctx, f.home, f.away, 'playoff');
        f.score = [g.score.home, g.score.away];
        played.add(f.home); played.add(f.away); games++;
      }
      resolvePlayIn(c);
    } else {
      for (const s of po.series.filter((x) => x.round === po.round && !seriesOver(x))) {
        const { home, away } = nextGame(s);
        const g = playGame(c, rng, ctx, home, away, po.round === 4 ? 'final' : 'playoff');
        reviewSeries(s, g.box);
        const highWon = (g.score.home > g.score.away) === (home === s.high);
        s.wins[highWon ? 0 : 1]++;
        played.add(home); played.add(away); games++;
      }
      const round = po.series.filter((x) => x.round === po.round);
      if (round.every(seriesOver)) {
        if (po.round === 4) {
          po.champion = seriesWinner(round[0])!;
          overnight(c, played, human);
          endSeason(c, ctx);
          return games || 1;
        }
        po.round++;
        po.series.push(...nextRound(round, po.round, (a, b) => winPct(c.standings[a]) > winPct(c.standings[b]) || (winPct(c.standings[a]) === winPct(c.standings[b]) && (po.seeds[a] ?? 9) <= (po.seeds[b] ?? 9))));
      }
      // 플레이오프 시리즈는 경기 사이에 하루를 쉰다 (실제로도 대개 이틀에 한 경기다). 매일 치르면 오래 뛰는 주축의 컨디션이
      // 시리즈 내내 떨어져(종합 상위 3명 98 → 87) 강팀의 우위가 줄고 이변이 잦았다
      overnight(c, played, human);
      played.clear();
    }
    overnight(c, played, human);
    return games || 1;
  }
  return 0;
}

// ---------- 트레이드 ----------

// 트레이드 창 하나를 돌리고, 시즌 중이면 거래한 구단의 로스터를 채우고 전술을 다시 짠다
// 시대가 이를수록 AI 구단은 리그의 스타(종합 상위 MOVEMENT.stars명)를 트레이드 시장에 내놓지 않는다: 1 - movement의 확률로 그 시즌 내내 묶는다.
// 창마다 따로 뽑으면 세 창(오프시즌·시즌 중·마감) 가운데 한 번은 풀려 묶는 확률이 0.85여도 한 시즌에 0.61밖에 되지 않는다
function heldStars(c: NbaCareer, ctx: LeagueContext): Set<string> {
  const held = new Set<string>();
  const keepStar = 1 - movement(c.season);
  if (keepStar > 0) {
    const stars = Object.values(c.teams).filter((t) => !ctx.managers?.[t.id]).flatMap((t) => t.players).sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, MOVEMENT.stars);
    for (const p of stars) if (unitHash(`${p.id}:${c.season}`) < keepStar) held.add(p.id);
  }
  return held;
}

function runTrades(c: NbaCareer, ctx: LeagueContext, rng: Rng, window: TradeWindow, blocked?: Set<string>): TradeRecord[] {
  const held = new Set([...(blocked ?? []), ...heldStars(c, ctx)]);
  const cut = (team: NbaTeam, p: NbaPlayer) => { waive(c, team, p); if (window === 'offseason') moved(c, 'cut', p, { from: team.id }); };
  const made = tradeWindow(c, rng, (id) => managerOf(ctx, id), window, { blocked: held, waive: cut, log: ctx.log });
  if (c.phase === 'regular') {
    const rules = seasonRules(c.season);
    for (const id of new Set(made.flatMap((r) => r.teams))) {
      const team = c.teams[id];
      while (team.players.length < rules.rosterMin) if (!signBest(c, team, ctx, PAY.min)) team.players.push(filler(c, rng, team.id));
      coachTactics(team, rules);
    }
  }
  return made;
}

// 로스터에서 내보낸다 (FA 시장으로). 시즌 중이면 그때까지의 기록을 커리어 한 줄로 넘긴다
function waive(c: NbaCareer, team: NbaTeam, p: NbaPlayer) {
  team.players.splice(team.players.indexOf(p), 1);
  if (c.phase === 'regular' && p.stats.gp) closeSeason(p, c.season, team.id);
  p.contract = { salary: askOf(p), years: 0 };
  c.freeAgents.push(p);
}

// ---------- 화면의 트레이드 ----------
// 감독이 화면에서 내는 제안 (docs/NBA_PLAN.md 10.2절). 규칙(legal)과 상대의 판단(judge)은 AI끼리의 트레이드와 같다. 상대가 받지 않으면 역제안을 낸다.
// 열리는 때: 새 시즌 개막 전(드래프트·자유계약 시장·AI의 오프시즌 트레이드가 끝난 뒤)부터 트레이드 마감 전까지. 마감은 정규 시즌의 60%가 지난 날 밤(AI의 마감 창)이다.
// 묶인 선수: AI 구단이 이번 시즌 내놓지 않는 스타(heldStars), 이번 오프시즌에 자유계약으로 들어온 선수(시즌 중 창이 열리는 날까지. 실제 NBA의 12월 15일 규칙)

const lastDay = (c: NbaCareer) => c.schedule.reduce((m, f) => Math.max(m, f.day), 0);
// AI의 시즌 중·마감 창이 열리는 날 (그 전날 경기가 끝난 밤)
export const tradeDay = (c: NbaCareer, w: 'midseason' | 'deadline') => Math.round(lastDay(c) * TRADE.windowAt[w]);
export const tradeOpen = (c: NbaCareer) => !c.finished && c.phase === 'regular' && c.dayIndex < tradeDay(c, 'deadline');

// 화면의 제안: 상대 구단과 양쪽이 보내는 선수 id·지명권
export interface TradeOffer { partner: string; give: string[]; get: string[]; givePicks: string[]; getPicks: string[] }
export type Held = { why: 'star' } | { why: 'signed' | 'traded'; until: number };
// 오늘의 트레이드 시장: 구단마다의 운영 상태와 눈, 보낼 수 없는 선수
export interface TradeDesk { window: TradeWindow; modes: Record<string, TeamMode>; views: Record<string, TradeView>; held: Map<string, Held> }
export function tradeDesk(c: NbaCareer, ctx: LeagueContext): TradeDesk {
  const window: TradeWindow = c.dayIndex === 0 ? 'offseason' : 'midseason';
  const market = makeMarket(c, window, window === 'offseason' ? 1 : Math.max(0.05, 1 - c.dayIndex / Math.max(1, lastDay(c))));
  const modes: Record<string, TeamMode> = {}, views: Record<string, TradeView> = {};
  for (const t of Object.values(c.teams)) { modes[t.id] = teamMode(c, t); views[t.id] = aiTradeView(market, modes[t.id]); }
  const held = new Map<string, Held>();
  for (const id of heldStars(c, ctx)) held.set(id, { why: 'star' });
  const mid = tradeDay(c, 'midseason'), deadline = tradeDay(c, 'deadline');
  if (c.offseason?.season === c.season && c.dayIndex < mid) {
    for (const m of c.offseason.moves) if (m.kind === 'sign') held.set(m.id, { why: 'signed', until: mid });
  }
  // 감독이 트레이드로 받은 선수는 같은 창(개막 전~시즌 35%, 그 뒤~마감)에 다시 보낼 수 없다. AI의 '같은 창에서 받은 선수'와 같다
  const me = c.userTeamId;
  for (const t of c.trades ?? []) {
    if (t.season !== c.season || t.day === undefined || !me || !t.teams.includes(me)) continue;
    const until = t.day < mid ? mid : deadline;
    if (c.dayIndex >= until) continue;
    for (const id of t.players[t.teams[0] === me ? 1 : 0]) if (!held.has(id)) held.set(id, { why: 'traded', until });
  }
  return { window, modes, views, held };
}

// 상대의 답. rule: 어긋난 규칙과 걸린 쪽(0 우리, 1 상대). lean: 상대 눈으로 받는 가치 / (주는 가치 × 1.05 + 최소 이득), 1 이상이면 받는다.
// crowd: 이 거래로 상대가 보는 볼 점유 넘침의 값의 변화를 lean과 같은 눈금으로 (0.1이면 받는 데 필요한 값의 10%만큼 넘침 때문에 덜 본다. 음수는 넘침이 줄어 반긴다).
// waived: 로스터가 넘쳐 내보낼 선수 (우리, 상대). counter: 상대가 받지 않을 때 받을 만하게 고친 제안 (없으면 null)
// standing: 상대가 먼저 낸, 아직 기다리는 제안과 똑같은 제안이면 그 제안 (상대는 자기가 낸 조건이면 OFFER.honor로 받는다)
export interface TradeAnswer { deal: Deal; rule: { why: string; side: 0 | 1 } | null; accept: boolean; lean: number; crowd: number; waived: [NbaPlayer[], NbaPlayer[]]; counter: TradeOffer | null; standing: IncomingOffer | null }

function dealOf(c: NbaCareer, offer: TradeOffer): Deal | null {
  const me = c.teams[c.userTeamId!], them = c.teams[offer.partner];
  if (!me || !them || me === them) return null;
  // 그 구단에 없는 선수가 들었으면(다른 트레이드로 이미 떠났다) 제안이 성립하지 않는다. 화면은 떠난 선수를 빼고 묻는다
  const find = (t: NbaTeam, ids: string[]) => ids.map((id) => t.players.find((p) => p.id === id));
  const give = find(me, offer.give), get = find(them, offer.get);
  if (give.some((p) => !p) || get.some((p) => !p)) return null;
  return { teams: [me, them], players: [give as NbaPlayer[], get as NbaPlayer[]], picks: [[...offer.givePicks], [...offer.getPicks]] };
}
const offerOf = (deal: Deal): TradeOffer => ({
  partner: deal.teams[1].id, give: deal.players[0].map((p) => p.id), get: deal.players[1].map((p) => p.id), givePicks: [...deal.picks[0]], getPicks: [...deal.picks[1]],
});

export function answerTrade(c: NbaCareer, desk: TradeDesk, offer: TradeOffer): TradeAnswer | null {
  const deal = dealOf(c, offer);
  if (!deal) return null;
  const [me, them] = deal.teams;
  const views: [TradeView, TradeView] = [desk.views[me.id], desk.views[them.id]];
  const opts: LegalOpts = { aiTax: [null, TRADE.tax[desk.modes[them.id]]], blocked: new Set(desk.held.keys()) };
  const j = judge(c, deal, 1, views[1]);
  const standing = standingOffer(c, offer);
  const accept = standing ? honors(j) : accepts(j);
  const rule = ruleBreak(c, deal, opts);
  // 역제안: 상대가 받지 않거나 규칙에 어긋날 때 (우리가 보낼 것을 비워 두고 '이 선수에 무엇을 원하는지' 물어도 된다)
  const spare = { players: me.players.filter((p) => !deal.players[0].includes(p)), picks: picksOf(c, me.id).filter((k) => !deal.picks[0].includes(k)) };
  const counter = accept && !rule ? null : counterOffer(c, deal, views, opts, spare);
  return {
    deal, rule, accept, lean: j.received / Math.max(1e-6, j.given * TRADE.margin + j.need), crowd: crowdChange(c, deal, 1, views[1]) / Math.max(1e-6, j.given * TRADE.margin + j.need),
    waived: [judge(c, deal, 0, views[0]).waived, j.waived], counter: counter && offerOf(counter), standing,
  };
}

// 상대가 받은 제안을 실행한다. 받지 않거나 규칙에 어긋나면 하지 않는다(null). 넘친 로스터는 가치가 낮은 선수부터 내보내고, 모자라면 자유계약 선수로 채운다
export function makeTrade(c: NbaCareer, ctx: LeagueContext, offer: TradeOffer): TradeRecord | null {
  if (!tradeOpen(c)) return null;
  const desk = tradeDesk(c, ctx);
  const a = answerTrade(c, desk, offer);
  if (a?.standing && (a.rule || !a.accept)) a.standing.status = a.rule ? 'void' : 'withdrawn'; // 상대가 낸 제안인데 이제는 할 수 없다
  if (!a || a.rule || !a.accept) return null;
  if (a.standing) a.standing.status = 'accepted';
  const log = desk.window === 'offseason' && c.offseason?.season === c.season; // 개막 전의 트레이드는 오프시즌 기록에도 적는다
  const cut = (team: NbaTeam, p: NbaPlayer) => { waive(c, team, p); if (log) moved(c, 'cut', p, { from: team.id }); };
  const rec = executeTrade(c, a.deal, desk.window, [desk.views[a.deal.teams[0].id], desk.views[a.deal.teams[1].id]], cut);
  const rules = seasonRules(c.season);
  for (const team of a.deal.teams) {
    while (team.players.length < rules.rosterMin) {
      let p = signBest(c, team, ctx, PAY.min);
      if (!p) { p = filler(c, rngOf(c), team.id); team.players.push(p); }
      const from = lastTeamOf(p);
      if (log) moved(c, 'sign', p, { ...(from ? { from } : {}), to: team.id, contract: { ...p.contract } });
    }
    coachTactics(team, rules);
  }
  return rec;
}

// ---------- AI 구단이 먼저 내는 제안 ----------
// 트레이드가 열린 날 밤에 가끔, AI 구단 하나가 감독에게 제안한다 (다음 날 아침 받은 소식으로 온다). AI끼리의 트레이드와 같은 길(findDeal)로 찾는다:
// 제안하는 AI는 자기 눈으로 손해가 아니고(TRADE.propose), 우리 쪽은 우리 구단과 같은 운영 상태의 AI라면 받을 만하다(TRADE.margin).
// 그래서 제안은 'AI의 눈으로 공정한' 거래다. 실제로 좋은지는 감독이 판단한다 (AI는 선수의 앞날을 경력만큼만 안다).
// 사건처럼 리그의 난수 흐름과 따로 시드·시즌·날로 뽑아, 제안을 받지 않으면 리그는 제안이 없을 때와 같다.
// 제안은 며칠 기다리고(OFFER.life, 마감 날을 넘지 않는다), 밤마다 다시 재 본다: 선수가 떠났거나 규칙에 걸리면 성립하지 않고,
// 그사이 부상·이적으로 상대의 손익이 OFFER.honor 아래로 떨어지면 거둬들인다. 받아들이는 것은 화면의 제안과 같다(makeTrade).
export const OFFER = {
  chance: 0.12, // 트레이드가 열린 날 밤마다 제안을 찾아볼 확률 (한 시즌 일곱 건 안팎. 캡을 크게 넘긴 구단은 연봉 맞추기 때문에 적다)
  rush: { days: 10, mult: 2.5 }, // 마감 전 열흘은 더 잦다
  preseason: 0.8, // 개막 전(0일)에 제안이 올 확률
  tries: 10, // 한 번에 찾아보는 구단 수. 상대 하나와 맞는 거래가 있는 것은 17%쯤이라, 열 곳을 보면 85%쯤 찾는다 (findDeal 한 번에 2ms)
  appetite: { contend: 1, middle: 0.5, rebuild: 1 } as Record<TeamMode, number>, // 운영 상태별로 나서는 정도 (AI 창의 shop과 같은 결)
  life: 3, // 답할 수 있는 날 수 (오는 날 포함)
  cooldown: 14, // 같은 구단이 다시 제안하기까지의 날
  maxOpen: 3, // 한꺼번에 기다리는 제안의 수
  honor: 0.95, // 상대가 낸 조건 그대로면: 받는 가치 ≥ 주는 가치 × honor (최소 이득 없이)
};
const honors = (j: Judgement) => j.received >= j.given * OFFER.honor;
const offerRng = (c: NbaCareer) => makeRng(Math.floor(unitHash(`offer:${c.seed}:${c.season}:${c.dayIndex}`) * 2 ** 32));
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
// 화면의 제안이 상대가 먼저 낸, 아직 기다리는 제안과 같은가
function standingOffer(c: NbaCareer, offer: TradeOffer): IncomingOffer | null {
  return (c.offers ?? []).find((o) => o.status === 'open' && o.partner === offer.partner && c.dayIndex <= o.until
    && sameIds(o.give, offer.give) && sameIds(o.get, offer.get) && sameIds(o.givePicks, offer.givePicks) && sameIds(o.getPicks, offer.getPicks)) ?? null;
}
export const offerTerms = (o: IncomingOffer): TradeOffer => ({ partner: o.partner, give: [...o.give], get: [...o.get], givePicks: [...o.givePicks], getPicks: [...o.getPicks] });

function rollOffers(c: NbaCareer, ctx: LeagueContext) {
  const me = c.userTeamId;
  if (!me || !tradeOpen(c)) return;
  const offers = c.offers ?? [];
  if (offers.filter((o) => o.status === 'open').length >= OFFER.maxOpen) return;
  const rng = offerRng(c);
  const lastDay = tradeDay(c, 'deadline') - 1; // 마감 날
  const chance = c.dayIndex === 0 ? OFFER.preseason : OFFER.chance * (lastDay - c.dayIndex < OFFER.rush.days ? OFFER.rush.mult : 1);
  if (!rng.chance(chance)) return;
  const desk = tradeDesk(c, ctx);
  const recent = new Set(offers.filter((o) => c.dayIndex - o.day < OFFER.cooldown).map((o) => o.partner));
  const mine = desk.modes[me];
  // 상대: 운영 상태가 반대인 구단(우승권 ↔ 재건)과 나서는 구단을 먼저
  const fit = (m: TeamMode) => ((m === 'contend' && mine === 'rebuild') || (m === 'rebuild' && mine === 'contend') ? 1 : 0);
  const order = Object.keys(c.teams).filter((id) => id !== me && !recent.has(id))
    .map((id) => ({ id, r: rng.next() * (OFFER.appetite[desk.modes[id]] + fit(desk.modes[id])) })).sort((x, y) => y.r - x.r).slice(0, OFFER.tries);
  const blocked = new Set(desk.held.keys());
  const us: Side = { team: c.teams[me], view: desk.views[me], margin: TRADE.margin, tax: null };
  for (const { id } of order) {
    const mode = desk.modes[id];
    const deal = findDeal(c, { team: c.teams[id], view: desk.views[id], margin: TRADE.propose, tax: TRADE.tax[mode] }, us, blocked, rng);
    if (!deal) continue;
    const give = deal.players[1].map((p) => p.id), get = deal.players[0].map((p) => p.id);
    if (offers.some((o) => o.partner === id && sameIds(o.give, give) && sameIds(o.get, get))) continue; // 이번 시즌에 낸 것과 같은 선수끼리의 제안은 다시 내지 않는다
    (c.offers ??= []).push({
      id: (offers.at(-1)?.id ?? 0) + 1, partner: id, give, get, givePicks: [...deal.picks[1]], getPicks: [...deal.picks[0]],
      day: c.dayIndex, until: Math.min(lastDay, c.dayIndex + OFFER.life - 1), mode, status: 'open',
    });
    return;
  }
}

// 기다리는 제안을 밤마다 돌본다: 기한이 지났거나 마감이면 끝, 선수가 떠났거나 규칙에 걸리면 성립하지 않음, 상대의 손익이 떨어졌으면 거둬들임
function tendOffers(c: NbaCareer, ctx: LeagueContext) {
  const open = (c.offers ?? []).filter((o) => o.status === 'open');
  if (!open.length) return;
  let desk: TradeDesk | null = null;
  for (const o of open) {
    if (!tradeOpen(c) || c.dayIndex > o.until) { o.status = 'expired'; continue; }
    desk ??= tradeDesk(c, ctx);
    const a = answerTrade(c, desk, offerTerms(o));
    if (!a || a.rule) o.status = 'void';
    else if (!a.accept) o.status = 'withdrawn';
  }
}

// 감독이 제안을 거절한다
export function declineOffer(c: NbaCareer, id: number): boolean {
  const o = c.offers?.find((x) => x.id === id && x.status === 'open');
  if (!o) return false;
  o.status = 'declined';
  return true;
}

// 부상자가 많아 뛸 선수가 모자라면 자유계약 선수를 최저 연봉으로 데려온다
function fillInjured(c: NbaCareer, ctx: LeagueContext) {
  const rules = seasonRules(c.season);
  for (const team of Object.values(c.teams)) {
    while (team.players.filter((p) => !p.injuredDays).length < 9 && team.players.length < rules.rosterMax) {
      if (!signBest(c, team, ctx, PAY.min)) break;
    }
  }
}

// ---------- 플레이오프 ----------

function startPlayoffs(c: NbaCareer, rng: Rng) {
  const rules = seasonRules(c.season);
  const clubs = clubsOf(c.season);
  const tie = shuffleTie(rng, clubs.map((x) => x.id));
  const seeds = {} as Record<Conference, string[]>;
  const order: Record<string, number> = {};
  for (const conf of ['east', 'west'] as Conference[]) {
    seeds[conf] = seedConference(clubs, conf, c.standings, tie, rules).map((x) => x.id);
    seeds[conf].forEach((id, i) => { order[id] = i + 1; });
  }
  c.phase = 'playoffs';
  c.playoffs = { series: [], round: 1, seeds: order };
  c.postStats = {};
  c.finalsStats = {};
  if (rules.playIn) {
    c.playoffs.playIn = [];
    for (const conf of ['east', 'west'] as Conference[]) {
      const s = seeds[conf];
      c.playoffs.playIn.push(
        { day: 0, home: s[6], away: s[7], playIn: `${conf}-78` },
        { day: 0, home: s[8], away: s[9], playIn: `${conf}-910` },
        { day: 1, home: `?${conf}-78-loser`, away: `?${conf}-910-winner`, playIn: `${conf}-8` },
      );
    }
    (c.playoffs as { conferenceSeeds?: Record<Conference, string[]> }).conferenceSeeds = seeds;
    return;
  }
  c.playoffs.series = firstRound(seeds, rules);
}

function resolvePlayIn(c: NbaCareer) {
  const po = c.playoffs!;
  const games = po.playIn!;
  const seeds = (po as { conferenceSeeds?: Record<Conference, string[]> }).conferenceSeeds!;
  const res = (tag: string) => games.find((g) => g.playIn === tag)!;
  const winner = (g: typeof games[number]) => (g.score![0] > g.score![1] ? g.home : g.away);
  const loser = (g: typeof games[number]) => (g.score![0] > g.score![1] ? g.away : g.home);
  for (const conf of ['east', 'west'] as Conference[]) {
    const a = res(`${conf}-78`), b = res(`${conf}-910`), last = res(`${conf}-8`);
    if (a.score && b.score && last.home.startsWith('?')) { last.home = loser(a); last.away = winner(b); }
  }
  if (games.some((g) => !g.score)) return;
  for (const conf of ['east', 'west'] as Conference[]) {
    const seven = winner(res(`${conf}-78`)), eight = winner(res(`${conf}-8`));
    seeds[conf] = [...seeds[conf].slice(0, 6), seven, eight];
    po.seeds[seven] = 7; po.seeds[eight] = 8;
  }
  po.series = firstRound(seeds, seasonRules(c.season));
}

// ---------- 시즌 결산 ----------

const nameOf = (c: NbaCareer, id: string) => {
  for (const t of Object.values(c.teams)) { const p = t.players.find((x) => x.id === id); if (p) return p.name; }
  return c.freeAgents.find((x) => x.id === id)?.name ?? id;
};
const honor = (p: NbaPlayer | undefined, text: string) => { if (p) (p.honors ??= []).push(text); };
const findPlayer = (c: NbaCareer, id: string | undefined) => {
  if (!id) return undefined;
  for (const t of Object.values(c.teams)) { const p = t.players.find((x) => x.id === id); if (p) return p; }
  return undefined;
};

function endSeason(c: NbaCareer, ctx: LeagueContext) {
  const rng = rngOf(c);
  const po = c.playoffs!;
  const season = c.season;
  const champion = po.champion!;
  const finals = po.series.find((s) => s.round === 4)!;
  const runnerUp = seriesLoser(finals)!;
  // 상
  const candidates = Object.values(c.teams).flatMap((t) => t.players.map((p) => ({ p, teamId: t.id })));
  const awards = seasonAwards(candidates, c.standings);
  const fin = c.finalsStats ?? {};
  const champs = c.teams[champion].players;
  const fmvp = champs.reduce<NbaPlayer | undefined>((b, p) => (!fin[p.id] ? b : !b || gameScore(fin[p.id]) > gameScore(fin[b.id]) ? p : b), undefined);
  awards.finalsMvp = fmvp?.id;
  honor(findPlayer(c, awards.mvp), `${season + 1} ${HONOR.mvp}`);
  honor(findPlayer(c, awards.roy), `${season + 1} ${HONOR.roy}`);
  honor(findPlayer(c, awards.dpoy), `${season + 1} ${HONOR.dpoy}`);
  honor(fmvp, `${season + 1} ${HONOR.finalsMvp}`);
  awards.allNba.forEach((team, i) => team.forEach((id) => honor(findPlayer(c, id), `${season + 1} ${HONOR.allNba[i]}`)));
  for (const k of ['pts', 'reb', 'ast'] as const) honor(findPlayer(c, awards.leaders[k].id), `${season + 1} ${HONOR[k]}`);
  for (const p of champs) if (p.stats.gp || c.postStats?.[p.id]?.gp) honor(p, `${season + 1} ${HONOR.title}`);
  c.titles[champion] = (c.titles[champion] ?? 0) + 1;
  const ids = [awards.mvp, awards.roy, awards.dpoy, awards.finalsMvp, ...awards.allNba.flat(), ...Object.values(awards.leaders).map((x) => x.id)].filter((x): x is string => !!x);
  const summary: SeasonSummary = {
    season, champion, runnerUp,
    finals: finals.high === champion ? [finals.wins[0], finals.wins[1]] : [finals.wins[1], finals.wins[0]],
    standings: clubsOf(season).map((x) => ({ teamId: x.id, wins: c.standings[x.id].w, losses: c.standings[x.id].l, playoff: inBracket(c, x.id), conference: x.conference, seed: po.seeds[x.id], round: roundReached(c, x.id) })),
    awards, names: Object.fromEntries(ids.map((id) => [id, nameOf(c, id)])),
  };
  c.history.push(summary);
  const review = reviewSeason(c, summary); // 구단주의 평가 (owner.ts)

  // 시대 양상의 보정: 이번 시즌 이 세계의 기록을 실제 역사와 견준다
  c.era = learnEra(c.era, season, leagueShape(Object.values(c.teams).flatMap((t) => t.players.map((p) => p.stats))));

  // 기록 넘기기, 성장·하락, 나이
  const po2 = c.postStats ?? {};
  for (const team of Object.values(c.teams)) {
    for (const p of team.players) {
      const minutes = p.stats.sec / 60;
      closeSeason(p, season, team.id, po2[p.id]);
      const track = team.id === c.userTeamId;
      const before = track ? ovrOf(p) : 0;
      const prior = p.ratings;
      develop(rng, p, { minutes, intensity: team.training, staff: team.staff, extra: p.extraDev });
      const developed = p.ratings;
      const days = Object.values(p.practice ?? {}).reduce((sum, d) => sum + d, 0);
      applyPractice(p, minutes);
      if (track) {
        const detail = (Object.keys(prior) as (keyof typeof prior)[]).flatMap(k => {
          const delta = (p.ratings[k] ?? 0) - (prior[k] ?? 0);
          return delta ? [{ key: k, delta }] : [];
        });
        const after = ovrOf(p);
        p.lastProgress = { season, before, after, detail };
        recordGrowth(summary, team, p, before, after, minutes, developed, days);
      }
      ageUp(p); p.exp++;
    }
    for (const p of team.stash) { develop(rng, p, { minutes: 1500, intensity: 'normal', staff: 1 }); ageUp(p); }
  }
  for (const p of c.freeAgents) { develop(rng, p, { minutes: 0, intensity: 'normal', staff: 1, extra: p.extraDev }); ageUp(p); }
  // 사기와 결정의 몫은 시즌마다 새로 (people.ts). 감독이 쉬게 한 결장도 여기서 끝난다
  delete c.event; delete c.offers; delete c.promise;
  for (const p of [...Object.values(c.teams).flatMap((t) => t.players), ...c.freeAgents]) {
    delete p.morale; delete p.extraDev; delete p.practice;
    if (p.absence) { p.injuredDays = 0; delete p.absence; }
  }
  delete c.postStats; delete c.finalsStats;

  // 실제 역사 구간의 마지막 시즌: 결산에서 멈춘다. 감독이 이어서 하면(continueCareer) 여기서 멈추지 않는다
  if (season >= c.lastSeason && !c.endless) { c.finished = true; c.phase = 'offseason'; return; }
  // 해임: 다른 구단의 제안을 고를 때까지 오프시즌을 열지 않는다 (고른 구단의 감독으로 드래프트부터 한다)
  if (review?.fired) { c.jobs = { season, from: review.team, offers: jobOffers(c, review.team) }; c.phase = 'offseason'; return; }
  offseason(c, ctx, rng, summary);
}

// 해임된 감독이 제안 가운데 한 구단을 맡거나(teamId) 감독 생활을 끝낸다(null). 맡으면 그 구단의 감독으로 오프시즌을 연다.
// ctx의 감독(화면이나 확인 스크립트의 것)은 옛 구단에서 새 구단으로 옮긴다. 옛 구단은 그때부터 AI가 맡는다
export function takeJob(c: NbaCareer, ctx: LeagueContext, teamId: string | null) {
  const jobs = c.jobs;
  if (!jobs || (teamId && !jobs.offers.includes(teamId))) return false;
  delete c.jobs;
  if (!teamId) { c.finished = true; c.ended = 'quit'; return true; }
  const old = c.teams[jobs.from];
  if (old) {
    delete old.ownTactics;
    delete old.lineup;
    for (const p of old.players) {
      delete p.plan;
      delete p.minutesPromise;
      delete p.lateWarning;
    }
  }
  const managers = { ...ctx.managers };
  const m = managers[jobs.from] ?? managers[teamId];
  delete managers[jobs.from];
  if (m) managers[teamId] = m;
  c.userTeamId = teamId;
  c.trust = OWNER.start;
  offseason(c, { ...ctx, managers }, rngOf(c), c.history[c.history.length - 1]);
  return true;
}

// 결산에서 멈춘 게임을 이어서 한다 (계획서 16절 3번). 멈출 때 건너뛴 오프시즌을 연다: 2027년 드래프트부터는 이 세계가 만든 선수가 나온다 (pool.ts).
// 마지막 시즌의 평가에서 해임되었으면 다른 구단의 제안부터. 해임된 뒤 감독 생활을 끝냈으면(ended) 이어서 할 수 없다
export function continueCareer(c: NbaCareer, ctx: LeagueContext = {}) {
  if (!c.finished || c.ended || c.endless) return false;
  delete c.finished;
  c.endless = true;
  const review = c.reviews?.at(-1);
  if (review?.season === c.season && review.fired) { c.jobs = { season: c.season, from: review.team, offers: jobOffers(c, review.team) }; return true; }
  offseason(c, ctx, rngOf(c), c.history.at(-1)!);
  return true;
}

// 리그 합계에서 포제션(Basketball-Reference pace 식, 48분당), 3점 시도 비율, 3점 성공률
// 경기의 70% 넘게 뛴 선수 가운데 출전 시간 상위 30명의 평균(분). 경기 수는 가장 많이 뛴 선수로 본다. 그런 선수가 30명이 안 되면(경기 수가 없는 기록) 재지 않는다
function top30(lines: StatTotals[]) {
  const games = Math.min(GAMES, Math.max(0, ...lines.map((x) => x.gp ?? 0)));
  const q = lines.filter((x) => games > 0 && (x.gp ?? 0) >= 0.7 * games).map((x) => x.sec / 60 / x.gp).sort((a, b) => b - a);
  return q.length >= 30 ? q.slice(0, 30).reduce((s, x) => s + x, 0) / 30 : undefined;
}
// 시대 양상을 재는 리그 기록 (rules.ts learnEra). 가로채기·어시스트·블록이 없는 기록(실제 시즌의 일부 열)은 그것들을 재지 않는다
export function leagueShape(lines: StatTotals[]) {
  const t = lines.reduce((s, x) => ({ fga: s.fga + x.fga, fgm: s.fgm + x.fgm, fta: s.fta + x.fta, orb: s.orb + x.orb, drb: s.drb + x.drb, tov: s.tov + x.tov, tpa: s.tpa + x.tpa, tpm: s.tpm + x.tpm, pts: s.pts + x.pts, sec: s.sec + x.sec, stl: s.stl + (x.stl ?? 0), ast: s.ast + (x.ast ?? 0), blk: s.blk + (x.blk ?? 0) }), { fga: 0, fgm: 0, fta: 0, orb: 0, drb: 0, tov: 0, tpa: 0, tpm: 0, pts: 0, sec: 0, stl: 0, ast: 0, blk: 0 });
  const teamGames = Math.max(1, t.sec / (5 * 2880));
  const pace = (t.fga + 0.4 * t.fta - 1.07 * (t.orb / Math.max(1, t.orb + t.drb)) * (t.fga - t.fgm) + t.tov) / teamGames;
  return {
    pace, threeRate: t.tpa / Math.max(1, t.fga), threePct: t.tpm / Math.max(1, t.tpa), twoPct: (t.fgm - t.tpm) / Math.max(1, t.fga - t.tpa), pts: t.pts / teamGames,
    tovRate: t.tov / Math.max(1, pace * teamGames), stlShare: t.tov ? t.stl / t.tov : undefined, astShare: t.ast ? t.ast / Math.max(1, t.fgm) : undefined,
    top30: top30(lines),
    ftRate: t.fta / Math.max(1, t.fga), orbShare: t.orb / Math.max(1, t.orb + t.drb), blkRate: t.blk ? t.blk / Math.max(1, t.fga - t.tpa) : undefined,
  };
}

// 플레이오프에서 오른 라운드 (1~4, 우승 5). 못 나갔으면 undefined
function roundReached(c: NbaCareer, id: string) {
  const po = c.playoffs!;
  if (po.champion === id) return 5;
  const rounds = po.series.filter((s) => s.high === id || s.low === id).map((s) => s.round);
  return rounds.length ? Math.max(...rounds) : undefined;
}
const inBracket = (c: NbaCareer, id: string) => c.playoffs!.series.some((s) => s.round === 1 && (s.high === id || s.low === id));

// ---------- 오프시즌 ----------

// 오프시즌 기록(c.offseason)에 한 줄. 난수를 쓰지 않으므로 리그의 흐름은 그대로다
function moved(c: NbaCareer, kind: MoveKind, p: NbaPlayer, more: Partial<Move> = {}) {
  c.offseason?.moves.push({ kind, id: p.id, name: p.name, ...(p.en ? { en: p.en } : {}), pos: p.pos, age: p.age, ovr: ovrOf(p), exp: p.exp, ...more });
}
// 이 선수가 마지막으로 뛴 구단 (자유계약 선수가 어디서 왔는지)
const lastTeamOf = (p: NbaPlayer) => p.career.at(-1)?.teamId;

function retire(c: NbaCareer, p: NbaPlayer) {
  const teams = [...new Set(p.career.flatMap((x) => x.teams ?? [x.teamId]))];
  const tot = p.career.reduce((s, x) => ({ gp: s.gp + x.gp, pts: s.pts + x.pts, reb: s.reb + x.orb + x.drb, ast: s.ast + x.ast }), { gp: 0, pts: 0, reb: 0, ast: 0 });
  const r: RetiredPlayer = {
    id: p.id, name: p.name, en: p.en, realId: p.realId,
    from: p.career[0]?.season ?? c.season, to: p.career.at(-1)?.season ?? c.season, teams,
    age: p.career.at(-1)?.age ?? p.age - 1,
    ...tot, peakOvr: Math.max(0, ...p.career.map((x) => x.ovr)),
    honors: p.honors ?? [], titles: (p.honors ?? []).filter((h) => h.endsWith(HONOR.title)).length,
    draft: p.draft, real: p.real,
  };
  c.retired.push(r);
  return r;
}

function offseason(c: NbaCareer, ctx: LeagueContext, rng: Rng, summary: SeasonSummary) {
  usedMle.clear();
  signedNow.clear();
  const next = c.season + 1;
  const rulesNext = seasonRules(next);
  c.offseason = { season: next, moves: [] };
  delete c.market; // 지난 오프시즌의 FA 시장
  for (const team of Object.values(c.teams)) team.mode = managerOf(ctx, team.id).mode(c, team); // 재계약은 운영 상태에 따라
  // 1) 은퇴
  for (const team of Object.values(c.teams)) {
    team.players = team.players.filter((p) => {
      if (!rng.chance(retireChance(p, false))) return true;
      moved(c, 'retire', p, { from: team.id, age: retire(c, p).age }); return false;
    });
  }
  c.freeAgents = c.freeAgents.filter((p) => {
    if (p.arrives != null && p.arrives > next) return true;
    if (!rng.chance(retireChance(p, true))) return true;
    if (p.career.length) moved(c, 'retire', p, { age: retire(c, p).age });
    return false;
  });
  // 2) 계약: 한 해씩 줄이고, 끝난 선수는 재계약하거나 시장으로. 방출한 선수에게 남은 연봉(team.dead)도 한 해씩 줄인다.
  // 시즌 중에 연장에 합의한 선수(contract.ext)는 그 계약으로 남는다 (트레이드되었으면 지금 구단에).
  // 화면의 감독이 정해 둔 선수(c.resign)는 그대로 한다: 붙잡으면 요구 연봉의 share배로 정한 연수만큼 (구단주가 허락하는 연봉 총액 안에서), 놓아주면 시장으로.
  // 선수가 남을지는 AI 구단의 선수와 같은 굴림이고(높여 부르면 덜 떠난다), 낮춰 부르면 받아들일지를 한 번 더 굴린다 (contracts.ts NEGO). 정하지 않은 선수는 프런트(AI)가 정한다
  const human = humanOf(c, ctx);
  const plan = human && c.resign?.season === c.season ? c.resign.plan : {};
  delete c.resign; delete c.talks;
  for (const team of Object.values(c.teams)) {
    if (team.dead) {
      for (const d of team.dead) d.pay.shift();
      team.dead = team.dead.filter((d) => d.pay.length);
      if (!team.dead.length) delete team.dead;
    }
    const m = managerOf(ctx, team.id);
    const rec = c.standings[team.id] as Record82 | undefined;
    for (const p of [...team.players]) {
      p.contract.years--;
      if (p.contract.years > 0) continue;
      const ext = p.contract.ext;
      if (ext) {
        p.contract = { salary: ext.salary, years: ext.years };
        moved(c, 'resign', p, { to: team.id, contract: { ...p.contract }, extended: true });
        continue;
      }
      const ask = askOf(p);
      const restricted = !!p.contract.rookie || next <= FREE_AGENCY.restrictedUntil;
      const d = team.id === human ? plan[p.id] : undefined;
      const share = d?.keep ? clamp(d.share ?? 1, NEGO.low, restricted ? 1 : NEGO.high) : 1;
      const offer = share === 1 ? ask : Math.min(PAY.max, ask * share);
      const affordable = payroll(team) - p.contract.salary + offer <= budgetOf(team);
      const wants = d ? d.keep && affordable : m.keep(c, team, p, ask);
      const stays = restricted || !rng.chance(leaveChance(team, rec, p, next) * overpayKeep(share));
      // 낮춰 불렀다: 받아들이지 않으면 제한적 FA는 오퍼시트를 맞춰(요구의 sheet배) 붙잡고, 아니면 시장으로 나간다
      let salary = offer, sheet = false, refused: 'pay' | 'budget' | null = null;
      if (wants && stays && share < 1 && !rng.chance(acceptOf(share, appeal(team, rec ? winPct(rec) : 0.5, p)))) {
        if (!restricted) refused = 'pay';
        else {
          salary = Math.min(PAY.max, ask * NEGO.sheet); sheet = true;
          if (payroll(team) - p.contract.salary + salary > budgetOf(team)) refused = 'budget';
        }
      }
      if (wants && stays && !refused) {
        p.contract = { salary, years: yearsFor(p, rng) };
        if (d) p.contract.years = clamp(Math.round(d.years), 1, maxYears(p.age));
        if (sheet) addMorale(p, -5); // 낮춰 부른 것을 서운해한다
        moved(c, 'resign', p, { to: team.id, contract: { ...p.contract }, ...(restricted ? { restricted } : {}), ...(sheet ? { sheet } : {}) });
      } else {
        team.players.splice(team.players.indexOf(p), 1); p.contract = { salary: ask, years: 0 }; c.freeAgents.push(p);
        moved(c, 'leave', p, { from: team.id, reason: refused ?? (wants ? 'player' : d?.keep ? 'budget' : 'team') });
      }
    }
  }
  // 3) 확장: 다음 시즌에 들어오는 구단
  const newcomers = franchisesIn(next).filter((f) => f.from === next);
  if (newcomers.length) expansionDraft(c, ctx, rng, newcomers.map((f) => f.id));
  // 4) 드래프트 (지난 시즌 성적 + 창단 구단은 하위권 성적으로 친다)
  const standings: StandingLine[] = summary.standings.map((s) => ({ teamId: s.teamId, wins: s.wins, losses: s.losses, playoff: s.playoff }));
  for (const id of newcomers.map((f) => f.id)) standings.push({ teamId: id, wins: 30, losses: 52, playoff: false });
  if (openSeasonDraft(c, ctx, rng, next, standings) && !runPicks(c, ctx, rng)) return; // 화면의 감독 차례: 고를 때까지 멈춘다 (draftChoose)
  closeSeasonDraft(c, rng);
  afterDraft(c, ctx, rng);
}

// 드래프트 뒤의 오프시즌 (5~9)과 새 시즌
function afterDraft(c: NbaCareer, ctx: LeagueContext, rng: Rng) {
  const summary = c.history.at(-1)!;
  const next = summary.season + 1;
  c.offseason ??= { season: next, moves: [] }; // 이 기록이 생기기 전에 저장한 게임을 드래프트 중에 다시 열었으면 여기부터 적는다
  // 5) 해외에서 오는 선수
  for (const team of Object.values(c.teams)) {
    const arriving = team.stash.filter((p) => (p.arrives ?? 0) <= next);
    team.stash = team.stash.filter((p) => !arriving.includes(p));
    for (const p of arriving) { p.since = next; team.players.push(p); moved(c, 'arrive', p, { to: team.id }); }
  }
  // 6) FA 시장: 화면의 감독이 있으면 멈추고 제안을 기다린다 (marketOffer·openMarket). 시즌은 아직 넘기지 않는다
  if (humanOf(c, ctx)) { c.market = { season: next, offers: [], rng: rng.state() }; c.phase = 'market'; return; }
  afterMarket(c, ctx, rng, null);
}

// FA 시장(6)부터 새 시즌까지. mine: 감독이 직접 낸 제안 (없으면 프런트가 맡는다)
function afterMarket(c: NbaCareer, ctx: LeagueContext, rng: Rng, mine: Mine | null) {
  const summary = c.history.at(-1)!;
  const next = summary.season + 1;
  const rulesNext = seasonRules(next);
  usedMle.clear(); signedNow.clear(); // 오프시즌 첫머리에도 비우지만, 시장에서 멈춘 사이에 다른 커리어(확인 스크립트)가 채웠을 수 있다
  c.season = next; // 아래부터는 다음 시즌 기준 (로스터 한도·계약 연봉)
  freeAgency(c, ctx, rng, mine);
  // 7) 트레이드 (FA로 데려온 선수는 이번 오프시즌에 보낼 수 없다)
  runTrades(c, ctx, rng, 'offseason', signedNow);
  // 8) 로스터 한도: 넘치면 가치가 낮은 선수부터 내보내고, 모자라면 채운다
  for (const team of Object.values(c.teams)) {
    const m = managerOf(ctx, team.id);
    while (team.players.length > rulesNext.rosterMax) {
      const cut = [...team.players].sort((a, b) => m.value(c, team, a) - m.value(c, team, b))[0];
      team.players.splice(team.players.indexOf(cut), 1);
      cut.contract = { salary: askOf(cut), years: 0 };
      c.freeAgents.push(cut);
      moved(c, 'cut', cut, { from: team.id });
    }
    while (team.players.length < rulesNext.rosterMin) {
      let p = signBest(c, team, ctx, PAY.min);
      if (!p) { p = filler(c, rng, team.id); team.players.push(p); }
      const from = lastTeamOf(p);
      moved(c, 'sign', p, { ...(from ? { from } : {}), to: team.id, contract: { ...p.contract } });
    }
    // 최저 연봉 총액: 모자라면 그만큼을 선수들 연봉에 비례해 더한다 (창단 구단은 확장 드래프트로 로스터가 차서 FA로 채우지 못해 캡의 0.25배 안팎으로 시작한다)
    // 방출한 선수에게 남은 연봉도 총액에 들지만, 모자란 만큼은 지금 선수들의 연봉에 비례해 나눈다
    const sum = payroll(team), own = sum - deadPay(team);
    if (sum < PAY.floor) for (const p of team.players) p.contract.salary += (PAY.floor - sum) * (own > 0 ? p.contract.salary / own : 1 / team.players.length);
  }
  // 9) 구단 수준
  for (const team of Object.values(c.teams)) updatePrestige(c, team, summary);
  startSeason(c, rng, ctx);
  if (humanOf(c, ctx)) rollOffers(c, ctx); // 개막 전(0일)의 제안
}

// 우승·성적에 따라 오르내리고, 전통 쪽으로 조금씩 되돌아간다
export const PRESTIGE = { pull: 0.3, regress: 0.12, perWin: 60, round: 4, title: 10, traditionTitle: 1.5 };
function updatePrestige(c: NbaCareer, team: NbaTeam, summary: SeasonSummary) {
  const line = summary.standings.find((s) => s.teamId === team.id);
  if (!line) return;
  let round = 0;
  for (const s of c.playoffs?.series ?? []) if (s.high === team.id || s.low === team.id) round = Math.max(round, s.round);
  const champion = summary.champion === team.id;
  const target = 50 + PRESTIGE.perWin * (line.wins / Math.max(1, line.wins + line.losses) - 0.5) + PRESTIGE.round * round + (champion ? PRESTIGE.title : 0);
  team.prestige += PRESTIGE.pull * (target - team.prestige);
  team.prestige += PRESTIGE.regress * (team.tradition - team.prestige);
  if (champion) team.tradition = Math.min(99, team.tradition + PRESTIGE.traditionTitle);
  team.prestige = clamp(team.prestige, 10, 99);
}

// 확장 드래프트: 기존 구단은 가치가 높은 8명을 보호하고, 창단 구단이 돌아가며 한 구단에서 한 명씩 데려간다
export const EXPANSION = { protect: 8, take: 12 };
function expansionDraft(c: NbaCareer, ctx: LeagueContext, rng: Rng, ids: string[]) {
  for (const id of ids) c.teams[id] = newTeam(id, EXPANSION_PRESTIGE);
  const exposed = new Map<string, NbaPlayer[]>();
  for (const team of Object.values(c.teams)) {
    if (ids.includes(team.id)) continue;
    const m = managerOf(ctx, team.id);
    const sorted = [...team.players].sort((a, b) => m.value(c, team, b) - m.value(c, team, a));
    exposed.set(team.id, sorted.slice(EXPANSION.protect));
  }
  const lost = new Set<string>();
  for (let round = 0; round < EXPANSION.take; round++) {
    for (const id of round % 2 ? [...ids].reverse() : ids) {
      let best: { from: string; p: NbaPlayer } | null = null;
      for (const [from, list] of exposed) {
        if (lost.has(from)) continue;
        for (const p of list) if (!best || marketValue(p) > marketValue(best.p)) best = { from, p };
      }
      if (!best) break;
      const fromTeam = c.teams[best.from];
      fromTeam.players.splice(fromTeam.players.indexOf(best.p), 1);
      // 노출 명단에서도 지운다. 남겨 두면 다음 바퀴에 같은 선수를 또 뽑아 창단 구단에 두 번 들어가고, splice(-1)이 원래 구단의 마지막 선수를 지워 그 선수가 리그에서 사라졌다
      const list = exposed.get(best.from)!;
      list.splice(list.indexOf(best.p), 1);
      best.p.since = c.season + 1;
      c.teams[id].players.push(best.p);
      moved(c, 'expansion', best.p, { from: best.from, to: id });
      lost.add(best.from);
      if (lost.size >= exposed.size) lost.clear();
    }
  }
  void rng;
}

// 드래프트를 연다 (그해의 풀이 없으면 false). 지명 순서는 지난 시즌 성적과 지명권 주인 표로 정한다
function openSeasonDraft(c: NbaCareer, ctx: LeagueContext, rng: Rng, year: number, standings: StandingLine[]) {
  const cls = draftClass(c.seed, year);
  if (!cls) return false;
  const order = draftOrder(rng, year, standings, gameRounds(year), c.pickOwners ?? {});
  // 쓴 지명권(그해와 그 전)은 주인 표에서 지운다
  for (const k of Object.keys(c.pickOwners ?? {})) if (parsePick(k).year <= year) delete c.pickOwners![k];
  const user = c.userTeamId && ctx.managers?.[c.userTeamId] ? c.userTeamId : null;
  const scoutDays = user ? managerOf(ctx, user).scout?.(c, c.teams[user], cls.prospects) ?? {} : {};
  const board = c.board?.year === year ? c.board.offsets : draftBoard(rng, cls);
  c.draft = openDraft(rng, cls, order, user ?? '', scoutDays, board);
  return true;
}

// 차례대로 지명한다. 화면의 감독(live) 차례가 오면 멈추고 false (그동안 phase는 'draft'), 드래프트가 끝나면 true
function runPicks(c: NbaCareer, ctx: LeagueContext, rng: Rng) {
  const state = c.draft!;
  while (!draftDone(state)) {
    const slot = onTheClock(state)!;
    const m = managerOf(ctx, slot.teamId);
    if (m.live) { c.phase = 'draft'; return false; }
    if (!draftPick(c, rng, m.draft(c, c.teams[slot.teamId], state.pool).spec.id)) break;
  }
  return true;
}

// 지금 차례의 구단이 이 선수를 뽑는다
function draftPick(c: NbaCareer, rng: Rng, prospectId: string) {
  const state = c.draft!;
  const year = state.year;
  const slot = onTheClock(state)!;
  const team = c.teams[slot.teamId];
  const made = userSelect(state, slot.teamId, prospectId);
  if (!made) return false;
  const { prospect } = made;
  const p = playerFromSpec(prospect.spec, { season: year, age: prospect.spec.age, exp: 0, contract: rookieContract(slot.round, slot.overall), rng, base: prospect.player.ratings });
  p.draft = { year, round: slot.round, pick: slot.overall, teamId: slot.teamId };
  p.scouted = prospect.seenPeak[slot.teamId];
  if (prospect.spec.arrives && prospect.spec.arrives > year) { p.arrives = prospect.spec.arrives; team.stash.push(p); }
  else team.players.push(p);
  return true;
}

// 드래프트를 닫는다: 뽑히지 않은 선수는 자유계약 시장으로 (해외에 남은 선수는 합류하는 해에), 1라운드는 시즌 결산에 적는다
function closeSeasonDraft(c: NbaCareer, rng: Rng) {
  const state = c.draft;
  if (!state) return;
  const cls = draftClass(c.seed, state.year)!;
  const year = state.year;
  for (const x of state.pool) {
    const p = playerFromSpec(x.spec, { season: year, age: x.spec.age, exp: 0, contract: { salary: PAY.min, years: 0 }, rng, base: x.player.ratings });
    if (x.spec.arrives && x.spec.arrives > year) p.arrives = x.spec.arrives;
    c.freeAgents.push(p);
  }
  const line = (x: typeof state.picks[number]) => {
    const spec = cls.prospects.find((s) => s.id === x.prospectId)!;
    return { pick: x.slot.overall, teamId: x.slot.teamId, ...(x.slot.originalTeamId !== x.slot.teamId ? { from: x.slot.originalTeamId } : {}), id: spec.id, name: spec.name.kr || spec.name.en, realPick: spec.real?.pick };
  };
  const summary = c.history.at(-1)!;
  summary.draft = state.picks.filter((x) => x.slot.round === 1).map(line);
  summary.later = state.picks.filter((x) => x.slot.round > 1).map((x) => ({ ...line(x), round: x.slot.round }));
  c.draft = undefined;
}

// 드래프트에서 화면의 감독 차례에 고른다 (prospectId가 null이거나 풀에 없으면 AI의 눈으로 대신 고른다).
// 다음 차례까지 AI 구단들이 이어서 뽑고, 드래프트가 끝나면 오프시즌의 나머지를 마치고 새 시즌을 연다. 돌려주는 값: 고른 선수 id (멈춰 있지 않았으면 null)
export function draftChoose(c: NbaCareer, ctx: LeagueContext, prospectId: string | null) {
  const state = c.draft;
  const slot = state && onTheClock(state);
  if (c.phase !== 'draft' || !state || !slot) return null;
  const rng = rngOf(c);
  const id = prospectId && state.pool.some((x) => x.spec.id === prospectId) ? prospectId : aiManager.draft(c, c.teams[slot.teamId], state.pool).spec.id;
  draftPick(c, rng, id);
  if (!runPicks(c, ctx, rng)) return id;
  closeSeasonDraft(c, rng);
  afterDraft(c, ctx, rng);
  return id;
}

// ---------- 화면의 감독이 정하는 계약 (계약·FA 화면) ----------

// 감독이 지킬 연봉 총액(budgetOf, trade.ts)과 계약이 끝난 선수가 떠날 확률(leaveChance, contracts.ts)은 사건(people.ts)도 쓴다
export { budgetOf, FREE_AGENCY, leaveChance, MOVEMENT, movement };
export { restrictedFa } from './contracts.ts';

// 이번 시즌이 끝나면 계약이 끝나는 우리 선수 (재계약을 정해 둘 수 있는 때: 시즌 중)
export const resignOpen = (c: NbaCareer) => !!c.userTeamId && !c.finished && !c.jobs && (c.phase === 'regular' || c.phase === 'playoffs' || c.phase === 'preseason');
export const expiring = (c: NbaCareer) => (c.userTeamId ? c.teams[c.userTeamId].players.filter((p) => p.contract.years === 1) : []);
// 재계약을 정해 둔다 (keep: 붙잡는다/놓아준다, null: 프런트에 맡긴다). 연수는 시즌이 끝날 때의 나이로 다시 줄인다.
// share: 붙잡을 때 부르는 연봉 (시즌 끝 요구 연봉에 대한 비율, NEGO.low~high를 step 단위로. 제한적 FA는 1까지). 연장에 합의한 선수는 바꾸지 못한다
export function setResign(c: NbaCareer, id: string, keep: boolean | null, years = 1, share = 1) {
  const p = expiring(c).find((x) => x.id === id);
  if (!resignOpen(c) || !p || p.contract.ext) return false;
  const plan = c.resign?.season === c.season ? { ...c.resign.plan } : {};
  const s = clamp(Math.round(share / NEGO.step) * NEGO.step, NEGO.low, restrictedFa(p, c.season + 1) ? 1 : NEGO.high);
  if (keep == null) delete plan[id];
  else plan[id] = { keep, years: Math.max(1, Math.round(years)), ...(keep && Math.abs(s - 1) > 1e-9 ? { share: Math.round(s * 100) / 100 } : {}) };
  c.resign = { season: c.season, plan };
  return true;
}
// 재계약 때 선수가 남을 어림 (화면): 붙잡으면 떠나지 않을 확률 × 낮춰 부른 연봉을 받아들일 확률. 제한적 FA는 거절해도 오퍼시트를 맞춰 남는다.
// 오프시즌의 굴림은 끝난 시즌의 성적으로 한다. 아직 경기를 치르지 않았으면 승률을 반반으로 본다
export function resignOdds(c: NbaCareer, p: NbaPlayer, share = 1) {
  const team = c.teams[c.userTeamId!], next = c.season + 1;
  const r = c.standings[team.id] as Record82 | undefined;
  const rec = r && r.w + r.l ? r : undefined;
  const restricted = restrictedFa(p, next);
  const stay = restricted ? 1 : 1 - leaveChance(team, rec, p, next) * overpayKeep(share);
  return { stay, accept: acceptOf(share, appeal(team, rec ? winPct(rec) : 0.5, p)), restricted };
}

// ---------- 감독이 먼저 꺼내는 연장 (2026-12-11) ----------
// 계약이 두 해 넘게 남지 않은 우리 선수(신인 계약은 마지막 해)에게 시즌 중에 한 번 연장을 꺼낸다. 선수가 부르는 값과 받아들일 확률은 contracts.ts NEGO.
// 합의하면 계약에 붙어(contract.ext) 지금 계약이 끝나는 오프시즌에 그 계약으로 바뀐다. 거절하면 이번 시즌에는 다시 꺼내지 못한다
export const talkedTo = (c: NbaCareer, id: string) => c.talks?.season === c.season && c.talks.tried.includes(id);
const nowPct = (c: NbaCareer, id: string) => { const r = c.standings[id] as Record82 | undefined; return r && r.w + r.l ? winPct(r) : 0.5; };
export function extensionOdds(c: NbaCareer, p: NbaPlayer, share: number) {
  const team = c.teams[c.userTeamId!];
  return extensionChance(p, share, appeal(team, nowPct(c, team.id), p), moraleOf(p) - MORALE.base);
}
export type TalkProblem = 'closed' | 'tried' | 'budget';
// 이 조건으로 꺼낼 수 없는 까닭. 연봉 총액은 재계약·연장 요청과 같은 셈 (지금 연봉 총액에서 그 선수의 연봉을 바꾼다)
export function talkProblem(c: NbaCareer, p: NbaPlayer, salary: number): TalkProblem | null {
  const team = c.userTeamId ? c.teams[c.userTeamId] : null;
  if (!resignOpen(c) || !team || !team.players.includes(p) || !canExtend(p)) return 'closed';
  if (talkedTo(c, p.id)) return 'tried';
  if (payroll(team) - p.contract.salary + salary > budgetOf(team) + 1e-9) return 'budget';
  return null;
}
export const extensionOffer = (p: NbaPlayer, share: number) => Math.min(PAY.max, Math.round(extensionAsk(p) * clamp(share, NEGO.extLow, NEGO.extHigh) * 10000) / 10000);
export function talkExtension(c: NbaCareer, id: string, share: number, years: number): { problem: TalkProblem } | { agreed: boolean; salary: number; years: number } {
  const p = c.userTeamId ? c.teams[c.userTeamId].players.find((x) => x.id === id) : undefined;
  if (!p) return { problem: 'closed' };
  const s = clamp(Math.round(share / NEGO.step) * NEGO.step, NEGO.extLow, NEGO.extHigh);
  const salary = extensionOffer(p, s), y = clamp(Math.round(years), 1, extensionMaxYears(p));
  const why = talkProblem(c, p, salary);
  if (why) return { problem: why };
  c.talks = { season: c.season, tried: [...(c.talks?.season === c.season ? c.talks.tried : []), id] };
  const agreed = rngOf(c).chance(extensionOdds(c, p, s));
  if (agreed) {
    p.contract.ext = { salary, years: y };
    addMorale(p, 6);
    if (c.resign?.season === c.season) delete c.resign.plan[id];
  } else addMorale(p, s < 1 ? -5 : -2);
  return { agreed, salary, years: y };
}

// ---------- 시즌 중의 자유계약 영입과 방출 (2026-12-11) ----------
// 정규 시즌 동안 로스터의 빈자리에 자유계약 선수를 이번 시즌이 끝날 때까지(1년) 데려온다. 시장에 남은 선수는 다른 제안이 없어 요구의 FA.minShare(60%)를 받아들이고,
// 최저 연봉보다 덜 받지는 않는다. 큰 계약(최저 연봉의 MARKET.small배 넘게)은 캡 여유 안에서만, 그 밖에는 연봉 총액이 구단주가 허락하는 선 안이어야 한다
// (최저 연봉 계약은 언제나 된다. AI 구단도 부상 대체를 최저 연봉으로 데려온다). 다친 선수와 이번 시즌에 우리가 방출한 선수는 데려오지 않는다.
// 방출: 로스터 최소 인원보다 많을 때 내보낸다. 남은 연봉(연장한 계약까지)은 해마다 그대로 연봉 총액에 남는다 (team.dead)
export const signOpen = (c: NbaCareer) => !!c.userTeamId && !c.finished && !c.jobs && c.phase === 'regular';
export const inSeasonAsk = (p: NbaPlayer) => Math.max(PAY.min, Math.round(askOf(p) * FA.minShare * 10000) / 10000);
export type SignProblem = 'closed' | 'roster' | 'room' | 'budget' | 'injured' | 'released';
export function signProblem(c: NbaCareer, p: NbaPlayer): SignProblem | null {
  if (!signOpen(c) || !c.freeAgents.includes(p) || (p.arrives != null && p.arrives > c.season)) return 'closed';
  const team = c.teams[c.userTeamId!];
  if (p.injuredDays > 0) return 'injured';
  if (team.dead?.some((d) => d.id === p.id && d.season === c.season)) return 'released';
  if (team.players.length >= seasonRules(c.season).rosterMax) return 'roster';
  const s = inSeasonAsk(p), pay = payroll(team);
  if (s > PAY.min * MARKET.small && pay + s > 1 + 1e-9) return 'room';
  if (s > PAY.min * MARKET.small && pay + s > budgetOf(team) + 1e-9) return 'budget';
  return null;
}
export function signInSeason(c: NbaCareer, id: string): SignProblem | null {
  const p = c.freeAgents.find((x) => x.id === id);
  if (!p) return 'closed';
  const why = signProblem(c, p);
  if (why) return why;
  const team = c.teams[c.userTeamId!];
  sign(c, team, p, { salary: inSeasonAsk(p), years: 1 });
  coachTactics(team, seasonRules(c.season));
  return null;
}
export const releaseProblem = (c: NbaCareer, p: NbaPlayer): 'closed' | 'roster' | null =>
  !signOpen(c) || !c.teams[c.userTeamId!].players.includes(p) ? 'closed' : c.teams[c.userTeamId!].players.length <= seasonRules(c.season).rosterMin ? 'roster' : null;
// 방출하면 남는 연봉 (이번 시즌부터 해마다)
export const deadOf = (p: NbaPlayer) => [...Array(p.contract.years).fill(p.contract.salary), ...(p.contract.ext ? Array(p.contract.ext.years).fill(p.contract.ext.salary) : [])] as number[];
export function releasePlayer(c: NbaCareer, id: string) {
  const team = c.userTeamId ? c.teams[c.userTeamId] : null;
  const p = team?.players.find((x) => x.id === id);
  if (!team || !p || releaseProblem(c, p)) return false;
  const pay = deadOf(p);
  if (pay.length) team.dead = [...(team.dead ?? []), { id: p.id, name: p.name, pay, season: c.season }];
  waive(c, team, p);
  if (team.lineup) team.lineup = team.lineup.map((x) => (x === id ? null : x));
  if (c.resign?.season === c.season) delete c.resign.plan[id];
  coachTactics(team, seasonRules(c.season));
  return true;
}

// FA 시장에서 감독이 쓸 수 있는 몫. 큰 제안(최저 연봉의 MARKET.small배 넘게)의 합은 캡 여유에 중간 규모 예외(AI.mle, 나눠 써도 된다)를 더한 만큼까지,
// 작은 제안은 캡과 상관없이 낸다. 제안이 모두 받아들여져도 연봉 총액이 구단주가 허락하는 선(budgetOf)을 넘지 않아야 하고, 제안 수는 로스터의 빈자리(최대 + FA.over)에
// extra건을 더한 만큼까지 (드래프트 뒤에는 로스터가 대개 차 있다. 넘친 만큼은 개막 전에 프런트가 가치가 낮은 선수부터 내보낸다).
// AI 구단도 캡 여유로 데려오고, 넘으면 예외 한 번, 그다음은 최저 연봉으로 데려온다 (aiManager.offer)
export const MARKET = { small: 1.5, extra: 3 };
export type MarketProblem = 'low' | 'spots' | 'room' | 'budget';
export function marketRoom(c: NbaCareer, offers: MarketOffer[] = c.market?.offers ?? []) {
  const team = c.teams[c.userTeamId!];
  const pay = payroll(team);
  const season = c.market?.season ?? c.season + 1;
  const big = offers.filter((o) => o.salary > PAY.min * MARKET.small);
  return {
    payroll: pay, budget: budgetOf(team), space: Math.max(0, 1 - pay), mle: AI.mle,
    room: Math.max(0, 1 - pay) + AI.mle, big: big.reduce((s, o) => s + o.salary, 0), total: offers.reduce((s, o) => s + o.salary, 0),
    spots: Math.max(0, seasonRules(season).rosterMax + FA.over - team.players.length) + MARKET.extra, count: offers.length,
  };
}
// 이 선수에게 이 연봉을 제안할 수 없는 까닭 (others: 이 선수 말고 이미 낸 제안)
export function marketProblem(c: NbaCareer, p: NbaPlayer, salary: number, others: MarketOffer[]): MarketProblem | null {
  if (salary < askOf(p) * FA.minShare) return 'low';
  const r = marketRoom(c, [...others, { id: p.id, salary, years: 1 }]);
  if (r.count > r.spots) return 'spots';
  if (r.big > r.room + 1e-9) return 'room';
  if (r.payroll + r.total > r.budget + 1e-9) return 'budget';
  return null;
}
export const marketReady = (c: NbaCareer) => c.freeAgents.filter((p) => p.arrives == null || p.arrives <= (c.market?.season ?? c.season + 1));
// 이 선수에게 이 연봉을 부를 때 데려올 가능성의 어림: 지금 AI 구단들이 낼 제안(aiManager.offer)과 구단의 매력(appeal)으로 견준다.
// 선수는 연봉 × (0.7 + 0.6 × 매력) × (0.9~1.1의 운)이 가장 큰 곳을 고른다 (freeAgency). 시장은 가치가 높은 선수부터 차례로 정해
// 그사이 다른 구단의 캡 여유와 로스터가 바뀌므로 어림이다. rivals: 제안할 AI 구단 수, top: 그 가운데 가장 높은 연봉
export function marketOdds(c: NbaCareer, p: NbaPlayer, salary: number) {
  const rules = seasonRules(c.market?.season ?? c.season + 1);
  const ask = askOf(p);
  const last = (id: string) => c.history.at(-1)?.standings.find((s) => s.teamId === id);
  const pct = (id: string) => { const r = last(id); return r ? r.wins / Math.max(1, r.wins + r.losses) : 0.4; };
  const score = (team: NbaTeam, amount: number) => amount * (0.7 + 0.6 * appeal(team, pct(team.id), p));
  const rivals = Object.values(c.teams).filter((t) => t.id !== c.userTeamId && t.players.length < rules.rosterMax + FA.over)
    .map((t) => ({ team: t, amount: aiManager.offer(c, t, p, ask) }))
    .filter((x): x is { team: NbaTeam; amount: number } => x.amount != null && x.amount >= ask * FA.minShare)
    .map((x) => ({ amount: x.amount, base: score(x.team, x.amount) }));
  const mine = score(c.teams[c.userTeamId!], salary);
  // 우리 운(u)을 고르게 나눠, 다른 모든 구단의 점수가 우리보다 낮을 확률을 곱해 평균한다
  const N = 40;
  let chance = 0;
  for (let i = 0; i < N; i++) {
    const u = 0.9 + (0.2 * (i + 0.5)) / N;
    chance += rivals.reduce((pr, r) => pr * clamp(((mine * u) / r.base - 0.9) / 0.2, 0, 1), 1) / N;
  }
  return { rivals: rivals.length, top: Math.max(0, ...rivals.map((r) => r.amount)), chance: salary >= ask * FA.minShare ? chance : 0 };
}

// 제안을 내거나 고친다 (salary가 null이면 거둔다). 돌려주는 값: 낼 수 없는 까닭 (냈으면 null)
export function marketOffer(c: NbaCareer, id: string, salary: number | null, years = 1): MarketProblem | 'closed' | null {
  const m = c.market;
  if (c.phase !== 'market' || !m || m.done) return 'closed';
  const p = marketReady(c).find((x) => x.id === id);
  if (!p) return 'closed';
  const others = m.offers.filter((o) => o.id !== id);
  if (salary == null) { m.offers = others; return null; }
  const s = Math.round(clamp(salary, PAY.min, PAY.max) * 10000) / 10000;
  const why = marketProblem(c, p, s, others);
  if (why) return why;
  m.offers = [...others, { id, salary: s, years: clamp(Math.round(years), 1, maxYears(p.age)) }];
  return null;
}
// 시장을 마친다: 감독이 낸 제안으로 (delegate면 프런트에 맡겨) 시장을 돌리고, 오프시즌의 나머지(트레이드·로스터 정리)를 마쳐 새 시즌을 연다
export function closeMarket(c: NbaCareer, ctx: LeagueContext, delegate = false) {
  const m = c.market;
  if (c.phase !== 'market' || !m || m.done) return false;
  m.done = true;
  if (delegate) m.delegate = true;
  const mine = delegate ? null : { team: c.userTeamId!, offers: new Map(m.offers.map((o) => [o.id, o])) };
  afterMarket(c, ctx, makeRng(m.rng), mine);
  return true;
}

// 저장한 커리어를 다시 열 때: 엔진의 전역 설정(TUNING)은 저장되지 않으므로 그 시즌의 규칙과 리그 평균을 다시 입힌다
export function resumeNbaCareer(c: NbaCareer) {
  applyNbaRules(c.season, c.era, c.averages ?? leagueAverages(c));
  // 예전 저장: 시즌 중에 합의한 연장을 재계약 계획(agreed)에 두었다. 이제는 선수의 계약에 붙인다 (contract.ext)
  for (const [id, d] of Object.entries(c.resign?.plan ?? {})) {
    if (!d.agreed) continue;
    const p = c.userTeamId && c.resign!.season === c.season ? c.teams[c.userTeamId].players.find((x) => x.id === id) : undefined;
    if (p && p.contract.years === 1 && !p.contract.ext) p.contract.ext = { salary: d.salary ?? askOf(p), years: d.years };
    delete c.resign!.plan[id];
  }
  if (c.userTeamId && !c.goal && !c.finished && c.phase === 'regular') c.goal = goalFor(c, c.userTeamId); // 구단주 목표가 생기기 전의 저장: 불러올 때 정한다
  return c;
}

// FA 제도(FREE_AGENCY)와 선수가 움직이는 정도(MOVEMENT, movement)는 contracts.ts에 있다
// 문자열에서 정한 0~1의 값 (난수 흐름을 쓰지 않고 시즌 안에서 같은 답을 내야 할 때)
const unitHash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 2 ** 32; };

// FA 시장: 가치가 높은 선수부터. 구단마다 감독이 제안하고, 선수는 연봉 × (0.7 + 0.6 × 매력)이 가장 큰 곳을 고른다.
// 드래프트(3라운드)가 먼저라 로스터가 찬 구단이 많다. 찬 구단도 로스터 한도 + over까지는 더 나은 선수(가장 약한 선수보다 edge 넘게)를 데려오고,
// 넘친 만큼은 오프시즌 끝에 가치가 낮은 선수부터 내보낸다. 찬 구단이 FA에 나서지 못하면 재계약하지 못한 보통 노장이 갈 곳이 없었다
// (33~35세 종합 64~69인 선수의 37%가 개막 때 FA로 남았고 다음 시즌에 뛴 비율이 0.36, 실제 0.81). 실제 구단은 캠프에서 하위 지명자를 내보내고 검증된 노장을 쓴다
export const FA = { scan: 160, minShare: 0.6, over: 2, edge: 1 };
// mine: 화면의 감독이 직접 낸 제안. 그 구단은 프런트 대신 이 제안만 낸다 (처음 한 번. 남은 선수를 최저 연봉으로 데려가는 두 번째는 나서지 않는다)
interface Mine { team: string; offers: Map<string, MarketOffer> }
function freeAgency(c: NbaCareer, ctx: LeagueContext, rng: Rng, mine: Mine | null = null) {
  const rules = seasonRules(c.season);
  const lastRecord = (id: string) => c.history.at(-1)?.standings.find((s) => s.teamId === id);
  const pct = (id: string) => { const r = lastRecord(id); return r ? r.wins / Math.max(1, r.wins + r.losses) : 0.4; };
  const ready = (p: NbaPlayer) => p.arrives == null || p.arrives <= c.season;
  const market = c.freeAgents.filter(ready).sort((a, b) => marketValue(b) - marketValue(a)).slice(0, FA.scan);
  // 감독이 제안한 선수는 시장 가치가 낮아도 시장에 든다 (가치 순서의 끝에서 고른다)
  for (const id of mine?.offers.keys() ?? []) { const p = c.freeAgents.find((x) => x.id === id); if (p && ready(p) && !market.includes(p)) market.push(p); }
  // 두 번: 처음에는 요구 연봉으로, 남은 선수는 최저 연봉으로 (시장이 끝날 무렵 갈 곳이 없는 선수는 최저 연봉을 받아들인다).
  // 요구 연봉만으로는 캡 여유도 중간 규모 예외도 없는 대부분의 구단이 보통 노장에게 제안하지 못해, 30~32세 종합 64~69인 선수의 25%가 개막 때 FA로 남았다
  for (const late of [false, true]) {
    for (const p of market) {
      if (!c.freeAgents.includes(p)) continue;
      const ask = late ? PAY.min : askOf(p);
      let best: { team: NbaTeam; amount: number; score: number } | null = null;
      for (const team of Object.values(c.teams)) {
        const isMine = mine && team.id === mine.team; // 감독의 제안 수는 marketRoom.spots가 막는다 (로스터가 차 있어도 MARKET.extra건까지 더)
        if (!isMine && team.players.length >= rules.rosterMax + FA.over) continue;
        const amount = isMine ? (late ? null : mine.offers.get(p.id)?.salary ?? null) : managerOf(ctx, team.id).offer(c, team, p, ask);
        if (amount == null || amount < ask * FA.minShare) continue;
        const score = amount * (0.7 + 0.6 * appeal(team, pct(team.id), p)) * (0.9 + 0.2 * rng.next());
        if (!best || score > best.score) best = { team, amount, score };
      }
      if (!best) continue;
      if (best.amount > PAY.min * 1.5 && 1 - payroll(best.team) < best.amount) usedMle.add(best.team.id);
      const from = lastTeamOf(p);
      const own = mine && best.team.id === mine.team ? mine.offers.get(p.id) : undefined;
      sign(c, best.team, p, { salary: best.amount, years: own ? own.years : late ? 1 : yearsFor(p, rng) });
      signedNow.add(p.id);
      moved(c, 'sign', p, { ...(from ? { from } : {}), to: best.team.id, contract: { ...p.contract } });
    }
  }
}

function sign(c: NbaCareer, team: NbaTeam, p: NbaPlayer, contract: NbaPlayer['contract']) {
  c.freeAgents.splice(c.freeAgents.indexOf(p), 1);
  p.contract = contract;
  p.since = c.season;
  p.condition = 100;
  team.players.push(p);
}

// 가장 나은 자유계약 선수 한 명을 연봉 salary로 데려온다 (시즌 중 부상 대체, 로스터 채우기). 데려온 선수, 없으면 null
function signBest(c: NbaCareer, team: NbaTeam, ctx: LeagueContext, salary: number) {
  const m = managerOf(ctx, team.id);
  const ready = c.freeAgents.filter((p) => (p.arrives == null || p.arrives <= c.season) && !p.injuredDays);
  if (!ready.length) return null;
  const p = ready.reduce((b, x) => (m.value(c, team, x) > m.value(c, team, b) ? x : b));
  sign(c, team, p, { salary, years: 1 });
  return p;
}

// 자유계약 시장이 바닥나면 이름 없는 선수로 채운다 (드물다)
const FILLER_FIRST = ['존', '마이크', '크리스', '데이비드', '제임스', '로버트', '케빈', '브라이언', '에릭', '스티브', '토니', '마커스'];
const FILLER_LAST = ['스미스', '존슨', '윌리엄스', '브라운', '존스', '밀러', '데이비스', '윌슨', '앤더슨', '테일러', '토머스', '무어'];
function filler(c: NbaCareer, rng: Rng, teamId: string): NbaPlayer {
  const pos = rng.int(1, 5);
  const level = 50 + rng.int(0, 6);
  const spec = { id: '', name: { kr: `${FILLER_FIRST[rng.int(0, 11)]} ${FILLER_LAST[rng.int(0, 11)]}`, en: '' }, pos, age: rng.int(22, 27), level, peak: level + 3, peakAge: 27, declineAge: 30, consistency: 50, tweaks: {} };
  const p = playerFromSpec(spec, { id: nextId(c), season: c.season, age: spec.age, exp: 0, contract: { salary: PAY.min, years: 1 }, rng });
  delete p.realId; delete p.real;
  p.since = c.season;
  void teamId;
  return p;
}

// ---------- 무인 진행 ----------

// 이번 시즌을 끝까지 (다음 시즌 개막 직전, 또는 게임 끝까지) 진행한다
export function simulateSeason(c: NbaCareer, ctx: LeagueContext = {}) {
  const season = c.season;
  for (let guard = 0; guard < 2000 && c.season === season && !c.finished; guard++) playDay(c, ctx);
}

// 사람이 읽는 이름
export const teamName = (c: NbaCareer, id: string, style: 'kr' | 'en' = 'kr') => franchiseName(franchise(id), c.season, style);
export const allPlayers = (c: NbaCareer) => Object.values(c.teams).flatMap((t) => t.players);
export const teamStrength = (team: NbaTeam, n = 8) => mean([...team.players].map(ovrOf).sort((a, b) => b - a).slice(0, n));
// 리그의 수준: 로스터에 있는 선수 가운데 상위 n명(1984-85 구단 23개 × 8명)의 평균 종합. 구단 수가 늘어도 같은 사람 수로 재므로 능력치 인플레이션만 본다
export const LEVEL_TOP = 184;
export const leagueLevel = (c: NbaCareer, n = LEVEL_TOP) => mean(allPlayers(c).map(ovrOf).sort((a, b) => b - a).slice(0, n));
