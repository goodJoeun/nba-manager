// 엔진·리그·화면이 함께 쓰는 데이터 모양 (선수·팀·경기). 고교 판의 캠페인·대회 타입은 3단계에서 지웠다.
// 커리어(NbaCareer, nba/types.ts)는 JSON으로 그대로 저장되므로, 여기 타입을 바꾸면 기존 세이브와의 호환도 함께 따져야 한다.

// ---------- 선수·팀 ----------

export type RatingKey =
  | 'hgt' | 'str' | 'spd' | 'jmp' | 'end' | 'ins' | 'dnk' | 'ft'
  | 'mid' | 'tp' | 'oiq' | 'diq' | 'mdf' | 'tdf' | 'drb' | 'pss' | 'reb';
// 수비 능력치는 셋으로 나뉜다. mdf 대인 수비: 맡은 상대를 1대1로 막는 힘 / tdf 팀 수비: 도움 수비·로테이션 /
// diq 수비IQ: 읽고 예측하는 힘 (스틸·블록 타이밍, 도움 수비 판단). 예전 세이브에는 diq만 있어 불러올 때 채운다 (school.ts upgradeCareer)
// blk 블록: 블록 전용 능력치. NBA 판 선수에게만 있다 (실제 블록 비율에서 환산). 없으면 엔진이 키·점프·수비 능력치로 블록 능력을 셈한다 (고교 판).
// 기본 17종(RatingKey)에 넣지 않은 것은 고교 판의 선수 생성·훈련·화면이 17종에 맞춰져 있어서다. NBA 화면(3단계)에서 수비 능력치 옆에 보여 준다
export type Ratings = Record<RatingKey, number> & { blk?: number };

export type ProgramKey = 'shooting' | 'inside' | 'ballwork' | 'defense' | 'physical' | 'tactics' | 'rest' | 'scout';
export type IntensityKey = 'light' | 'normal' | 'hard';
export type NameStyle = 'kr' | 'jp';

// spread: 5아웃 스페이싱 (골밑·3점 위주) / switch: 스크린마다 수비를 바꿔 맡음 / drop: 빅맨이 골밑까지 물러나 림을 지킴
export type Focus = 'balanced' | 'inside' | 'outside' | 'spread';
export type Defense = 'man' | 'zone' | 'press' | 'switch' | 'drop';

// 선수별 개인 지시
export type OffenseRole = 'aggressive' | 'conservative' | 'three' | 'drive' | 'post' | 'pass';
export type DefenseRole = 'tight' | 'safe';
export interface PlayerRole {
  offense?: OffenseRole;
  defense?: DefenseRole;
}

export interface Tactics {
  pace: number;
  focus: Focus;
  defense: Defense;
  keyPlayerId: string | null; // 에이스 지정
  denyPlayerId: string | null; // 집중 마크
  denyDefenderId?: string | null; // 집중 마크를 맡길 우리 선수. 없거나 코트에 없으면 대상과 같은 자리의 선수가 맡는다
  minutes?: Record<string, number>;
  schemes?: Record<string, 'handler' | 'roller' | 'popper' | 'wing' | 'cutter' | 'hub' | 'anchor' | 'scorer'>;
  roles?: Record<string, PlayerRole>; // 선수 id -> 개인 지시
}

// 경기 엔진이 요구하는 최소한의 선수 정보
export interface BasePlayer {
  id: string;
  name: string;
  pos: number; // 1 PG ~ 5 C
  ratings: Ratings;
}

// 학교에 소속된 선수
export interface Player extends BasePlayer {
  year: number;
  potential: number;
  hidden: Hidden;
  condition: number; // 0~100. 훈련·경기로 떨어지고 휴식으로 회복
  injuredDays: number;
  progress: Partial<Ratings>; // 능력치별 소수점 성장 누적
  focus: ProgramKey | null; // 개인 훈련 메뉴
  fixed?: boolean; // 데이터 파일에 명시된 선수
  trait?: TraitKey; // 성격 (people.ts). 없으면 처음 읽을 때 정한다
  morale?: number; // 사기 0~100, 60이 보통. 내 학교 선수만 변한다
  joined?: { ovr: number; scouted?: boolean; star?: boolean }; // 내 임기 중에 입학한 선수: 입학 때의 종합 능력치와 들어온 경위
}

// 숨은 능력치. consistency = 일관성(기복).
// shots = 슛 욕심: 능력치가 같아도 공격에서 슛을 얼마나 가져가는가의 배율 (1이 보통). 고교 판에는 없다(1).
// NBA 판은 실제 사용률에서 정한다 (scripts/nba/build-data.ts): 패스를 먼저 보는 스타(매직 존슨)는 1보다 작다
// steals = 가로채기 성향: 스틸이 나왔을 때 그 공을 누가 가로챘는가의 배율 (1이 보통). 팀의 스틸 수는 바꾸지 않는다. 고교 판에는 없다(1).
// NBA 판은 실제 스틸 비율에서 정한다: 수비가 좋은 스타라고 스틸을 쓸어 담지 않고, 손질이 좋은 가드(마이클 레이 리처드슨)가 가져간다
export interface Hidden { consistency: number; shots?: number; steals?: number; threes?: number; fouls?: number }

export type TraitKey = 'steady' | 'worker' | 'genius' | 'clutch' | 'moody' | 'leader' | 'lazy' | 'ironman';

export interface Team {
  id: string;
  name: string;
  prestige: number;
  tradition?: number; // 학교의 원래 수준(전통). 해마다 수준이 이 값으로 조금씩 되돌아간다. 없으면(예전 저장) 50
  players: Player[];
  tactics: Partial<Tactics>;
  lineup?: (string | null)[]; // 감독이 직접 정한 선발: 포지션 1~5 자리의 선수 id. 없으면 매일 자동으로 정한다
}

// 경기 엔진의 입력. Team은 그대로 넣을 수 있고, 임시 생성 팀(generateTeam)은 id 없이도 된다.
export interface EnginePlayer extends BasePlayer {
  hidden?: Hidden;
  condition?: number;
  injuredDays?: number;
  morale?: number;
  trait?: TraitKey;
}
export interface EngineTeam {
  response?: BoxTeam['coverage']; // 경기 시작 때 준비한 상대 수비 공략
  helpBias?: number; // 직전 슛 분포를 보고 골밑(+) 또는 외곽(-)으로 기운 도움 수비
  rotationGap?: number; // 정규 시즌 출전 시간으로 가중한 리그 평균 외곽·골밑 수비 차이
  scouting?: Record<string, { share: number; outside: number }>;
  starts?: import('./nba/cohesion.ts').Starts;
  id?: string;
  name: string;
  players: EnginePlayer[];
  tactics?: Partial<Tactics>;
}

// 합성 능력치 (0~1)
export interface Composites {
  ballHandling: number;
  passing: number;
  rim: number;
  post: number;
  mid: number;
  three: number;
  ft: number;
  rebounding: number;
  defInterior: number;
  defPerimeter: number;
  helpInterior: number; // 팀 수비: 동료가 뚫렸을 때 골밑을 메우는 힘
  helpPerimeter: number; // 팀 수비: 외곽 로테이션
  stealing: number;
  blocking: number;
  endurance: number;
  usage: number;
}

// ---------- 경기 ----------

export type ShotType = 'rim' | 'post' | 'mid' | 'three';

export interface StatLine {
  sec: number; pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number;
  orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; pf: number;
}

// 중계 한 줄에 붙는 구조화된 정보. 코트 연출처럼 문장을 해석하지 않고 쓰기 위한 것이다.
export type EventKind = 'shot' | 'block' | 'rebound' | 'ft' | 'foul' | 'steal' | 'turnover' | 'sub' | 'timeout' | 'foulout';
export interface EventInfo {
  action?: '픽앤롤' | '픽앤팝' | '컷인';
  kind: EventKind;
  actor?: string; // 주인공 선수 id (슛한 선수, 리바운드한 선수, 스틸한 선수, 들어온 선수 ...)
  other?: string; // 상대역 (블록당한 슈터, 공을 뺏긴 선수, 나간 선수)
  assist?: string;
  shot?: ShotType; // 슛·블록, 또는 슛하다 얻은 자유투의 슛 종류
  made?: boolean;
  offensive?: boolean; // 공격 리바운드
  attempts?: number; // 자유투 시도
  makes?: number; // 자유투 성공
}

export interface LogEvent {
  period: number;
  clock: string;
  team: string;
  text: string;
  score: string;
  side: number; // 이 줄의 주인공 팀 (0 홈, 1 원정)
  at: number; // 경기 시작부터 흐른 시간(초)
  info?: EventInfo;
}

export interface StepResult {
  events: LogEvent[];
  periodEnded: boolean;
  finished: boolean;
  offense: number; // 이번 공격권의 공격 팀 (0 홈, 1 원정)
  elapsed: number; // 이번 공격권에 흐른 경기 시간(초)
}

export interface GameOptions {
  seed?: number;
  log?: boolean;
  manual?: [boolean, boolean]; // 직접 지휘하는 쪽 [홈, 원정]
  prep?: [number, number]; // 경기 전 상대 분석으로 얻은 보너스 [홈, 원정]. 이 경기에서만 능력치(키 제외)에 더한다
  neutral?: boolean; // 중립 구장: 홈 이점(TUNING.homeMake)을 주지 않는다
  tuning?: Record<string, unknown>; // 이 경기에서만 덧입히는 조정 계수 (engine.ts TUNING의 일부. 예: 플레이오프의 교체 기준)
}

export interface PlayerView {
  id: string;
  name: string;
  pos: number;
  ovr: number;
  energy: number; // 0~100
  pf: number;
  pts: number;
  out: boolean; // 퇴장·부상으로 더는 뛸 수 없음
}

export interface TeamView {
  id: string | undefined;
  name: string;
  score: number;
  tactics: Tactics;
  auto: boolean;
  teamFouls: number;
  timeoutsLeft: number;
  run: number;
  court: PlayerView[];
  bench: PlayerView[];
}

export interface GameView {
  period: number;
  clock: number;
  finished: boolean;
  teams: TeamView[];
}

export interface BoxPlayer extends StatLine {
  id: string;
  name: string;
  pos: number;
  ovr: number;
  starter: boolean;
}

export interface BoxTeam {
  coverage?: Defense | 'deny';
  response?: Defense | 'deny';
  attempts?: Record<ShotType, number>;
  id: string | undefined;
  name: string;
  score: number;
  possessions: number;
  subs: number;
  players: BoxPlayer[];
}

export interface GameResult {
  finished: boolean;
  periods: number;
  score: { home: number; away: number };
  winner: 'home' | 'away';
  box: BoxTeam[];
  log: LogEvent[];
}
