// 드래프트: 풀은 실제 역사(2027년부터는 이 세계가 만든 선수, pool.ts), 순서는 이 세계의 전년도 성적.
//   1) draftOrder  전년도 성적 + 그 시대의 로터리 규칙으로 지명 순서를 만든다
//   2) openDraft   그해 풀(ProspectSpec)을 실제 선수로 굴려 드래프트 방을 연다
//   3) advanceDraft / userSelect  AI 구단은 스스로 뽑고, 내 차례에서 멈춘다
// 1984년 드래프트는 이미 끝난 채 게임이 시작한다: 그해 지명자는 1984-85 개막 로스터(data/rosters-1984.ts)에 들어 있다.
import { ARCHETYPE, RATING_KEYS } from '../team/generate.ts';
import { nbaOverall } from './player.ts';
import type { Rng } from '../rng.ts';
import type { BasePlayer, Ratings } from '../types.ts';
import type { DraftClass, DraftSlot, DraftState, NbaTeam, Prospect, ProspectSpec, StandingLine } from './types.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// ---------- 순서 ----------

// 시대별 로터리 규칙 (실제 역사).
//   1985~86  플레이오프 탈락 팀 전부를 같은 확률로 추첨해 모든 자리를 정한다
//   1987~89  같은 확률로 1~3순위만 추첨, 나머지는 성적 역순
//   1990~93  가중 추첨으로 1~3순위만: 탈락 팀이 N개면 최하위가 N, 그다음이 N-1 … 의 몫
//   1994~2018 더 가파른 가중 추첨으로 1~3순위 (최하위 25%)
//   2019~    1~4순위 추첨, 하위 세 팀 14%씩
export interface LotteryRule { drawn: number | 'all'; weights: (teams: number) => number[] }
const STEEP = [250, 199, 156, 119, 88, 63, 43, 28, 17, 11, 8, 7, 6, 5];
const FLAT = [140, 140, 140, 125, 105, 90, 75, 60, 45, 30, 20, 15, 10, 5];
const table = (w: number[]) => (n: number) => Array.from({ length: n }, (_, i) => w[i] ?? w.at(-1)!);
export const lotteryRule = (year: number): LotteryRule =>
  year <= 1986 ? { drawn: 'all', weights: (n) => Array(n).fill(1) }
    : year <= 1989 ? { drawn: 3, weights: (n) => Array(n).fill(1) }
      : year <= 1993 ? { drawn: 3, weights: (n) => Array.from({ length: n }, (_, i) => n - i) }
        : year <= 2018 ? { drawn: 3, weights: table(STEEP) }
          : { drawn: 4, weights: table(FLAT) };

const winPct = (s: StandingLine) => s.wins / Math.max(1, s.wins + s.losses);

// 성적이 나쁜 순. 승률이 같으면 추첨(실제로도 동전 던지기)
function worstFirst(rng: Rng, lines: StandingLine[]) {
  return lines
    .map((s) => ({ s, tie: rng.next() }))
    .sort((a, b) => winPct(a.s) - winPct(b.s) || a.tie - b.tie)
    .map((x) => x.s);
}

// 지명권의 이름: `${year}-${round}-${originalTeamId}` (NbaCareer.pickOwners의 열쇠). 트레이드(trade.ts)가 주인을 바꾼다
export const pickKey = (year: number, round: number, from: string) => `${year}-${round}-${from}`;
export function parsePick(key: string) {
  const [year, round, from] = key.split('-');
  return { year: Number(year), round: Number(round), from };
}

// year: 드래프트가 열리는 해. standings: 직전 시즌(year-1 시즌)의 성적.
// owners: 지명권의 지금 주인 (NbaCareer.pickOwners: 트레이드로 넘어간 지명권만 적는다). 없으면 모두 자기 지명권을 쓴다.
export function draftOrder(rng: Rng, year: number, standings: StandingLine[], rounds: number, owners: Record<string, string> = {}): DraftSlot[] {
  const rule = lotteryRule(year);
  const lottery = worstFirst(rng, standings.filter((s) => !s.playoff));
  const rest = worstFirst(rng, standings.filter((s) => s.playoff));
  const inverse = worstFirst(rng, standings); // 2라운드부터는 추첨 없이 성적 역순

  const drawn: StandingLine[] = [];
  const left = [...lottery];
  const count = rule.drawn === 'all' ? left.length : Math.min(rule.drawn, left.length);
  // 몫은 성적 순위에 붙는다 (최하위가 가장 크다). 뽑힌 팀은 빠지고 남은 팀이 자기 몫으로 다시 추첨한다
  const share = new Map(lottery.map((s, i) => [s, rule.weights(lottery.length)[i]]));
  for (let i = 0; i < count; i++) drawn.push(left.splice(rng.weighted(left.map((s) => share.get(s)!)), 1)[0]);
  const first = [...drawn, ...left, ...rest];

  const order: DraftSlot[] = [];
  for (let round = 1; round <= rounds; round++) {
    (round === 1 ? first : inverse).forEach((s, i) => {
      order.push({
        round, pick: i + 1, overall: order.length + 1,
        originalTeamId: s.teamId, teamId: owners[pickKey(year, round, s.teamId)] ?? s.teamId,
      });
    });
  }
  return order;
}

// ---------- 풀 ----------

// NBA 판 능력치의 상한 (고교 판과 같은 99, 2026-12-10 사용자가 정했다. docs/NBA_PLAN.md 13.4절).
// 종합 95가 넘는 선수는 장기만으로 종합에 닿지 못해 다른 능력치도 99 가까이 오른다 (커리의 힘·점프).
// 3점슛·자유투·키·수비처럼 기록에서 바로 정하는 능력치와 3점 성향(threes)은 그래도 선수마다 남는다
export const RATING_MAX = 99;

// 명세의 능력치: 수준 + 포지션 원형 + 개성(tweaks). 고교 판 dataset.ts의 선수 만들기와 같은 방식이다.
// rng를 주면 능력치마다 조금씩 흔든다 (드래프트 풀: 같은 선수도 게임마다 조금 다르다). 없으면 데이터 그대로
export function specRatings(spec: Pick<ProspectSpec, 'level' | 'pos' | 'tweaks' | 'blk'>, rng?: Rng): Ratings {
  const ratings = {} as Ratings;
  for (const k of RATING_KEYS) {
    const base = spec.level + (k === 'ft' ? 8 : 0) + (ARCHETYPE[spec.pos][k] ?? 0) + (spec.tweaks[k] ?? 0);
    ratings[k] = Math.round(clamp(rng ? rng.gauss(base, 3) : base, 5, RATING_MAX));
  }
  if (spec.blk != null) ratings.blk = Math.round(clamp(rng ? rng.gauss(spec.blk, 3) : spec.blk, 5, 99));
  return ratings;
}

function rollPlayer(rng: Rng, spec: ProspectSpec): BasePlayer {
  return { id: spec.id, name: spec.name.kr, pos: spec.pos, ratings: specRatings(spec, rng) };
}

// 그해 드래프트의 라운드 수 (실제 역사: 1984년 10, 1985~87년 7, 1988년 3, 1989년부터 2).
// 게임에서는 로스터에 들 만한 선수만 다루므로 gameRounds 로 줄여 쓴다. 뒤 라운드 출신으로 실제 리그에서 뛴 선수는 풀 끝에 있다
export const realRounds = (year: number) => (year <= 1984 ? 10 : year <= 1987 ? 7 : year === 1988 ? 3 : 2);
export const gameRounds = (year: number) => Math.min(realRounds(year), 3);

// 스카우팅: 구단마다 전성기 예상치가 다르다. scoutError가 작을수록 실제 peak에 가깝게 본다.
// 구단이 보는 것은 실제 전성기가 아니라 기대치(ceiling)다. 실제 지명 순위도 조금 참고한다: 역사에서 높게 뽑힌 선수는 이 세계에서도 대체로 높게 평가된다 (보위가 조던 앞에 뽑힐 수 있다)
// seeThroughDays: 내 팀이 한 선수를 이만큼 스카우팅하면 리그의 평판(아래 draftBoard)에 휩쓸리지 않고 본다 (하루에 1/3씩)
export const SCOUT = { aiError: 6, userError: 9, perScoutDay: 2, minError: 2, realPickPull: 0.2, seeThroughDays: 3 }; // realPickPull: 실제 지명 순위를 20% 참고한다 (계획서 16절 4번, 2026-12-10 정함)

// 이 세계에서의 전성기. 실존 선수는 역사와 비슷하게(±jitter) 크고, 기대에 못 미쳤던 선수는 기대만큼 클 수도 있다.
//   부상 탓(injury): 전성기는 기대치 그대로, 대신 잘 다친다(fragile). 실제로 못 크는지는 이 세계의 부상이 정한다
//   그 밖(other):    reach 확률로 기대치까지, 아니면 실제 전성기와 기대치 사이 어딘가 (실제 쪽에 가깝게)
export const PEAK = { jitter: 2, reach: 0.3, fragile: 2.5 };
export function rollPeak(rng: Rng, spec: ProspectSpec): { peak: number; fragile?: number } {
  const ceiling = Math.max(spec.peak, spec.ceiling ?? spec.peak);
  const noise = rng.gauss(0, PEAK.jitter);
  if (ceiling === spec.peak) return { peak: Math.round(clamp(spec.peak + noise, 30, 99)) };
  if (spec.shortfall === 'injury') return { peak: Math.round(clamp(ceiling + noise, 30, 99)), fragile: PEAK.fragile };
  const t = rng.chance(PEAK.reach) ? 1 : rng.next() ** 2;
  return { peak: Math.round(clamp(spec.peak + (ceiling - spec.peak) * t + noise, 30, 99)) };
}

// 1순위 90 … 마지막 순위 60. 생성 선수는 예상 지명 순위(mock)로
const byPickOf = (spec: ProspectSpec, classSize: number) => {
  const pick = spec.real?.pick ?? spec.mock;
  return pick != null ? 90 - (30 * (pick - 1)) / Math.max(1, classSize - 1) : spec.level;
};
const beliefOf = (spec: ProspectSpec, classSize: number) => Math.max(spec.peak, spec.ceiling ?? 0) * (1 - SCOUT.realPickPull) + byPickOf(spec, classSize) * SCOUT.realPickPull;

// 이 세계의 드래프트 평판: 후보마다 리그 전체가 함께 틀리는 몫 (언론과 스카우트들의 공통 의견). 시즌이 시작할 때 다음 드래프트 풀의 것을 정하고 모두에게 보인다.
// 구단마다의 오차(SCOUT.aiError)는 서로 엇갈려 지명 순서를 흔들 뿐이지만, 평판이 틀리면 모든 구단이 같이 틀린다.
// 실제 지명 순위와 실제 전성기(기대치)가 크게 어긋난 선수일수록 그 시절에 읽기 어려웠던 선수라 평판도 크게 틀린다:
// 요키치(실제 41순위)는 이 세계에서 1순위로 뽑힐 수도, 2라운드까지 밀릴 수도 있다. 평판을 걷어 내고 보는 길은 스카우팅이다 (SCOUT.seeThroughDays)
export const CONSENSUS = { base: 2, perGap: 0.3, max: 12 }; // 평판 오차의 표준편차 = base + perGap × |기대치 - 실제 지명 순위로 본 수준|, max까지
export function draftBoard(rng: Rng, cls: DraftClass): Record<string, number> {
  const n = cls.prospects.length;
  return Object.fromEntries(cls.prospects.map((spec) => {
    const gap = Math.abs(Math.max(spec.peak, spec.ceiling ?? 0) - byPickOf(spec, n));
    return [spec.id, Math.round(rng.gauss(0, Math.min(CONSENSUS.max, CONSENSUS.base + CONSENSUS.perGap * gap)) * 10) / 10];
  }));
}
// 평판이 매기는 전성기 예상 (화면의 '드래프트 평판', 스카우팅할 선수를 고를 때)
export const publicView = (spec: ProspectSpec, classSize: number, board: Record<string, number>) => Math.round(clamp(beliefOf(spec, classSize) + (board[spec.id] ?? 0), 30, 99));

function seenPeak(rng: Rng, spec: ProspectSpec, error: number, classSize: number, board: number) {
  return Math.round(clamp(rng.gauss(beliefOf(spec, classSize) + board, error), 30, 99));
}

export function openDraft(rng: Rng, cls: DraftClass, order: DraftSlot[], userTeamId: string, scoutDays: Record<string, number> = {}, board: Record<string, number> = draftBoard(rng, cls)): DraftState {
  const teamIds = [...new Set(order.map((s) => s.teamId))];
  const pool = cls.prospects.map((spec): Prospect => {
    const player = rollPlayer(rng, spec);
    const seen: Record<string, number> = {};
    for (const id of teamIds) {
      const days = id === userTeamId ? scoutDays[spec.id] ?? 0 : 0;
      const error = id === userTeamId ? Math.max(SCOUT.minError, SCOUT.userError - SCOUT.perScoutDay * days) : SCOUT.aiError;
      const shared = (board[spec.id] ?? 0) * (1 - Math.min(1, days / SCOUT.seeThroughDays));
      seen[id] = seenPeak(rng, spec, error, cls.prospects.length, shared);
    }
    return { spec, player, ovr: nbaOverall(player), seenPeak: seen };
  });
  return { year: cls.year, order, index: 0, pool, picks: [] };
}

// ---------- 지명 ----------

export const AI_PICK = { peak: 0.65, now: 0.35, need: 3 };

// AI 구단의 선택: 전성기 예상 + 당장의 실력 + 얕은 포지션 보강
export function aiChoice(team: Pick<NbaTeam, 'id' | 'players'>, pool: Prospect[]): Prospect {
  const depth = [0, 0, 0, 0, 0, 0];
  for (const p of team.players) depth[p.pos]++;
  const value = (x: Prospect) => AI_PICK.peak * (x.seenPeak[team.id] ?? x.spec.peak) + AI_PICK.now * x.ovr + (depth[x.spec.pos] < 2 ? AI_PICK.need : 0);
  return pool.reduce((best, x) => (value(x) > value(best) ? x : best));
}

function take(state: DraftState, prospect: Prospect) {
  const slot = state.order[state.index];
  state.pool.splice(state.pool.indexOf(prospect), 1);
  state.picks.push({ slot, prospectId: prospect.spec.id });
  state.index++;
  return { slot, prospect };
}

export const draftDone = (state: DraftState) => state.index >= state.order.length || state.pool.length === 0;
export const onTheClock = (state: DraftState) => (draftDone(state) ? null : state.order[state.index]);

// 내 차례(또는 끝)까지 AI 구단의 지명을 진행한다. 돌려주는 값: 이번에 이루어진 지명들
export function advanceDraft(state: DraftState, teams: Record<string, Pick<NbaTeam, 'id' | 'players'>>, userTeamId: string | null) {
  const made: ReturnType<typeof take>[] = [];
  while (!draftDone(state) && state.order[state.index].teamId !== userTeamId) {
    made.push(take(state, aiChoice(teams[state.order[state.index].teamId], state.pool)));
  }
  return made;
}

export function userSelect(state: DraftState, userTeamId: string, prospectId: string) {
  const prospect = state.pool.find((x) => x.spec.id === prospectId);
  if (!prospect || onTheClock(state)?.teamId !== userTeamId) return null;
  return take(state, prospect);
}
// 지명이 끝나고 남은 선수(state.pool)는 자유계약 시장으로 간다 (NbaCareer.freeAgents)
