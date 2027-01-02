// NBA 판(1984~)이 고교 판 위에 더하는 데이터 모양. 설계는 docs/NBA_PLAN.md.
// 경기 엔진(match/)·능력치(Ratings)·전술(Tactics)은 그대로 쓰고, 여기에는 리그·드래프트·계약처럼 프로에만 있는 것을 둔다.
import type { BasePlayer, Player, Ratings, Tactics, TraitKey } from '../types.ts';
import type { LeagueAverages } from './rules.ts';

export interface NbaName { kr: string; en: string }

// ---------- 구단·리그 ----------

export type Conference = 'east' | 'west';
// 2004-05 시즌부터 디비전이 여섯이다 (동부 애틀랜틱·센트럴·사우스이스트, 서부 노스웨스트·퍼시픽·사우스웨스트)
export type Division = 'atlantic' | 'central' | 'midwest' | 'pacific' | 'southeast' | 'northwest' | 'southwest';

// season: 시즌이 시작하는 해 (1984 = 1984-85 시즌). 드래프트 연도와 같다: 1984 드래프트 -> 1984 시즌
export interface FranchiseSpec {
  id: string; // 약칭 (BOS, CHI …). 연고지를 옮겨도 바뀌지 않는다
  city: NbaName;
  name: NbaName;
  conference: Conference;
  division: Division;
  from: number; // 리그에 들어오는 시즌. 1984보다 뒤면 창단 구단 (그해 확장 드래프트)
  moves?: { season: number; city: NbaName; name?: NbaName }[]; // 연고지 이전·개명
  align?: { season: number; conference: Conference; division: Division }[]; // 이 시즌부터 콘퍼런스·디비전이 바뀐다
  tradition?: number; // 구단 수준이 되돌아가는 곳 (0~100, 없으면 50). 세계 팩에서 온다
  look?: import('../world/pack.ts').LookSpec; // 문장의 색과 약칭 (세계 팩)
}

export type TrainingIntensity = 'light' | 'normal' | 'hard';
// 구단의 운영 상태 (trade.ts teamMode): 우승을 노리는가, 중간인가, 재건하는가. 트레이드에서 올해와 앞날의 가치를 다르게 본다
export type TeamMode = 'contend' | 'middle' | 'rebuild';

export interface NbaTeam {
  starts?: import('./cohesion.ts').Starts;
  id: string;
  players: NbaPlayer[];
  tactics: Partial<Tactics>;
  ownTactics?: boolean; // 감독(화면)이 전술을 직접 정했다: 코치진이 다시 짜지 않는다 (league.ts coachTactics)
  lineup?: (string | null)[];
  prestige: number; // 구단 수준 0~100: FA 선호·AI 코치진에 쓴다 (고교 판의 학교 수준과 같은 자리). 성적에 따라 오르내린다
  tradition: number; // 구단 수준이 되돌아가는 곳 (1984년의 수준에서 시작해 우승할 때마다 조금씩 오른다)
  training: TrainingIntensity; // 훈련 강도: 강할수록 선수가 빨리 크고(aging.ts) 더 자주 다친다
  staff: number; // 코치진의 선수 육성 배율 (1이 보통). AI 구단은 구단 수준에서 정한다 (league.ts)
  stash: NbaPlayer[]; // 지명했지만 아직 오지 않은 선수 (해외에서 뛰는 선수 등. arrives 시즌에 합류한다)
  mode?: TeamMode; // 운영 상태 (시즌이 시작할 때와 트레이드 창마다 감독이 정한다)
  dead?: DeadMoney[]; // 방출한 선수에게 남은 연봉 (연봉 총액에 든다. 화면의 감독만 생긴다)
}

// ---------- 선수 ----------

// 고교 판 Player에서 학년(year)과 입학 경위(joined)를 빼고 나이·경력·계약을 더한다.
// 능력치(ratings)는 base + grow × 성장 비중 - decay × 하락 비중에서 나온다 (aging.ts ratingsOf). 성장·하락은 시즌이 끝날 때 한꺼번에 적용한다
export interface NbaPlayer extends Omit<Player, 'year' | 'joined'> {
  plan?: import('./plans.ts').Plan;
  practice?: Partial<Record<keyof typeof import('./plans.ts').DRILLS, number>>;
  minutesPromise?: { team: string; games: number; seconds: number; fulfilled?: boolean };
  lateWarning?: string;
  lastProgress?: { season: number; before: number; after: number; detail: { key: keyof Ratings; delta: number }[] };
  en: string; // 영문 이름
  age: number;
  exp: number; // NBA 경력(년). 0 = 신인
  // 성장 곡선: peak까지 오르고 declineAge부터 내려간다. 이 세계의 peak는 리그에 들어올 때 한 번 정한다 (draft.ts rollPeak)
  curve: { peak: number; peakAge: number; declineAge: number };
  base: Ratings; // 들어올 때의 능력치
  grow: number; // 들어온 뒤의 성장 (능력치 단위, 성장 비중을 곱해 더한다)
  growW?: number[]; // 이 선수의 성장 비중 (player.ts GROW_KEYS 순서). 명세의 grow에서 온다. 없으면 GROW_W
  decay: number; // 나이에 따른 하락 (능력치 단위, 하락 비중을 곱해 뺀다)
  fragile?: number; // 부상 위험 배율 (1이 보통). 부상으로 기대에 못 미친 실존 선수는 높다
  draft?: { year: number; round: number; pick: number; teamId: string }; // 이 세계에서 실제로 뽑힌 자리 (미지명이면 없다)
  realId?: string; // 실존 선수의 데이터 id (생성 선수는 없다)
  real?: { pick?: number; teamId?: string; peak: number; ceiling?: number; retire?: number }; // 실제 역사: 지명, 전성기, 은퇴 나이 (비교·역사를 아는 감독용)
  contract: Contract;
  since: number; // 지금 구단에 온 시즌
  stats: StatTotals; // 이번 시즌 기록 (정규 시즌)
  career: CareerLine[]; // 지난 시즌들의 기록
  honors?: string[]; // 받은 상 ('1986 MVP' …)
  arrives?: number; // 이 시즌에 리그에 들어온다 (지명되고도 해외에 남은 선수)
  scouted?: number; // 지명한 구단이 드래프트 때 본 전성기 예상 (화면에서 '드래프트 때 평가'로 보여 준다)
  byAge?: AgeTendency; // 나이에 따라 바뀌는 숨은 성향 (명세에서 온다. 나이가 오를 때마다 hidden을 고친다)
  ball?: [number, number]; // [볼 점유 필요도, 오프볼 가치] (명세에서 온다. ball.ts)
  devShift?: number; // 육성(출전 시간·훈련·코치)으로 옮겨진 전성기 (aging.ts AGING.potential, ±3 안)
  extraDev?: number; // 이번 시즌 감독의 결정(사건)으로 더한 육성 배율 (people.ts). 시즌이 끝나 성장에 쓰고 지운다
  absence?: 'rest' | 'ban'; // injuredDays가 부상이 아닌 결장이다: 감독이 쉬게 했다, 출전 정지 (people.ts 사건)
  movedFrom?: string[]; // 이번 시즌 트레이드되기 전에 뛴 구단 (시즌이 끝나면 커리어 기록 한 줄의 teams로 넘긴다)
}

// 나이에 따른 숨은 성향: 성향마다 [나이, 값, 나이, 값 …]. 그 사이는 곧게(로그 눈금) 잇고 양끝 밖은 끝값을 쓴다.
// 실제 시즌을 재현하며 시즌마다 맞춘 값(scripts/nba/calibrate-tendencies.ts)을 build-data.ts가 몇 점으로 줄인다
export type AgeTendency = Partial<Record<'shots' | 'threes' | 'fouls', number[]>>;

// 연봉은 그 시즌 샐러리캡에 대한 비율이다 (rules.ts capOf를 곱하면 백만 달러). years: 남은 시즌 수 (이번 시즌 포함)
// ext: 시즌 중에 합의한 연장 (league.ts talkExtension, people.ts의 계약 연장 요청). 지금 계약이 끝나는 오프시즌에 이 계약으로 바뀐다. 트레이드되면 선수와 함께 간다
export interface Contract { salary: number; years: number; rookie?: boolean; ext?: { salary: number; years: number } }
// 방출한 선수에게 남은 연봉 (league.ts releasePlayer). pay: 이번 시즌부터 해마다의 연봉. 오프시즌마다 앞에서 하나씩 줄인다. season: 방출한 시즌
export interface DeadMoney { id: string; name: string; pay: number[]; season: number }

export interface StatTotals {
  gp: number; gs: number; sec: number; pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number;
  orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; pf: number;
}
// teamId: 시즌이 끝날 때의 구단. 시즌 중에 트레이드되었으면 teams에 거친 구단을 차례로 적는다 (기록은 시즌 합계 한 줄)
export interface CareerLine extends StatTotals { season: number; teamId: string; teams?: string[]; age: number; ovr: number; playoffs?: StatTotals }

// ---------- 드래프트 ----------

// 데이터 파일의 드래프트 대상자 한 명. 연도별 풀은 실제 역사 그대로이고, 누가 몇 번째로 뽑는지만 이 세계의 성적이 정한다.
export interface ProspectSpec {
  id: string; // 'jordan-michael-1984'
  name: NbaName;
  pos: number; // 1 PG ~ 5 C
  age: number; // 드래프트 때 나이
  level: number; // 신인 때 종합 능력치 수준
  peak: number; // 전성기 수준 (실제 커리어에서 환산)
  // 드래프트 당시의 기대치. 실제 전성기가 여기에 못 미친 선수(기대만큼 크지 못한 선수)에게만 적는다.
  // 이 세계에서는 기대만큼 클 수도 있다 (draft.ts rollPeak). 없으면 peak와 같다고 본다
  ceiling?: number;
  // 기대에 못 미친 까닭. injury: 부상 (그렉 오든). 전성기는 ceiling으로 두고 대신 잘 다친다: 건강하게 관리하면 기대만큼 큰다
  //                    other: 그 밖 (기량·적응). 새 게임 때 peak와 ceiling 사이에서 정해진다
  shortfall?: 'injury' | 'other';
  peakAge: number;
  declineAge: number;
  consistency: number;
  shots?: number; // 슛 욕심 (숨은 능력치, 없으면 1). 실제 사용률에서 정한다 (src/game/types.ts Hidden)
  steals?: number; // 가로채기 성향 (숨은 능력치, 없으면 1). 실제 스틸 비율에서 정한다 (src/game/types.ts Hidden)
  threes?: number; // 3점 성향 (숨은 능력치, 없으면 1). 실제 3점 시도 비율에서 정한다 (scripts/nba/build-data.ts THREES)
  fouls?: number; // 파울 얻어 내기 (숨은 능력치, 없으면 1). 실제 자유투 시도 비율에서 정한다 (scripts/nba/build-data.ts FOULS)
  byAge?: AgeTendency; // 나이에 따라 바뀌는 숨은 성향. 있으면 위의 값 대신 쓴다 (player.ts ageTendencies)
  blk?: number; // 블록 능력치 (실제 블록 비율에서 환산한 값 그대로. 수준·개성과 따로 둔다. src/game/types.ts Ratings)
  tweaks: Partial<Ratings>; // 포지션 원형에서 벗어나는 개성 (고교 판 PlayerSpec.tweaks와 같은 뜻)
  real?: { pick: number; teamId: string }; // 실제 지명 (그 해의 드래프트 풀에서는 참고·AI 평가용. 없으면 미지명으로 리그에 들어온 선수)
  // 지명되고도 늦게 온 선수가 실제로 합류한 시즌 (예: 사보니스 1986 지명 -> 1995). level은 합류할 때의 수준이다
  arrives?: number;
  trait?: TraitKey; // 성격. 실제 선수는 data-src/overrides.json, 생성 선수는 pool.ts traitFor (성장 평균이 그대로인 분포). 없으면 꾸준함 (people.ts의 traitOf)
  estimated?: true; // NBA 기록이 없어 지명 순위로 추정한 선수 (지명되고도 NBA에서 뛰지 못한 선수 등)
  retire?: number; // 실제로 은퇴한 시즌의 나이 (은퇴한 선수만). 이 세계의 은퇴를 실제 쪽으로 조금 끌어당긴다 (aging.ts)
  // 아직 다 크지 않은 실제 선수 (서른까지의 현역): peak는 지금까지의 기록으로 내다본 기대값이고, outlook은 비슷한 처지였던 선수들이
  // 그 뒤 실제로 닿은 전성기의 분포다 (분위는 pool.ts OUTLOOK.at). 세계마다 그 안에서 하나를 골라 peak로 삼는다 (pool.ts settle)
  outlook?: number[];
  hope?: number; // 로터리 지명자에게 걸렸던 기대. 고른 값이 크게 못 미치면 ceiling이 된다
  expected?: number; // pool.ts가 고른 뒤에 남기는 본디의 기대값 (실제 역사와 견줄 때 쓴다)
  gen?: true; // 이 세계가 만든 선수 (2027년 드래프트부터, pool.ts). 실제 역사가 없다: 선수의 realId·real을 두지 않는다
  mock?: number; // 생성 선수의 예상 지명 순위 (드래프트 평판이 실제 선수의 실제 지명 순위처럼 참고한다. 미지명으로 올 선수는 없다)
  // 성장 비중 (player.ts GROW_KEYS 순서): 들어올 때의 능력치에서 실제 전성기 시즌들의 능력치 모양 쪽으로 자라게 한다 (build-data.ts).
  // 없으면(기록이 없는 선수) 모두 같은 비중(player.ts GROW_W)
  grow?: number[];
  // [볼 점유 필요도, 오프볼 가치] (0~1). 전성기 기록에서 셈한다 (scripts/nba/calibrate-ball.ts). 엔진은 쓰지 않고 화면이 선수 유형을 보이는 데 쓴다 (ball.ts)
  ball?: [number, number];
}

// 1984-85 개막 로스터의 선수 한 명 (data/rosters-1984.ts). level·tweaks는 1984-85 시즌의 실력이고, age는 그 시즌의 나이다
export interface RosterSpec extends Omit<ProspectSpec, 'real' | 'arrives'> {
  teamId: string;
  exp: number; // 1984-85 전까지의 프로 경력(년). ABA 시즌도 센다
  draft?: { year: number; round: number; pick: number; teamId: string }; // 실제로 지명된 자리 (미지명이면 없다)
}

export interface DraftClass {
  year: number;
  prospects: ProspectSpec[]; // 실제 지명자 + 그해 미지명으로 리그에 들어온 선수
}

// 드래프트 방에 올라온 선수: 능력치를 굴려 만든 실제 선수와, 스카우트가 본 값
export interface Prospect {
  spec: ProspectSpec;
  player: BasePlayer;
  ovr: number;
  // 구단이 아는 전성기 예상치. 스카우팅을 하지 않으면 오차가 크다 (고교 판의 '입학 전에는 정확한 능력치를 모른다'와 같은 자리)
  seenPeak: Record<string, number>; // teamId -> 예상 peak
}

export interface DraftSlot {
  round: number;
  pick: number; // 라운드 안 순번
  overall: number; // 전체 순번
  originalTeamId: string; // 성적으로 이 자리를 받은 구단
  teamId: string; // 지금 이 지명권을 가진 구단 (트레이드 전에는 originalTeamId와 같다)
}

export interface DraftState {
  year: number;
  order: DraftSlot[];
  index: number; // 다음에 지명할 자리
  pool: Prospect[]; // 아직 남은 선수
  picks: { slot: DraftSlot; prospectId: string }[];
}

// 전년도 성적 한 줄: 드래프트 순서를 정하는 데 필요한 만큼만
export interface StandingLine {
  teamId: string;
  wins: number;
  losses: number;
  playoff: boolean;
}

// ---------- 트레이드 ----------

// 트레이드 창: 오프시즌(FA 뒤), 시즌 중(정규 시즌의 35%), 트레이드 마감(60%)
export type TradeWindow = 'offseason' | 'midseason' | 'deadline';

// 이루어진 트레이드 한 건 (받은 소식·기록실용). 지명권은 `${year}-${round}-${originalTeamId}`
export interface TradeRecord {
  season: number;
  window: TradeWindow;
  day?: number; // 정규 시즌의 몇째 날 (시즌 중의 트레이드만. 이 값이 생기기 전의 기록에는 없다)
  teams: [string, string];
  players: [string[], string[]]; // players[i]: 구단 i가 보낸 선수 id
  picks: [string[], string[]]; // picks[i]: 구단 i가 보낸 지명권
  names: Record<string, string>; // 선수 id -> 그때의 이름
}

// 오프시즌에 선수가 움직인 일 한 줄 (오프시즌 화면). 이름·나이·종합은 그때의 것이다. 트레이드는 trades, 드래프트 1라운드는 history의 draft에 따로 있다
//   retire 은퇴 · resign 재계약 · leave 계약이 끝나 시장으로(reason: 구단이 붙잡지 않았다 / 선수가 떠났다) · expansion 확장 드래프트로 창단 구단에
//   arrive 지명해 둔 선수가 해외에서 합류 · sign 자유계약으로 입단 · cut 로스터 한도로 방출
export type MoveKind = 'retire' | 'resign' | 'leave' | 'expansion' | 'arrive' | 'sign' | 'cut';
export interface Move {
  kind: MoveKind;
  id: string; name: string; en?: string; pos: number; age: number; ovr: number; exp: number;
  from?: string; // 떠난 구단 (자유계약 시장에서 왔으면 없다)
  to?: string; // 들어간 구단
  contract?: Contract; // 재계약·입단의 새 계약
  reason?: 'team' | 'player' | 'budget' | 'pay'; // leave: 구단이 붙잡지 않았다 / 선수가 다른 곳을 찾았다 / 감독이 붙잡으려 했지만 구단주가 허락하는 연봉 총액을 넘었다 / 감독이 부른 연봉을 받아들이지 않았다
  restricted?: boolean; // resign: 신인 계약이 끝났거나 우선 협상권 시대라 구단이 붙잡으면 남는다
  extended?: boolean; // resign: 시즌 중에 연장에 합의했다 (contract.ext)
  sheet?: boolean; // resign: 제한적 FA가 감독이 부른 연봉을 받아들이지 않아, 다른 구단의 오퍼시트를 맞춰 붙잡았다
}
// 오프시즌 한 번의 기록. season: 그 오프시즌 뒤에 열리는 시즌 (1985 = 1985-86 시즌을 앞둔 1985년 여름)
export interface OffseasonLog { season: number; moves: Move[] }

// ---------- 시즌 ----------

export type SeasonPhase = 'preseason' | 'regular' | 'playoffs' | 'draft' | 'market' | 'offseason'; // market: 화면의 감독이 FA 시장에 제안을 낼 때까지 멈춘 오프시즌 (league.ts openMarket)

export interface Series {
  previous?: Series['last'];
  counter?: import('./seriesPlan.ts').Counter;
  gameFocus?: 'inside' | 'outside'; // 이번 경기만 바꿀 공격 중심
  holdDefense?: boolean; // 이번 경기만 코치의 자동 변경을 취소
  last?: Record<string, ReturnType<typeof import('./seriesPlan.ts').scouting>>;
  round: number; // 1 = 1라운드 … 4 = 파이널
  high: string; // 상위 시드 (홈 어드밴티지)
  low: string;
  wins: [number, number];
  bestOf: 5 | 7;
}

export interface Fixture { day: number; home: string; away: string; score?: [number, number]; playIn?: string }

export interface Record82 { w: number; l: number; confW: number; confL: number; homeW: number; homeL: number; pf: number; pa: number; streak: number }

export interface SeasonAwards {
  mvp?: string; roy?: string; dpoy?: string; finalsMvp?: string; // 선수 id
  allNba: string[][]; // 1~3팀, 각 5명
  leaders: Record<'pts' | 'reb' | 'ast' | 'stl' | 'blk', { id: string; value: number }>;
}

// 한 시즌의 결산 (기록실). 선수 이름은 그때의 것을 함께 적어 둔다 (은퇴한 선수도 읽을 수 있게)
export interface GrowthLine {
  id: string; name: string; en: string; before: number; after: number; minutes: number;
  drafted: boolean; milestone?: string;
  practice: { key: keyof Ratings; delta: number }[];
  days: number;
}

export interface SeasonSummary {
  growth?: { team: string; players: GrowthLine[] };
  season: number;
  standings: (StandingLine & { conference: Conference; seed?: number; round?: number })[]; // round: 플레이오프에서 오른 라운드 (1~4, 우승 5, 못 나가면 없음)
  champion: string;
  runnerUp: string;
  finals: [number, number]; // 우승 팀의 승, 준우승 팀의 승
  awards: SeasonAwards;
  names: Record<string, string>; // 위 기록에 나오는 선수 id -> 이름
  draft?: { pick: number; teamId: string; from?: string; id: string; name: string; realPick?: number }[]; // 그해 드래프트 1라운드 (from: 트레이드로 받은 지명권이면 원래 구단)
  later?: { pick: number; round: number; teamId: string; from?: string; id: string; name: string; realPick?: number }[]; // 2라운드부터 (기록실의 드래프트. 한 경기도 뛰지 못하고 리그를 떠난 선수도 남는다. 이 필드보다 먼저 치른 드래프트는 없다)
}

export interface RetiredPlayer {
  id: string; name: string; en: string; realId?: string;
  from: number; to: number; teams: string[]; // 뛴 시즌, 거친 구단 (순서대로)
  age: number; // 은퇴한 나이 (마지막 시즌의 나이)
  gp: number; pts: number; reb: number; ast: number; peakOvr: number;
  honors: string[]; titles: number;
  draft?: NbaPlayer['draft']; real?: NbaPlayer['real'];
}

// 감독이 결정을 내려야 하는 사건 (people.ts, 계획서 9절). a·b: 주인공 선수 id, day: 생긴 날 (그날 아침)
export type EventKey = 'benchTalk' | 'extraWork' | 'quarrel' | 'media' | 'legend' | 'slump' | 'rookie' | 'ache' | 'late' | 'extension' | 'tradeRequest' | 'ownerCall';
export interface CareerEvent { key: EventKey; a: string; b?: string; day: number }
// 트레이드를 요구한 선수에게 마감까지 트레이드하겠다고 한 약속 (people.ts keepPromise). until: 트레이드 마감 날.
// done: 그 선수가 우리 구단을 떠났다(kept) / 마감이 지나도 남았다(broken). 시즌이 끝나면 지운다
export interface TradePromise { id: string; name: string; season: number; until: number; done?: 'kept' | 'broken' }

// 감독이 정해 둔 재계약 (계약 화면, league.ts offseason). 이번 시즌이 끝나면 계약이 끝나는 우리 선수마다 붙잡거나(연수) 놓아준다.
// 정하지 않은 선수는 구단 프런트가 정한다. season: 정한 시즌 (그 시즌이 끝날 때만 쓴다)
// share: 붙잡을 때 부르는 연봉 (시즌 끝 요구 연봉에 대한 비율, 없으면 1. league.ts NEGO). 낮게 부르면 거절할 수 있고, 높게 부르면 덜 떠난다
// agreed·salary: 예전 저장의 연장 합의 (지금은 contract.ext. 불러올 때 옮긴다, league.ts resumeNbaCareer)
export interface ResignPlan { season: number; plan: Record<string, { keep: boolean; years: number; share?: number; salary?: number; agreed?: boolean }> }
// 이번 시즌에 감독이 먼저 꺼낸 연장 이야기 (league.ts talkExtension). 한 선수에게 한 시즌에 한 번
export interface ExtensionTalks { season: number; tried: string[] }
// 감독이 FA 시장에 낸 제안 (league.ts marketOffer·openMarket). salary는 캡 대비
export interface MarketOffer { id: string; salary: number; years: number }
// season: 시장이 열린 오프시즌 뒤의 시즌. done: 시장이 끝났다 (delegate: 프런트에 맡겼다)
// rng: 시장에서 멈춘 때의 난수 상태 (프런트에 맡기면 멈추지 않았을 때와 같은 시장이 된다)
export interface MarketState { season: number; offers: MarketOffer[]; rng: number; done?: boolean; delegate?: boolean }

// 구단주 (owner.ts, 계획서 11절). tier: 성적 등급 0~6 (30승 미만, 30승 이상, 플레이오프 진출, 2라운드, 콘퍼런스 결승, 파이널, 우승)
// 목표: 개막 전 기대치(전력 0.7, 구단 수준 0.3)의 콘퍼런스 순위로 정한다. rank·of: 콘퍼런스에서의 기대 순위와 구단 수, e: 리그 안의 기대치 (표준 점수)
export interface OwnerGoal { season: number; team: string; tier: number; rank: number; of: number; e: number }
// 시즌이 끝난 뒤 구단주의 평가. grade: 2 크게 넘음, 1 넘음, 0 이룸, -1 조금 못 미침, -2 크게 못 미침. trust: 평가 뒤의 신임
export interface OwnerReview { season: number; team: string; goal: number; result: number; wins: number; losses: number; grade: number; change: number; trust: number; fired?: boolean; pledge?: 'kept' | 'broken' } // pledge: 시즌 중에 구단주에게 목표를 약속했다
// 해임된 감독에게 온 다른 구단의 제안. 고르기 전에는 오프시즌이 열리지 않는다
export interface JobHunt { season: number; from: string; offers: string[] }

// AI 구단이 감독에게 먼저 낸 트레이드 제안 (league.ts rollOffers). give·get·givePicks·getPicks는 우리 쪽에서 본 것이다
// (화면의 제안 TradeOffer와 같은 꼴: give = 우리가 보낼 선수). id는 시즌 안에서 고유하다
export type OfferStatus = 'open' | 'accepted' | 'declined' | 'expired' | 'withdrawn' | 'void';
export interface IncomingOffer {
  id: number;
  partner: string; give: string[]; get: string[]; givePicks: string[]; getPicks: string[];
  day: number; until: number; // 온 날, 답할 수 있는 마지막 날
  mode: TeamMode; // 낼 때 상대의 운영 상태
  status: OfferStatus; // 기다림, 받아들임, 거절, 기한 지남, 상대가 거둬들임(다시 재 보니 손해), 성립하지 않음(선수가 떠났거나 규칙에 걸린다)
}

// 저장되는 커리어 전체. 고교 판 Career와 나란히 두되, 화면이 함께 쓰는 필드(seed·counter·teams·userTeamId·staff·event …)는 이름을 맞춘다.
export interface NbaCareer {
  version: 1 | 2; // 2: 세계 팩으로 시작한 세이브 (pack). 1은 팩이 생기기 전의 세이브로, 실제 팩(real-1984)으로 시작했다
  pack?: { id: string; rev: number }; // 시작한 세계 팩 (RELEASE_PLAN 5.3절). 세이브를 열 때 이 팩을 연다
  seed: number;
  counter: number; // 난수 흐름: 하루를 진행할 때마다 늘린다 (같은 시드·같은 선택이면 같은 세계)
  nextId: number;
  season: number; // 1984 = 1984-85
  phase: SeasonPhase;
  userTeamId: string | null; // 무인 진행이면 null
  teams: Record<string, NbaTeam>;
  freeAgents: NbaPlayer[];
  schedule: Fixture[];
  dayIndex: number; // 다음에 치를 날 (schedule의 day)
  standings: Record<string, Record82>;
  playoffs?: { series: Series[]; round: number; champion?: string; seeds: Record<string, number>; playIn?: Fixture[] };
  draft?: DraftState;
  pickOwners?: Record<string, string>; // `${year}-${round}-${originalTeamId}` -> 지금 가진 구단. 트레이드로 넘어간 지명권만 적고, 그해 드래프트가 끝나면 지운다
  trades?: TradeRecord[]; // 이루어진 트레이드 (trade.ts)
  offseason?: OffseasonLog; // 가장 최근 오프시즌에 선수가 움직인 일 (league.ts offseason·afterDraft가 적는다. 다음 오프시즌이 열리면 바꾼다)
  board?: { year: number; offsets: Record<string, number> }; // 다음 드래프트 풀의 평판 (draft.ts draftBoard). 시즌이 시작할 때 정한다
  history: SeasonSummary[];
  retired: RetiredPlayer[];
  titles: Record<string, number>; // 구단별 우승 횟수 (이 세계)
  lastSeason: number; // 실제 역사 구간의 마지막 시즌 (2026 = 2026-27). 이 시즌의 파이널이 끝나면 결산에서 멈춘다 (finished). 확인 스크립트는 더 일찍 멈추게 줄 수 있다
  finished?: boolean; // 멈췄다: 실제 역사 구간이 끝났거나(이어서 할 수 있다), 해임된 뒤 감독 생활을 끝냈다(ended)
  endless?: true; // 결산에서 멈춘 뒤 이어서 한다 (league.ts continueCareer). 이제 끝이 없다
  averages?: LeagueAverages; // 이번 시즌의 리그 평균 (시즌이 시작할 때 잰다. 저장한 게임을 다시 열 때 엔진 설정을 되살린다)
  postStats?: Record<string, StatTotals>; // 이번 플레이오프의 선수 기록 (시즌이 끝나면 커리어 한 줄로 넘기고 지운다)
  finalsStats?: Record<string, StatTotals>; // 이번 파이널의 선수 기록 (파이널 MVP)
  event?: CareerEvent; // 감독의 결정을 기다리는 사건 (people.ts). 화면은 고르기 전에는 다음 날로 넘기지 않는다
  offers?: IncomingOffer[]; // 이번 시즌에 AI 구단이 감독에게 낸 트레이드 제안 (league.ts). 시즌이 끝나면 지운다
  lastEvent?: { season: number; day: number; key: EventKey }; // 마지막 사건 (같은 사건이 잇따르지 않게, 간격을 두게)
  goal?: OwnerGoal; // 구단주가 정한 올해 목표 (owner.ts). 시즌이 시작할 때 정한다
  resign?: ResignPlan; // 감독이 정해 둔 재계약 (오프시즌의 계약 정리에 쓰고 지운다)
  talks?: ExtensionTalks; // 이번 시즌에 감독이 먼저 연장을 꺼낸 선수
  promise?: TradePromise; // 트레이드를 요구한 선수에게 한 약속 (people.ts)
  ownerCall?: { season: number; pledge?: boolean }; // 이번 시즌 구단주의 압박 (people.ts, 한 시즌에 한 번). pledge: 목표를 약속했다 (못 미치면 평가에서 더 깎인다)
  market?: MarketState; // 이번(또는 지난) 오프시즌의 FA 시장에 감독이 낸 제안과 결과. 다음 오프시즌이 열리면 지운다
  trust?: number; // 구단주의 신임 0~100 (없으면 50). 시즌이 끝날 때 목표와 견줘 오르내린다
  firing?: boolean; // 새 게임에서 '해임 있음'을 골랐다. 없으면 신임이 바닥나도 자리를 지킨다 (이 기능보다 먼저 시작한 저장도 그렇다)
  reviews?: OwnerReview[]; // 해마다의 평가 (맡은 구단이 바뀌어도 이어진다)
  jobs?: JobHunt; // 해임된 뒤 고르기를 기다리는 제안
  ended?: 'quit'; // 해임된 뒤 제안을 받지 않고 감독 생활을 끝냈다 (finished와 함께)
  era: { pace: number; three: number; make: number; two?: number; tov?: number; stl?: number; ast?: number; minutes?: number; ft?: number; orb?: number; blk?: number }; // 시대 양상의 세계별 보정 (rules.ts learnEra)
}
