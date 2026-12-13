// 사용법: node scripts/nba/build-data.ts [--report]
// data-src/의 CSV(extract.ts가 만든 기록)와 overrides.json(손 보정)을 읽어 게임 데이터 파일을 만든다:
//   src/game/nba/data/rosters-1984.ts   1984-85 개막 로스터 (23개 구단 × 12명)
//   src/game/nba/data/draft-YYYY-YYYY.ts 연도별 드래프트 풀 (1985~2026, 10년 안팎씩 나눈 파일. draft-classes.ts가 모은다)
//
// 기록 -> 능력치 (docs/NBA_PLAN.md 13.3):
//   1) 목표 종합: 영향력(BPM과 WS/48의 평균) + 출전 시간 + 수상. 출전이 적은 시즌은 교체 선수 수준 쪽으로 당긴다
//   2) 개성: 능력치마다 근거 기록을 같은 시즌·같은 포지션의 리그 분포에서 z점수로 바꿔 섞는다. '그 시대에서 얼마나 뛰어났는가'다
//   3) 키·자유투·지구력·패스·리바운드·3점슛은 실제 기록에서 바로 정한다. 나머지는 '수준 + 포지션 원형 + 개성'이고, 종합(overall)이 1)에 맞도록 수준을 찾는다.
//      능력치의 상한은 99다 (draft.ts RATING_MAX). 3점을 얼마나 자주 쏘는지는 숨은 능력치 threes가 실제 시도 비율을 따르게 한다 (THREES)
//   4) 성장 곡선: 시즌별 목표 종합 가운데 가장 좋았던 세 시즌의 평균 = peak, 그 나이 = peakAge,
//      peak-3 아래로 내려가기 시작한 나이 = declineAge
//      성장 비중(grow): 가장 좋았던 세 시즌의 개성으로 전성기(peak)의 능력치를 따로 풀고, 들어올 때의 능력치에서 그쪽으로 자라게 한다.
//      들어올 때의 모양 그대로 키우면 슛을 못 쏘던 신인(야니스)도 슈터처럼 자라고, 신인 때 평범했던 장기(커리의 3점)는 묻힌다
//   5) 기대치(ceiling): 로터리 지명자 가운데 실제 전성기가 그 순위의 기대에 크게 못 미친 선수. 까닭은 결장으로 가른다
//   6) 아직 전성기가 오지 않은 최근 선수: 리그 전체의 '나이별 한 해 성장'으로 전성기를 내다보고, 기록이 적으면 지명 순위의 기대치와 섞는다
// 지명되고도 NBA에서 뛰지 못한 선수는 지명 순위의 기대치에서 조금 낮게 추정한다 (estimated). 렌 바이어스처럼 기대가 컸던 선수는 손 보정.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCsv } from './csv.ts';
import { DATA_DIR, FIRST_POOL, LAST_POOL, LATE_MIN_MINUTES } from './extract.ts';
import { derive, toLine, type Derived, type SeasonLine, type StatKey } from './stats.ts';
import { ARCHETYPE, RATING_KEYS } from '../../src/game/team/generate.ts';
import { composites, TUNING } from '../../src/game/match/engine.ts';
import { applyNbaRules, eraOf, NBA_1984 } from '../../src/game/nba/rules.ts';
import { RATING_MAX } from '../../src/game/nba/draft.ts';
import { GROW_KEYS, GROW_W, nbaOverall as overall, reachOvr } from '../../src/game/nba/player.ts';
import type { AgeTendency } from '../../src/game/nba/types.ts';
import type { NbaPlayer } from '../../src/game/nba/types.ts';
import type { RatingKey, Ratings, TraitKey } from '../../src/game/types.ts';
import type { ProspectSpec, RosterSpec } from '../../src/game/nba/types.ts';

applyNbaRules(); // 종합을 경기 때와 같은 식으로 셈한다 (리바운드 능력에서 리바운드 능력치의 몫 reboundSkill)
const OUT_DIR = join(import.meta.dirname, '../../src/game/nba/data');
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// ---------- 1) 목표 종합 ----------
// 영향력: BPM과 (WS/48 - 0.100) × 50의 평균. 둘 다 '리그 평균보다 100포제션(48분)당 얼마나 나은가'에 가까운 단위다.
// BPM은 1980년대 빅맨을, WS는 출전 시간이 많은 선수를 덜 쳐주는 쪽이라 섞어 쓴다.
// 영향력 -> 종합 (사이는 직선). 1984-85 기준 벤치 60 안팎, 주전 70대, 올스타 85 이상, MVP 95 안팎 (13.4절)
export const OVR_CURVE: [number, number][] = [[-6, 53], [-3, 61], [-1.5, 67], [0, 72], [1.5, 77], [3, 83], [4.5, 87], [6, 90], [8, 93], [10, 96], [13, 99]];
export const MPG = { per: 0.2, pivot: 24, max: 2.5 }; // 출전 시간: 감독이 얼마나 믿고 썼는가 (기록에 안 잡히는 수비·신뢰)
export const SHRINK = { minutes: 500, prior: -3 }; // 출전 시간이 적은 시즌은 교체 선수 수준(prior) 쪽으로 당긴다
const AWARD_FLOOR: Record<string, number> = { allNba1: 5.5, allNba2: 4.5, allNba3: 3.5, allStar: 2.5 }; // 그 시즌 이 상을 받았으면 영향력이 적어도 이만큼
const AWARD_BONUS: Record<string, number> = { allDef1: 0.6, allDef2: 0.3, mvp: 1 }; // mvp는 투표 점유율 1.0당

// ---------- 2) 개성 ----------
const SCALE = 8; // 근거 기록의 z점수 1.0 = 능력치 8
const TWEAK_CAP = 22;
// 전문 능력치(점프): 엔진에서 블록·리바운드에 쓰인다 (NBA 판은 블록·리바운드를 각자의 능력치로 셈해 지금은 골밑슛·도움 수비에 남는다).
// 다른 능력치처럼 수준을 그대로 따라가면 스타는 점프도 99에 가까워진다. 그래서 수준은 anchor를 넘는 부분의 gain만큼만 반영하고, 대신 근거 기록을 scale배로 크게 읽는다.
// 같은 까닭으로 리바운드·패스·블록·지구력은 수준과 따로, 실제 기록에서 바로 정한다 (아래 REB·AST·BLK·END)
export const SPEC = {
  anchor: 66, scale: 1.5, cap: 36,
  keys: { jmp: { gain: 0.6, archetype: true } } as Partial<Record<RatingKey, { gain: number; archetype: boolean }>>,
};
// 슛 욕심(숨은 능력치 shots): 엔진은 코트의 다섯 명에게 슛을 (usage)^usagePower × shots 비율로 나눈다 (usage는 능력치에서 나온다. NBA 판 usagePower는 rules.ts).
// 실제 사용률은 12%~33%로 벌어지고 능력치와 꼭 같이 가지 않으므로(패스를 먼저 보는 매직 존슨, 득점을 몰아 하는 버나드 킹),
// shots = (사용률 / 평균)^exp ÷ usage³ 로 두어 같은 코트에서 슛 비중이 실제 사용률을 따르게 한다. 평균이 1이 되게 맞추고 범위를 묶는다
export const SHOTS = { usgMean: 19, exp: 1.4, min: 0.3, max: 3 };
// 가로채기 성향(숨은 능력치 steals): 엔진은 스틸한 선수를 (스틸 능력)³ × steals 비율로 고른다. 스틸 능력은 스피드·수비IQ·대인 수비라
// 수준이 높은 선수(조던, 버드, 모제스 말론)가 실제보다 많이 가로챈다. steals = (스틸 비율 / 평균)^exp ÷ (스틸 능력)³ 로 두어
// 코트의 다섯 명 가운데 누가 가로채는지가 실제 스틸 비율을 따르게 한다. 팀의 스틸 수(턴오버 가운데 스틸의 몫)는 바뀌지 않는다
export const STEALS = { stlMean: 1.6, exp: 1, min: 0.2, max: 5, minutes: 400 };
type FixedKey = 'hgt' | 'ft' | 'end' | 'pss' | 'reb' | 'tp';
type Signal = StatKey | 'wt' | 'stopper' | 'usgAll' | 'blkAll';
// 리그 전체(모든 포지션)와 견주는 신호 -> 근거 기록
const ALL: Partial<Record<Signal, StatKey>> = { usgAll: 'usgp', blkAll: 'blkp' };
// 능력치마다 근거 기록과 무게. wt = 키에 비해 무거운 정도, stopper = 외곽(1~3번)은 스틸, 골밑(4~5번)은 블록,
// usgAll = 사용률을 같은 포지션이 아니라 리그 전체와 견준 값 (센터는 대체로 윙보다 덜 쏜다).
// 실제 기록에서 바로 정하는 능력치(키·자유투·지구력·패스·리바운드·3점슛)는 여기에 없다 (makeRatings의 fixed).
// 3점슛은 기록이 없는 선수(추정)만 이 신호로 정한다 (tp)
const SIGNALS: Record<Exclude<RatingKey, FixedKey>, [Signal, number][]> & { tp: [Signal, number][] } = {
  str: [['wt', 0.5], ['ftr', 0.25], ['orbp', 0.25]],
  spd: [['stlp', 0.45], ['wt', -0.3], ['fta36', 0.25]],
  jmp: [['blkAll', 0.45], ['blkp', 0.25], ['orbp', 0.3]], // 엔진에서 점프는 블록과 리바운드에 쓰인다. 블록은 리그 전체와 견준 값을 더 크게 본다 (마크 이튼)
  ins: [['fg2p', 0.45], ['fta36', 0.3], ['pts36', 0.25]],
  dnk: [['fta36', 0.35], ['fg2p', 0.35], ['orbp', 0.3]],
  mid: [['ftp', 0.45], ['fg2p', 0.25], ['pts36', 0.3]],
  tp: [['fg3a36', 0.4], ['fg3p', 0.3], ['ftp', 0.3]],
  oiq: [['ts', 0.45], ['astTov', 0.35], ['usgAll', 0.2]],
  diq: [['dbpm', 0.35], ['stlp', 0.25], ['blkp', 0.2], ['dws48', 0.2]],
  mdf: [['dbpm', 0.5], ['stopper', 0.3], ['dws48', 0.2]],
  tdf: [['dws48', 0.4], ['dbpm', 0.35], ['blkp', 0.25]],
  drb: [['usgp', 0.4], ['astp', 0.35], ['tovp', -0.25]],
};
const LEAGUE_WIDE: Signal[] = Object.keys(ALL) as Signal[];
// 수비 수상은 기록에 잘 안 잡히는 수비를 보탠다 (z점수 단위). dpoy는 투표 점유율 1.0당
const DEF_AWARD: Record<string, number> = { allDef1: 1.2, allDef2: 0.8, dpoy: 1.5 };
const DEF_KEYS: RatingKey[] = ['diq', 'mdf', 'tdf'];
// 수비(수비IQ·대인 수비·팀 수비)는 수준과 따로, 실제 수비 기록(위 SIGNALS의 z점수)과 수비 수상에서 바로 정한다: mean + per × 신호.
// 수준을 따라가게 두면 공격으로 종합이 높은 선수(커리)도 수비가 올스타급이 된다. 출전이 적으면 신호가 0 쪽으로 줄고, 그만큼 prior 아래로 당긴다
export const DEF = { mean: 68, per: 9, prior: 10 };
// 성공률은 시도가 적으면 리그 평균 쪽으로 당겨서 본다 (시도 K개만큼 평균을 섞는다)
const PCT_PRIOR: Partial<Record<StatKey, { made: keyof SeasonLine; att: keyof SeasonLine; k: number }>> = {
  ftp: { made: 'ftm', att: 'fta', k: 40 }, fg3p: { made: 'fg3m', att: 'fg3a', k: 30 }, fg2p: { made: 'fg2m', att: 'fg2a', k: 60 },
};
const Z_SHRINK = 400; // 출전 시간이 적으면 개성도 0 쪽으로 당긴다

// 블록 능력치: 실제 블록 비율(코트에 있는 동안 상대 2점슛 가운데 블록한 비율, %)에서 바로 정한다.
// 엔진은 코트의 다섯 명에게 블록을 (블록 능력)^blockPower 비율로 나누므로, 능력치 = top × (비율 / max)^(1/exp) 로 두면 블록 수가 실제 비율을 따른다 (exp = 엔진의 blockPower 4).
// 예: 8%(마크 이튼) 99, 2.7%(센터 평균) 75, 1.2%(리그 평균) 62, 0.35%(포인트가드 평균) 45. 출전이 적으면 포지션 평균 쪽으로 당긴다
export const BLK = { top: 99, max: 8, exp: 4, minutes: 400, floor: 25 };
// 지구력: 실제 평균 출전 시간에서 바로 정한다 (20분 70, 30분 85, 39분 98). 엔진에서 지구력은 얼마나 오래 뛰는지를 정하므로,
// 수준을 따라가게 두면 종합이 낮은데 오래 뛴 선수(벅 윌리엄스 38.8분)가 일찍 지친다. 출전 경기가 적으면 prior분 쪽으로 당긴다
export const END = { base: 40, perMin: 1.5, prior: 18, games: 20 };
// 패스 능력치: 실제 어시스트 비율(코트에 있는 동안 동료의 야투 가운데 어시스트한 비율, %)에서 바로 정한다 (블록과 같은 방식).
// 엔진은 어시스트를 (패스 능력치)^assistPower 비율로 나누므로 능력치 = top × (비율 / max)^(1/exp) 로 둔다 (exp = NBA 규칙의 assistPower).
// 수준을 따라가게 두면 수준 높은 득점원(조던, 버드)이 포인트가드만큼 어시스트를 한다
export const AST = { top: 99, max: 45, exp: 4, minutes: 400, floor: 30 };
// 리바운드 능력치: 실제 리바운드 비율(코트에 있는 동안 잡을 수 있었던 리바운드 가운데 잡은 비율, %)에서 바로 정한다 (블록·패스와 같은 방식).
// NBA 규칙은 리바운드 능력을 이 능력치로만 셈하고(reboundSkill 1) 리바운드를 (능력)^reboundPower 비율로 나누므로, exp = reboundPower면 리바운드 수가 실제 비율을 따른다.
// 수준을 따라가게 두면 수준 높은 빅맨(테리 커밍스 88)이 리바운드 전문가(마크 이튼 74)보다 많이 잡는다. 예: 19.7%(모제스 말론) 98, 17%(이튼) 94, 13.5%(카림 압둘자바) 87, 6%(포인트가드) 66
export const REB = { top: 99, max: 20, exp: 3, minutes: 400, floor: 30 };
// 키: 79인치(6'7") = 72, 1인치당 4.2. 포지션 원형의 키 보정(PG -20 … C +18)과 같은 기울기다
export const HGT = { at: 79, base: 72, perInch: 4.2 };
// 자유투: 엔진의 성공률이 0.4 + 0.5 × 능력치이므로 실제 성공률에서 바로 거꾸로 푼다
export const FT = { prior: 0.73, k: 40 };
// 3점슛: 1980년대 선수는 3점을 거의 쏘지 않았고 연습하지도 않았다. 기준 시즌이 이 해 이하면 이만큼 낮춘다
const TP_ERA: [number, number][] = [[1986, -14], [1989, -10], [1993, -6], [1996, -2]];
const tpEra = (season: number) => TP_ERA.find(([s]) => season <= s)?.[1] ?? 0;
// 3점슛 능력치: 수준과 따로, 실제 3점 성공률이 그 시즌 리그 평균보다 얼마나 나았는가(실력)에서 바로 정한다 (자유투·패스·리바운드와 같은 방식).
// 수준을 따라가게 두면 종합이 높은 선수는 슛을 못 쏴도(야니스 29%) 3점 능력치가 리그 평균을 넘고, 스타들의 3점 성공률이 모두 36~38%로 뭉친다.
//   실력 = (리그 평균보다 더 넣은 3점 + k개만큼의 사전값) / (시도 + k). 3점은 시도 수백 개로도 운이 크다
//          (1997년 이후 커리어 3점 1500개 이상 339명: 리그 대비 성공률의 표준편차 2.5%p, 그 가운데 운이 1%p 안팎)
//   사전값 = ft × (자유투 성공률 - 리그) + vol × ln(3점 시도 비율의 리그 대비 오즈비). 자유투가 1%p 나으면 3점도 0.22%p 낫다 (같은 339명의 회귀).
//          3점을 리그보다 훨씬 덜 쏘는 선수(샤킬 오닐)는 못 쏘는 선수다
//   능력치 = mean + per × 실력(%p) + 시대 보정(TP_ERA). 엔진에서 3점 능력치 4는 성공률 약 1%p다 (rules.ts threeShooter)
export const TP = { mean: 60, per: 4, k: 400, ft: 0.22, vol: 0.01, volMin: -3, volMax: 1.5, min: -0.12, max: 0.1 };
// 3점 성향 (숨은 능력치 threes): 엔진은 슛 종류를 (시대 비중) × (그 슛의 능력)^2.5 × (주무기 대비)^3 비율로 고른다 (engine.ts chooseShot).
// 능력만으로 고르면 3점을 잘 넣는 선수와 많이 쏘는 선수가 같아진다: 커리·하든·릴러드가 실제의 두 배(경기당 15개 넘게)를 쏜다.
// threes = (실제 3점 시도 비율의 리그 대비 오즈비)^exp ÷ (능력치로 본 3점의 오즈)로 두어 3점을 고를 오즈가 실제를 따르게 한다.
// 그래서 threes는 '3점을 좋아하는 정도'가 아니라 능력치에 대한 보정이다: 커리는 능력이 이미 3점 쪽이라 작고, 야니스는 3점 능력이 낮아도 가끔 쏘므로 크다 (shots와 같다).
// 기록이 적은 선수는 보정을 1(능력치대로) 쪽으로 당긴다: 줄이는 보정은 ln(threes) × 야투 / (야투 + shrink), 늘리는 보정은 3점 시도 / (3점 시도 + att).
// 3점을 거의 안 쏜 센터(마크 웨스트)는 능력치대로 거의 안 쏘고, 실제로 쏜 선수(마누트 볼, 마이클 쿠퍼)만 능력치보다 많이 쏜다.
// 눈금은 1984-85 로스터가 (출전 시간 가중으로) 실제 1984-85 리그의 3점 시도 비율만큼 쏘게 맞춘다.
// 다음 시즌부터는 세계마다 지난 시즌의 실제 기록으로 3점 비중을 고친다 (rules.ts learnEra)
export const THREES = { exp: 1, fgaK: 20, shrink: 300, att: 30, min: 0.05, max: 20 };
// 파울 얻어 내기 (숨은 능력치 fouls): 엔진은 슛 종류마다 같은 확률로 슈팅 파울을 준다 (engine.ts shot.foul). 그래서 자유투 시도는 슛의 섞임만 따르고,
// 점퍼로도 자유투를 많이 얻던 선수(조던 야투 대비 0.43, 리그 0.33)가 실제보다 덜 넣는다. fouls는 슈팅 파울 확률에 곱하는 보정이다:
// fouls = (실제 자유투 시도 비율의 리그 대비 배율)^exp ÷ (능력치·3점 성향으로 본 슈팅 파울 확률의 리그 대비 배율). 신인은 전성기 무렵으로 잰다 (shots와 같다).
// 시도가 적은 선수는 배율을 1 쪽으로 당긴다 (자유투 k개만큼 리그 평균을 섞는다). 1984-85 로스터의 슈팅 파울 수가 그대로가 되게 눈금을 맞춘다.
// exp가 1보다 큰 것은 엔진의 자유투 가운데 슈팅 파울이 아닌 것(팀 파울 보너스)이 선수와 상관없이 나뉘기 때문이다.
// pos: 슛 고르기 식에 없는 풋백(공격 리바운드를 곧바로 올려놓는 골밑슛)이 빅맨의 자유투를 늘린다. 포지션 1칸마다 이만큼 슈팅 파울 확률을 더 높게 본다
// (스타 26명을 세계 8개에서 잰 이 세계/실제 자유투: 가드 0.8쯤, 빅맨 1.1쯤)
export const FOULS = { exp: 1.3, k: 40, min: 0.3, max: 3, pos: 0.13 };
// 나이에 따른 숨은 성향 (명세의 byAge): 위의 셈은 전성기 무렵의 한 값이라, 자라며·늙으며 바뀌는 쏘는 양을 담지 못한다
// (실제 시즌 재현에서 36분당 야투 시도가 19~22세 -2.1개, 34세 넘어 +1.3개). calibrate-tendencies.ts가 실제 시즌을 재현하며 시즌마다 맞춘 값을
// 나이마다 모아(한 살·두 살 차이의 나이를 near만큼 섞고, 선수 평균을 prior분만큼 섞는다) 직선에서 tol(로그 눈금) 넘게 벗어나는 나이만 남긴다 (많아야 max개).
// 시즌마다 맞춘 값은 그 시즌의 동료·능력치에 맞춘 값이라 해마다 크게 출렁인다 (슛 욕심이 이듬해 로그 눈금 표준편차 0.6. 폴 피어스 27~30세 0.50 → 1.57 → 1.05 → 0.28).
// 이것을 그대로 따르면 세계에서 한 선수의 36분당 야투 시도가 해마다 실제의 두 배로 흔들리고(로그 표준편차 0.26, 실제 0.14) 스타의 슛 몫이 지나치게 몰리는 시즌이 생긴다.
// 그래서 가까운 나이를 넓게 섞어 선수의 결(나이에 따른 흐름)만 남긴다. 해마다의 사정(동료·역할)은 세계가 따로 만든다
// 모든 나이가 평균에서 tol 안이면 한 값으로 쓴다. 손 보정(overrides)이 있는 성향은 그 값을 평생 쓴다
// 볼 점유 필요도(hold)와 오프볼 가치(offBall): 전성기(24~30세) 기록에서 셈한 값 (scripts/nba/calibrate-ball.ts --write, NBA_PLAN 5.1절).
// 엔진은 쓰지 않고 화면이 선수 유형과 선발의 짜임을 보이는 데 쓴다 (src/game/nba/ball.ts)
export const BALL = join(import.meta.dirname, '../../data-src/ball.json');
export const TENDENCIES = join(import.meta.dirname, '../../data-src/tendencies.json');
export type TendPoint = [number, number, number, number, number, number]; // [시즌, 나이, 가중치(분), shots, threes, fouls]
export const AGE_FIT = { near: [0.6, 0.3], prior: 1000, tol: 0.08, max: 5 };
export function ageCurve(xs: { age: number; w: number; v: number }[]): number[] {
  const by = new Map<number, { w: number; l: number }>();
  for (const x of xs) {
    const e = by.get(x.age) ?? { w: 0, l: 0 };
    e.l = (e.l * e.w + Math.log(x.v) * x.w) / (e.w + x.w); e.w += x.w;
    by.set(x.age, e);
  }
  const ages = [...by.keys()].sort((a, b) => a - b);
  const W = ages.reduce((s, a) => s + by.get(a)!.w, 0);
  const mean = ages.reduce((s, a) => s + by.get(a)!.w * by.get(a)!.l, 0) / W;
  const sm = ages.map((a) => {
    let sw = AGE_FIT.prior, sl = AGE_FIT.prior * mean;
    for (const b of ages) {
      const k = a === b ? 1 : (AGE_FIT.near[Math.abs(a - b) - 1] ?? 0);
      sw += k * by.get(b)!.w; sl += k * by.get(b)!.w * by.get(b)!.l;
    }
    return sl / sw;
  });
  const r2 = (l: number) => Math.round(100 * Math.exp(l)) / 100;
  if (sm.every((l) => Math.abs(l - mean) <= AGE_FIT.tol)) return [ages[0], r2(mean)];
  const keep = [0, ages.length - 1];
  while (keep.length < AGE_FIT.max) {
    let worst = -1, dev = AGE_FIT.tol;
    for (let j = 0; j < keep.length - 1; j++) {
      const a = keep[j], b = keep[j + 1];
      for (let i = a + 1; i < b; i++) {
        const t = (ages[i] - ages[a]) / (ages[b] - ages[a]);
        const d = Math.abs(sm[i] - (sm[a] * (1 - t) + sm[b] * t));
        if (d > dev) { dev = d; worst = i; }
      }
    }
    if (worst < 0) break;
    keep.push(worst); keep.sort((a, b) => a - b);
  }
  return keep.flatMap((i) => [ages[i], r2(sm[i])]);
}

// ---------- 4·5) 곡선, 기대치, 추정 ----------
const CEILING_GAP = 7; // 실제 전성기가 순위 기대보다 이만큼 낮은 로터리 지명자에게 기대치를 적는다
const ESTIMATE = { level: -4, peak: -6, minLevel: 48, minPeak: 52 }; // NBA에서 못 뛴 지명자: 순위 기대치보다 이만큼 낮게
const FRESH_FROM = 2025; // 이 해부터의 지명자는 NBA 기록이 없거나 짧아도 '못 뛴 선수'가 아니라 '아직 모르는 선수'다: 순위 기대치를 깎지 않는다
const FIT_YEARS = [1976, 2014]; // 순위 -> 기대치를 맞출 때 쓰는 지명 연도 (커리어가 끝났거나 전성기를 지난 선수)
// 아직 뛰는 선수(마지막 시즌이 activeFrom 이후): until세 전이면 전성기를 내다본다. 한 시즌 출전 minutes분 이상인 시즌이 seasons개면 기록만 믿는다
const PROJECT = { activeFrom: 2025, until: 27, minutes: 500, seasons: 4, damp: 0.95, minDecline: 31 }; // damp: 처음 2~4시즌으로 내다본 전성기가 실제보다 평균 1 안팎 낮아(--backtest) 거의 그대로 더한다
// 내다본 전성기의 흩어짐(outlook): 내다본 값 하나는 기대값이라, 그대로 쓰면 최근 풀에서 스타가 실제의 절반만 나온다. 그래서 그때 비슷한 처지였던
// 선수들(from~to년 지명, 처음 k시즌까지만 있다고 친 것)이 그 뒤 실제로 얼마나 컸는지의 분포를 함께 적고, 이 세계의 값은 세계마다 그 안에서 고른다 (src/game/nba/pool.ts).
// 스물일곱을 넘겨 더 내다보지 않는 선수도 until세까지는 몇 해 더 좋은 시즌이 남아 있다 (그때까지 80~85였던 선수의 전성기는 27세에서 평균 2.1, 28세에서 1.1, 29세에서 0.8 더 오른다).
// 처지: 나이, 출전이 충분했던 시즌의 수, 내다본 전성기, 내다본 전성기와 이미 보여 준 수준의 차이. scale로 나눈 거리가 가까운 near명을 쓴다
const OUTLOOK = {
  from: 1996, to: 2014, until: 31, near: 80,
  scale: { age: 1.5, big: 1, peak: 6, gap: 3 },
  at: [0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98], // 적는 분위. 게임은 사이를 직선으로 잇는다 (pool.ts OUTLOOK_AT과 같아야 한다)
  byPick: 0.35, // 아직 기록이 없는 지명자: 지명 순위의 로그가 이만큼 안인 선수들의 실제 전성기를 그대로 쓴다
};
const GROWTH_PAIR_MP = 800; // 나이별 성장을 잴 때 두 시즌 모두 이만큼은 뛴 선수만 본다
// 성장 비중: 자기 전성기 모양 쪽으로 자라는 몫(own)과 모두 같은 비중(GROW_W)의 몫. own이 1이면 전성기 모양만 따른다.
// 전성기가 실제보다 높게 정해진 세계(±2, 기대치)에서도 한두 능력치만 치솟지 않게 조금 섞는다.
// 들어올 때와 전성기의 차이가 평균 minGap보다 작으면(신인 때 이미 전성기였던 선수) 모두 같은 비중을 쓴다.
// 기록에서 바로 정하는 능력치 가운데 held는 전성기 종합에 닿을 때 전성기의 값에 멈추게 비중을 다시 맞춘다 (growthOf).
// 패스·리바운드는 종합에 들어, 묶으면 상한(99)에 닿는 스타가 전성기 종합에 못 닿는다 (조던 99 -> 94)
const GROWTH = { own: 0.8, minGap: 2, seasons: 3, held: ['ft', 'end', 'tp', 'blk', 'diq', 'mdf', 'tdf'] as (typeof GROW_KEYS)[number][] };
const POS_HEIGHT = [0, 74, 77, 79, 81, 83];

// ---------- 데이터 읽기 ----------
interface PlayerRow {
  id: string; en: string; kr: string; set: string; team: string; birth: string; ht: number | null; wt: number | null; pos: number | null;
  draft: { year: number; round: number; pick: number; teamId: string } | null; debut: number | null; last: number | null; exp: number;
}
interface Override {
  trait?: TraitKey; ratings?: Partial<Ratings>; ovr?: number; peak?: number; peakAge?: number; declineAge?: number;
  ceiling?: number; shortfall?: 'injury' | 'other'; pos?: number; ht?: number; consistency?: number; shots?: number; steals?: number; threes?: number; fouls?: number; ball?: [number, number];
  estimate?: { level: number; peak: number }; note?: string;
}

const n = (v: string) => (v === '' ? null : Number(v));
const players: PlayerRow[] = readCsv(join(DATA_DIR, 'players.csv')).map((r) => ({
  id: r.id, en: r.en, kr: r.kr, set: r.set, team: r.team, birth: r.birth, ht: n(r.ht), wt: n(r.wt), pos: n(r.pos),
  draft: r.draft_year ? { year: Number(r.draft_year), round: Number(r.draft_round), pick: Number(r.draft_pick), teamId: r.draft_team } : null,
  debut: n(r.debut), last: n(r.last), exp: Number(r.exp || 0),
}));
export const seasonsOf = new Map<string, SeasonLine[]>();
for (const line of readCsv(join(DATA_DIR, 'seasons.csv')).map(toLine)) {
  (seasonsOf.get(line.id) ?? seasonsOf.set(line.id, []).get(line.id)!).push(line);
}
// 요즘 데뷔해 아직 자리를 잡지 않은 미지명 선수 (extract.ts LATE_PACE로 든 선수). 풀에는 들지만, 모두의 평균으로 정하는 기준
// (몸무게·리그 자유투·나이별 성장·볼 점유의 평균)에는 넣지 않는다. 넣으면 해마다 바뀌는 이 몇 명 때문에 옛 선수들의 능력치까지 1씩 움직인다
const newcomers = new Set(players.filter((p) => !p.draft && p.set !== 'roster1984' && Number(p.set.replace('draft', '')) > 1990
  && (seasonsOf.get(p.id) ?? []).reduce((s, x) => s + (x.mp ?? 0), 0) < LATE_MIN_MINUTES).map((p) => p.id));
const league = new Map<string, { mean: number; sd: number }>();
for (const r of readCsv(join(DATA_DIR, 'league.csv'))) league.set(`${r.season}|${r.pos}|${r.stat}`, { mean: Number(r.mean), sd: Number(r.sd) });
// 시즌마다 리그 자유투 성공률 (모든 선수의 합)
const leagueFt = new Map<number, number>();
{
  const t = new Map<number, [number, number]>();
  for (const [id, list] of seasonsOf) if (!newcomers.has(id)) for (const s of list) { const x = t.get(s.season) ?? [0, 0]; x[0] += s.ftm ?? 0; x[1] += s.fta ?? 0; t.set(s.season, x); }
  for (const [y, [m, a]] of t) if (a) leagueFt.set(y, m / a);
}
// 시즌마다 리그 자유투 시도 비율 (야투 대비, 모든 선수의 합)
const leagueFtr = new Map<number, number>();
{
  const t = new Map<number, [number, number]>();
  for (const [id, list] of seasonsOf) if (!newcomers.has(id)) for (const s of list) { const x = t.get(s.season) ?? [0, 0]; x[0] += s.fta ?? 0; x[1] += (s.fg2a ?? 0) + (s.fg3a ?? 0); t.set(s.season, x); }
  for (const [y, [a, f]] of t) if (f) leagueFtr.set(y, a / f);
}
const awardsOf = new Map<string, { season: number; award: string; value: number }[]>();
for (const r of readCsv(join(DATA_DIR, 'awards.csv'))) {
  (awardsOf.get(r.id) ?? awardsOf.set(r.id, []).get(r.id)!).push({ season: Number(r.season), award: r.award, value: Number(r.value) });
}
const overrides: Record<string, Override> = JSON.parse(readFileSync(join(DATA_DIR, 'overrides.json'), 'utf8')).players ?? {};

// 몸무게: 키에 비해 얼마나 무거운가 (같은 시대 선수로 직선을 맞춘 나머지의 z점수). 선수들이 해마다 무거워져 시대를 나눠 맞춘다
const ERA_OF = (p: PlayerRow) => { const y = p.set === 'roster1984' ? 1984 : Number(p.set.replace('draft', '')); return y <= 1990 ? 0 : y <= 2005 ? 1 : 2; };
const fits = [0, 1, 2].map((era) => {
  const bodies = players.filter((p) => p.ht && p.wt && ERA_OF(p) === era && !newcomers.has(p.id));
  const mx = mean(bodies.map((p) => p.ht!)), my = mean(bodies.map((p) => p.wt!));
  const b = bodies.reduce((s, p) => s + (p.ht! - mx) * (p.wt! - my), 0) / bodies.reduce((s, p) => s + (p.ht! - mx) ** 2, 0);
  const a = my - b * mx;
  const sd = Math.sqrt(mean(bodies.map((p) => (p.wt! - a - b * p.ht!) ** 2)));
  return { a, b, sd };
});
const wtZ = (p: PlayerRow) => { const fit = fits[ERA_OF(p)]; return p.ht && p.wt ? (p.wt - fit.a - fit.b * p.ht) / fit.sd : 0; };

// ---------- 시즌 하나 ----------
const lerp = (curve: [number, number][], x: number) => {
  if (x <= curve[0][0]) return curve[0][1] + (x - curve[0][0]) * ((curve[1][1] - curve[0][1]) / (curve[1][0] - curve[0][0]));
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    const [x0, y0] = curve[i - 1];
    if (x <= x1) return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
  }
  return curve.at(-1)![1];
};

function rawImpact(d: Derived) {
  const parts: number[] = [];
  if (d.bpm != null) parts.push(d.bpm);
  if (d.ws48 != null) parts.push((d.ws48 - 0.1) * 50);
  return parts.length ? mean(parts) : null;
}

// 시즌 묶음(가중치)의 목표 종합. prior: 출전이 적을 때 당겨 갈 영향력
// 수상 하한은 상을 받은 시즌의 몫(가중치 × 출전 시간)만큼만 끌어올린다: 1983-84에만 올스타였던 선수(앤드루 토니)의 1984-85를 함께 올리지 않는다
export function targetOvr(id: string, list: { s: SeasonLine; w: number }[], prior = SHRINK.prior) {
  let sumW = 0, sumI = 0, mp = 0, g = 0, bonus = 0;
  const floors: { wm: number; floor: number }[] = [];
  const awards = awardsOf.get(id) ?? [];
  for (const { s, w } of list) {
    const d = derive(s);
    const imp = rawImpact(d);
    const m = s.mp ?? 0;
    if (imp == null || m <= 0) continue;
    sumW += w * m; sumI += w * m * imp; mp += m; g += s.g ?? 0;
    let floor = -99;
    for (const a of awards.filter((x) => x.season === s.season)) {
      if (AWARD_FLOOR[a.award] != null) floor = Math.max(floor, AWARD_FLOOR[a.award]);
      if (AWARD_BONUS[a.award] != null) bonus += (w * AWARD_BONUS[a.award] * a.value) / list.reduce((t, x) => t + x.w, 0);
    }
    floors.push({ wm: w * m, floor });
  }
  if (!sumW) return { ovr: lerp(OVR_CURVE, prior), impact: prior, mp: 0 };
  const raw = (sumI / sumW * mp + prior * SHRINK.minutes) / (mp + SHRINK.minutes);
  const lift = floors.reduce((t, x) => t + x.wm * Math.max(0, x.floor - raw), 0) / sumW;
  const impact = raw + lift + bonus;
  const mpg = g ? mp / g : 0;
  const ovr = lerp(OVR_CURVE, impact) + clamp(MPG.per * (mpg - MPG.pivot), -MPG.max, MPG.max) * Math.min(1, mp / 1000);
  return { ovr: Math.min(99, ovr), impact, mp };
}

// 개성: 능력치별 신호 (z점수 단위)
function profile(p: PlayerRow, pos: number, list: { s: SeasonLine; w: number }[]) {
  const z: Partial<Record<Signal, number>> = {};
  const sumW: Partial<Record<Signal, number>> = {};
  let mp = 0;
  for (const { s, w } of list) {
    const m = s.mp ?? 0;
    if (m <= 0) continue;
    mp += m;
    const d = derive(s) as Record<string, number | null>;
    for (const [k, pr] of Object.entries(PCT_PRIOR)) {
      const lg = league.get(`${s.season}|${pos}|${k}`);
      const made = s[pr!.made] as number | null, att = s[pr!.att] as number | null;
      if (lg && made != null && att != null) d[k] = (made + lg.mean * pr!.k) / (att + pr!.k);
    }
    const stats = new Set<Signal>(Object.values(SIGNALS).flat().map(([k]) => k));
    for (const k of stats) {
      if (k === 'wt') continue;
      const key = k === 'stopper' ? (pos <= 3 ? 'stlp' : 'blkp') : ALL[k] ?? k;
      const lg = league.get(`${s.season}|${LEAGUE_WIDE.includes(k) ? 0 : pos}|${key}`);
      const v = d[key];
      if (!lg || v == null || !Number.isFinite(v) || lg.sd <= 0) continue;
      z[k] = (z[k] ?? 0) + w * m * clamp((v - lg.mean) / lg.sd, -3.5, ALL[k] && k !== 'usgAll' ? 5 : 3.5); // 리그 전체와 견준 블록·어시스트는 전문 선수가 멀리 벗어난다
      sumW[k] = (sumW[k] ?? 0) + w * m;
    }
  }
  const shrink = mp / (mp + Z_SHRINK);
  const out = {} as Record<Signal, number>;
  for (const k of Object.keys(z) as Signal[]) out[k] = (z[k]! / sumW[k]!) * shrink;
  out.wt = wtZ(p);
  return out;
}

function defenseAward(id: string, from: number, to: number) {
  let best = 0;
  for (const a of awardsOf.get(id) ?? []) {
    if (a.season < from || a.season > to || DEF_AWARD[a.award] == null) continue;
    best = Math.max(best, DEF_AWARD[a.award] * a.value);
  }
  return best;
}

// 사용률: 출전 시간 가중 평균 (출전이 적으면 평균 쪽으로)
function usgOf(list: { s: SeasonLine; w: number }[]) {
  let sum = 0, w = 0;
  for (const { s, w: k } of list) if (s.usgp != null && (s.mp ?? 0) > 0) { sum += k * s.mp! * s.usgp; w += k * s.mp!; }
  return (sum + SHOTS.usgMean * SHRINK.minutes) / (w + SHRINK.minutes);
}
const shotsRaw = (usg: number, ratings: Ratings, pos: number) =>
  (usg / SHOTS.usgMean) ** SHOTS.exp / composites({ id: '', name: '', pos, ratings }).usage ** NBA_1984.usagePower;
// 신인의 슛 욕심은 전성기 무렵의 사용률을 전성기 능력치(게임의 성장식 player.ts reachOvr로 키운 능력치)와 견줘 잰다.
// 신인 때 사용률과 능력치로 재면, 신인 때 공을 덜 만진 선수(벤 월리스, 루디 고베어)가 자라면서 슛을 끝없이 몰아 쏜다
const PEAK_USG = { before: 2 }; // 전성기 나이 이만큼 전부터 하락 나이까지의 시즌
function peakPlayer(ratings: Ratings, pos: number, peak: number, growW?: number[]): NbaPlayer {
  const q = { id: '', name: '', pos, base: ratings, grow: 0, decay: 0, ratings, growW } as unknown as NbaPlayer;
  // reachOvr는 한 번에 성장 40까지만 찾는다 (게임에서는 해마다 조금씩 큰다). 신인 때와 전성기의 차이가 큰 선수(야니스)는 여러 번 부른다
  for (let i = 0; i < 6 && overall(q) < peak - 0.5; i++) reachOvr(q, peak, 'grow');
  return q;
}
const peakRatings = (ratings: Ratings, pos: number, peak: number, growW?: number[]) => peakPlayer(ratings, pos, peak, growW).ratings;

// 블록 능력치 (BLK)
function blkOf(pos: number, list: { s: SeasonLine; w: number }[], season: number) {
  let sum = 0, w = 0, mp = 0;
  for (const { s, w: k } of list) if (s.blkp != null && (s.mp ?? 0) > 0) { sum += k * s.mp! * s.blkp; w += k * s.mp!; mp += s.mp!; }
  const prior = league.get(`${list[0]?.s.season ?? season}|${pos}|blkp`)?.mean ?? 1.2;
  const pct = ((w ? sum / w : prior) * mp + prior * BLK.minutes) / (mp + BLK.minutes);
  return Math.round(clamp(BLK.top * (Math.max(0, pct) / BLK.max) ** (1 / BLK.exp), BLK.floor, 99));
}

// 패스 능력치 (AST)
function pssOf(pos: number, list: { s: SeasonLine; w: number }[], season: number) {
  let sum = 0, w = 0, mp = 0;
  for (const { s, w: k } of list) if (s.astp != null && (s.mp ?? 0) > 0) { sum += k * s.mp! * s.astp; w += k * s.mp!; mp += s.mp!; }
  const prior = league.get(`${list[0]?.s.season ?? season}|${pos}|astp`)?.mean ?? 13;
  const pct = ((w ? sum / w : prior) * mp + prior * AST.minutes) / (mp + AST.minutes);
  return Math.round(clamp(AST.top * (Math.max(0, pct) / AST.max) ** (1 / AST.exp), AST.floor, 99));
}

// 리바운드 능력치 (REB)
function rebOf(pos: number, list: { s: SeasonLine; w: number }[], season: number) {
  let sum = 0, w = 0, mp = 0;
  for (const { s, w: k } of list) if (s.trbp != null && (s.mp ?? 0) > 0) { sum += k * s.mp! * s.trbp; w += k * s.mp!; mp += s.mp!; }
  const prior = league.get(`${list[0]?.s.season ?? season}|${pos}|trbp`)?.mean ?? 10;
  const pct = ((w ? sum / w : prior) * mp + prior * REB.minutes) / (mp + REB.minutes);
  return Math.round(clamp(REB.top * (Math.max(0, pct) / REB.max) ** (1 / REB.exp), REB.floor, 99));
}

// 스틸 비율 (출전이 적으면 포지션 평균 쪽으로)
function stlPctOf(pos: number, list: { s: SeasonLine; w: number }[], season: number) {
  let sum = 0, w = 0, mp = 0;
  for (const { s, w: k } of list) if (s.stlp != null && (s.mp ?? 0) > 0) { sum += k * s.mp! * s.stlp; w += k * s.mp!; mp += s.mp!; }
  const prior = league.get(`${list[0]?.s.season ?? season}|${pos}|stlp`)?.mean ?? STEALS.stlMean;
  return ((w ? sum / w : prior) * mp + prior * STEALS.minutes) / (mp + STEALS.minutes);
}
const stealsRaw = (stlPct: number, ratings: Ratings, pos: number) =>
  (stlPct / STEALS.stlMean) ** STEALS.exp / composites({ id: '', name: '', pos, ratings }).stealing ** 3;

// 지구력 (END)
function endOf(list: { s: SeasonLine; w: number }[]) {
  let mp = 0, g = 0, n = 0;
  for (const { s, w } of list) if ((s.mp ?? 0) > 0 && (s.g ?? 0) > 0) { mp += w * s.mp!; g += w * s.g!; n += s.g!; }
  const mpg = ((g ? mp / g : END.prior) * n + END.prior * END.games) / (n + END.games);
  return Math.round(clamp(END.base + END.perMin * mpg, 30, 99));
}

// 자유투 성공률 (시도가 적으면 리그 평균 쪽으로)
function ftPct(list: SeasonLine[]) {
  const made = list.reduce((s, x) => s + (x.ftm ?? 0), 0), att = list.reduce((s, x) => s + (x.fta ?? 0), 0);
  return (made + FT.prior * FT.k) / (att + FT.k);
}

// 3점 시도 비율(야투 가운데 3점)의 리그 대비 오즈비. 시도가 적으면 리그 비율 쪽으로 (THREES.fgaK)
function threeOdds(list: { s: SeasonLine; w: number }[]) {
  let a3 = 0, fga = 0, lgA = 0;
  for (const { s, w } of list) {
    const f = w * ((s.fg2a ?? 0) + (s.fg3a ?? 0));
    a3 += w * (s.fg3a ?? 0); fga += f; lgA += f * eraOf(s.season).threeRate;
  }
  const lg = fga ? lgA / fga : eraOf(list[0]?.s.season ?? 1984).threeRate;
  const r = (a3 + THREES.fgaK * lg) / (fga + THREES.fgaK);
  return r / (1 - r) / (lg / (1 - lg));
}
// 3점 실력: 리그 평균 대비 성공률 (TP)
function threeSkill(list: { s: SeasonLine; w: number }[]) {
  let excess = 0, att = 0, ftm = 0, fta = 0, lgFt = 0;
  for (const { s, w } of list) {
    const a = w * (s.fg3a ?? 0), f = w * (s.fta ?? 0);
    excess += w * (s.fg3m ?? 0) - eraOf(s.season).threePct * a; att += a;
    ftm += w * (s.ftm ?? 0); fta += f; lgFt += f * (leagueFt.get(s.season) ?? FT.prior);
  }
  const lg = fta ? lgFt / fta : FT.prior;
  const ft = (ftm + lg * FT.k) / (fta + FT.k);
  const prior = TP.ft * (ft - lg) + TP.vol * clamp(Math.log(threeOdds(list)), TP.volMin, TP.volMax);
  return clamp((excess + TP.k * prior) / (att + TP.k), TP.min, TP.max);
}
const tpOf = (list: { s: SeasonLine; w: number }[], season: number) => Math.round(clamp(TP.mean + TP.per * 100 * threeSkill(list) + tpEra(season), 5, RATING_MAX));
// 능력치로 본 3점의 오즈: 엔진이 슛 종류를 고르는 식 (engine.ts chooseShot, 전술·역할은 빼고)
// 자유투 시도 비율의 리그 대비 배율 (FOULS)
function ftRelOf(list: { s: SeasonLine; w: number }[]) {
  let fta = 0, exp = 0;
  for (const { s, w } of list) { fta += w * (s.fta ?? 0); exp += w * ((s.fg2a ?? 0) + (s.fg3a ?? 0)) * (leagueFtr.get(s.season) ?? 0.3); }
  return (fta + FOULS.k) / (exp + FOULS.k);
}
// 능력치와 3점 성향으로 본 슛 한 번의 슈팅 파울 확률 (엔진의 슛 고르기와 같은 식)
function modelFoul(ratings: Ratings, pos: number, threes: number) {
  const c = composites({ id: '', name: '', pos, ratings });
  const cap = TUNING.midVolumeCap;
  const v = { rim: c.rim, post: c.post, mid: c.mid <= cap ? c.mid : cap * (c.mid / cap) ** TUNING.midVolumeSoft, three: c.three };
  const best = Math.max(v.rim, v.post, v.mid, v.three);
  const types = ['rim', 'post', 'mid', 'three'] as const;
  const g = types.map((t) => TUNING.shotMixWeight[t] * v[t] ** 2.5 * (v[t] / best) ** TUNING.shotComfort * (t === 'three' ? threes : 1));
  return (types.reduce((s, t, i) => s + g[i] * TUNING.shot[t].foul, 0) / g.reduce((s, x) => s + x, 0)) * (1 + FOULS.pos * (pos - 3));
}
function modelThreeOdds(ratings: Ratings, pos: number) {
  const c = composites({ id: '', name: '', pos, ratings });
  const cap = TUNING.midVolumeCap;
  const v = { rim: c.rim, post: c.post, mid: c.mid <= cap ? c.mid : cap * (c.mid / cap) ** TUNING.midVolumeSoft, three: c.three };
  const best = Math.max(v.rim, v.post, v.mid, v.three);
  const g = (t: keyof typeof v) => TUNING.shotMixWeight[t] * v[t] ** 2.5 * (v[t] / best) ** TUNING.shotComfort;
  return g('three') / (g('rim') + g('post') + g('mid'));
}

// ---------- 능력치 ----------
const base = (k: RatingKey, pos: number) => (k === 'ft' ? 8 : 0) + (ARCHETYPE[pos][k] ?? 0);

// 목표 종합에 맞는 수준을 찾고, 수준·개성(tweaks)·능력치를 돌려준다
function solve(pos: number, target: number, fixed: Partial<Ratings>, tweak: Partial<Record<RatingKey, number>>) {
  const build = (q: number) => {
    const r = {} as Ratings;
    for (const k of RATING_KEYS) {
      const sp = SPEC.keys[k];
      const lv = sp ? SPEC.anchor + sp.gain * (q - SPEC.anchor) : q;
      r[k] = Math.round(clamp(fixed[k] ?? lv + (sp && !sp.archetype ? 0 : base(k, pos)) + (tweak[k] ?? 0), 5, RATING_MAX));
    }
    if (fixed.blk != null) r.blk = fixed.blk;
    return r;
  };
  let lo = 0, hi = 140;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (overall({ id: '', name: '', pos, ratings: build(mid) }) < target) lo = mid; else hi = mid;
  }
  const level = Math.round((lo + hi) / 2);
  const ratings = build(level);
  return { level, ratings };
}
const tweaksOf = (level: number, pos: number, ratings: Ratings) => {
  const t: Partial<Ratings> = {};
  for (const k of RATING_KEYS) t[k] = ratings[k] - (level + base(k, pos));
  return t;
};

function makeRatings(p: PlayerRow, pos: number, target: number, list: { s: SeasonLine; w: number }[], o: Override) {
  const sig = profile(p, pos, list);
  const seasons = list.map((x) => x.s);
  const refSeason = seasons.length ? Math.round(mean(seasons.map((s) => s.season))) : 1985;
  const defBonus = seasons.length ? defenseAward(p.id, seasons[0].season - 1, seasons.at(-1)!.season + 1) : 0;
  const tweak: Partial<Record<RatingKey, number>> = {};
  for (const [k, parts] of Object.entries(SIGNALS) as [RatingKey, [Signal, number][]][]) {
    let s = parts.reduce((acc, [key, w]) => acc + w * (sig[key] ?? 0), 0);
    if (DEF_KEYS.includes(k)) s += defBonus;
    const spec = !!SPEC.keys[k];
    tweak[k] = clamp(SCALE * s * (spec ? SPEC.scale : 1), spec ? -SPEC.cap : -TWEAK_CAP, spec ? SPEC.cap : TWEAK_CAP) + (k === 'tp' ? tpEra(refSeason) : 0) + (o.ratings?.[k] ?? 0);
  }
  const ht = o.ht ?? p.ht ?? POS_HEIGHT[pos];
  const fixed: Partial<Ratings> = {
    hgt: Math.round(clamp(HGT.base + HGT.perInch * (ht - HGT.at), 5, 99)),
    ft: Math.round(clamp(200 * (ftPct(seasons) - 0.4), 10, 99)),
    end: endOf(list),
    pss: pssOf(pos, list, refSeason),
    reb: rebOf(pos, list, refSeason),
  };
  if (list.length) {
    fixed.tp = tpOf(list, refSeason);
    const mp = list.reduce((t, x) => t + Math.max(0, x.s.mp ?? 0), 0);
    for (const k of DEF_KEYS) {
      const sk = SIGNALS[k as keyof typeof SIGNALS].reduce((acc, [key, w]) => acc + w * (sig[key] ?? 0), 0) + defBonus;
      fixed[k] = Math.round(clamp(DEF.mean + DEF.per * sk - DEF.prior * (Z_SHRINK / (mp + Z_SHRINK)), 5, RATING_MAX));
    }
  }
  // 손 보정(o.ratings)은 개성에 더해 수준을 찾는다: 한쪽을 깎으면 목표 종합을 맞추려 나머지가 오른다 (이미 99면 종합이 내려간다)
  for (const k of ['hgt', 'ft', 'end', 'pss', 'reb', 'tp', 'diq', 'mdf', 'tdf'] as const) if (o.ratings?.[k] && fixed[k] != null) fixed[k] = clamp(fixed[k]! + o.ratings[k]!, 5, RATING_MAX);
  fixed.blk = clamp(blkOf(pos, list, refSeason) + (o.ratings?.blk ?? 0), 5, RATING_MAX); // 종합에 들어가므로(블록의 힘) 수준을 찾기 전에 정한다
  const { level, ratings } = solve(pos, target + (o.ovr ?? 0), fixed, tweak);
  const tweaks = tweaksOf(level, pos, ratings);
  return { level, ratings, tweaks };
}

// ---------- 성장 곡선 ----------
function curveOf(p: PlayerRow, current: number) {
  const list = seasonsOf.get(p.id) ?? [];
  const by = list.map((s) => ({ s, ovr: targetOvr(p.id, [{ s, w: 1 }]).ovr })).filter((x) => (x.s.mp ?? 0) > 0);
  if (!by.length) return null;
  const top = [...by].sort((a, b) => b.ovr - a.ovr).slice(0, 3);
  const peak = Math.max(current, mean(top.map((x) => x.ovr)));
  const peakAge = Math.round(mean(top.map((x) => x.s.age ?? 27)));
  const holding = by.filter((x) => x.ovr >= peak - 3).map((x) => x.s.age ?? peakAge);
  const declineAge = clamp(Math.max(...holding, peakAge) + 1, peakAge + 1, 37);
  return { peak, peakAge, declineAge };
}

// ---------- 지명 순위의 기대치 ----------
// 1976~1990년 지명자(이 데이터에 든 선수) 가운데 NBA에서 뛴 선수로 '순위 -> 전성기·신인 종합'을 맞춘다: a + b × ln(순위)
function fitByPick(values: { pick: number; v: number }[]) {
  const xs = values.map((x) => Math.log(x.pick)), ys = values.map((x) => x.v);
  const mx = mean(xs), my = mean(ys);
  const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return (pick: number) => my + b * (Math.log(pick) - mx);
}

// ---------- 선수 한 명 ----------
interface Built {
  byAge?: AgeTendency;
  p: PlayerRow; pos: number; age: number; level: number; ratings: Ratings; tweaks: Partial<Ratings>;
  target: number; peak: number; peakAge: number; declineAge: number; ceiling?: number; shortfall?: 'injury' | 'other';
  estimated?: boolean; arrives?: number; trait?: TraitKey; consistency: number; retire?: number; projected?: boolean;
  outlook?: number[]; // 이 세계의 전성기를 고를 분포 (OUTLOOK.at의 분위마다의 전성기). 아직 다 크지 않은 선수만
  hope?: number; // 로터리 지명자에게 걸렸던 기대 (지명 순위의 기대 전성기). outlook에서 크게 못 미친 값이 나오면 ceiling이 된다
  shotsRaw: number; shots: number; mp: number;
  stealsRaw: number; steals: number; stlMp: number;
  threesRaw: number; threes: number; modelOdds: number; nowOdds: number; fga: number; fg3a: number;
  ftRel: number; fouls: number; usgRatings: Ratings;
  grow?: number[]; // 성장 비중 (GROW_KEYS 순서)
  ball?: [number, number]; // 볼 점유 필요도·오프볼 가치 (BALL)
}

// 나이별 한 해 성장 (종합): 두 시즌 연속 GROWTH_PAIR_MP분 이상 뛴 선수의 '다음 시즌 종합 - 이번 시즌 종합'의 평균
function growthByAge() {
  const sum = new Map<number, { s: number; n: number }>();
  for (const p of players) {
    if (newcomers.has(p.id)) continue;
    const list = seasonsOf.get(p.id) ?? [];
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (b.season !== a.season + 1 || (a.mp ?? 0) < GROWTH_PAIR_MP || (b.mp ?? 0) < GROWTH_PAIR_MP || a.age == null) continue;
      const d = targetOvr(p.id, [{ s: b, w: 1 }]).ovr - targetOvr(p.id, [{ s: a, w: 1 }]).ovr;
      const x = sum.get(a.age) ?? sum.set(a.age, { s: 0, n: 0 }).get(a.age)!;
      x.s += d; x.n++;
    }
  }
  const out = new Map<number, number>();
  for (const [age, x] of sum) if (x.n >= 20) out.set(age, x.s / x.n);
  return out;
}

// 아직 뛰는 젊은 선수의 전성기: 최근 두 시즌(마지막 시즌을 두 배로)의 종합에 전성기 나이까지의 나이별 성장을 더하고,
// 기록이 적으면(PROJECT.minutes분 넘게 뛴 시즌이 PROJECT.seasons개보다 적으면) 지명 순위의 기대치와 섞는다. 실제 최고 시즌보다 낮게 보지는 않는다
function project(p: PlayerRow, c: { peak: number; peakAge: number; declineAge: number }, growth: Map<number, number>, pickPeak: number) {
  const list = (seasonsOf.get(p.id) ?? []).filter((s) => (s.mp ?? 0) > 0);
  const last = list.at(-1);
  if (!last || last.age == null) return null;
  if (last.age >= PROJECT.until) return { ...c, declineAge: Math.max(c.declineAge, Math.min(PROJECT.minDecline, last.age + 2)), projected: false };
  const recent = targetOvr(p.id, list.slice(-2).map((s, i, a) => ({ s, w: i === a.length - 1 ? 2 : 1 }))).ovr;
  let ahead = 0;
  for (let age = last.age; age < PROJECT.until; age++) ahead += Math.max(0, growth.get(age) ?? 0) * PROJECT.damp;
  const w = Math.min(1, list.filter((s) => (s.mp ?? 0) >= PROJECT.minutes).length / PROJECT.seasons);
  const peak = Math.max(c.peak, w * (recent + ahead) + (1 - w) * Math.max(recent + ahead, pickPeak));
  return { peak: Math.min(99, peak), peakAge: Math.max(c.peakAge, PROJECT.until), declineAge: Math.max(c.declineAge, PROJECT.minDecline), projected: true };
}

// 비슷한 처지였던 선수들의 그 뒤 (OUTLOOK). error = 실제 전성기 - 그때 내다본 전성기
interface Case { id: string; year: number; age: number; big: number; peak: number; gap: number; error: number }
const bigSeasons = (id: string) => (seasonsOf.get(id) ?? []).filter((s) => (s.mp ?? 0) >= PROJECT.minutes).length;
function pastCases(curves: Map<string, ReturnType<typeof curveOf>>, growth: Map<number, number>, expPeak: (pick: number) => number): Case[] {
  const cases: Case[] = [];
  for (const p of players) {
    const year = Number(p.set.replace('draft', ''));
    const full = seasonsOf.get(p.id) ?? [], real = curves.get(p.id);
    if (!(year >= OUTLOOK.from && year <= OUTLOOK.to) || !real) continue;
    for (let k = 1; k <= full.length && full[k - 1].age! < OUTLOOK.until; k++) {
      seasonsOf.set(p.id, full.slice(0, k));
      const part = curveOf(p, 0);
      const proj = part ? project(p, part, growth, expPeak(p.draft?.pick ?? 60)) : null;
      if (part && proj) cases.push({ id: p.id, year, age: full[k - 1].age!, big: bigSeasons(p.id), peak: proj.peak, gap: proj.peak - part.peak, error: real.peak - proj.peak });
    }
    seasonsOf.set(p.id, full);
  }
  return cases;
}
const quantilesOf = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return OUTLOOK.at.map((q) => { const i = q * (s.length - 1), k = Math.floor(i); return s[k] + (s[Math.min(s.length - 1, k + 1)] - s[k]) * (i - k); });
};
// 이미 보여 준 수준(floor) 아래로는 내려가지 않는다
function outlookOf(cases: Case[], c: Omit<Case, 'id' | 'year' | 'error'>, floor: number): number[] {
  const S = OUTLOOK.scale;
  const far = (x: Case) => ((x.age - c.age) / S.age) ** 2 + ((x.big - c.big) / S.big) ** 2 + ((x.peak - c.peak) / S.peak) ** 2 + ((x.gap - c.gap) / S.gap) ** 2;
  const near = cases.map((x) => ({ x, d: far(x) })).sort((a, b) => a.d - b.d).slice(0, OUTLOOK.near);
  return quantilesOf(near.map(({ x }) => x.error)).map((e) => Math.round(clamp(c.peak + e, floor, 99)));
}

// 성장 비중: 가장 좋았던 세 시즌의 개성으로 전성기 종합(peak)에 맞춘 능력치를 풀고, 들어올 때의 능력치(now)에서 그쪽으로의 차이를 비중으로 쓴다.
// 줄어드는 능력치(신인 때보다 전성기에 덜 쓴 장기)는 0으로 둔다. 하락은 따로 있다 (player.ts DECAY_W)
function growthOf(p: PlayerRow, pos: number, peak: number, now: Ratings, o: Override): number[] | undefined {
  const top = (seasonsOf.get(p.id) ?? []).filter((s) => (s.mp ?? 0) > 0).map((s) => ({ s, ovr: targetOvr(p.id, [{ s, w: 1 }]).ovr }))
    .sort((a, b) => b.ovr - a.ovr).slice(0, GROWTH.seasons);
  if (!top.length) return undefined;
  const prime = makeRatings(p, pos, peak, top.map((x) => ({ s: x.s, w: 1 })), o).ratings;
  const gap = GROW_KEYS.map((k) => Math.max(0, (prime[k] ?? 0) - (now[k] ?? 0)));
  const avgGap = mean(gap);
  if (avgGap < GROWTH.minGap) return undefined;
  const avgW = mean(GROW_KEYS.map((k) => GROW_W[k]));
  const w = GROW_KEYS.map((k, i) => Math.round(100 * (GROWTH.own * (gap[i] / avgGap) * avgW + (1 - GROWTH.own) * GROW_W[k])) / 100);
  // 상한(99)에 닿는 스타는 장기만으로 전성기 종합에 닿지 못해 다른 능력치까지 끌어올리며 오래 큰다. 그대로 두면 기록에서 바로 정한
  // 능력치도 전성기의 값을 넘어 99가 된다 (3점을 못 쏘던 조던의 3점슛 99). 전성기 종합에 닿는 성장량에서 그 값에 멈추게 비중을 맞춘다.
  // 비중을 줄이면 종합에 닿는 성장량이 늘어나므로 몇 번 되풀이한다
  for (let it = 0; it < 4; it++) {
    const g = peakPlayer(now, pos, peak, w).grow;
    if (!(g > 0)) break;
    for (const k of GROWTH.held) {
      const i = GROW_KEYS.indexOf(k);
      if (now[k] != null) w[i] = Math.round(100 * gap[i] / g) / 100;
    }
  }
  return w;
}

const ageAt = (birth: string, year: number, month: number) => {
  if (!birth) return null;
  const [y, m, d] = birth.split('-').map(Number);
  return year - y - (m > month || (m === month && d > 25) ? 1 : 0);
};

function main() {
  const report = process.argv.includes('--report');
  const built: Built[] = [];
  const isRoster = (p: PlayerRow) => p.set === 'roster1984';

  // 먼저 뛴 선수의 곡선을 구해 '순위 -> 기대치'를 맞춘다
  const curves = new Map(players.map((p) => [p.id, curveOf(p, 0)]));
  const rookieOvr = (p: PlayerRow) => {
    const first = seasonsOf.get(p.id)?.[0];
    return first ? targetOvr(p.id, [{ s: first, w: 1 }]).ovr : null;
  };
  const drafted = players.filter((p) => p.draft && p.draft.pick <= 60 && p.draft.year >= FIT_YEARS[0] && p.draft.year <= FIT_YEARS[1] && curves.get(p.id));
  const expPeak = fitByPick(drafted.map((p) => ({ pick: p.draft!.pick, v: curves.get(p.id)!.peak })));
  const expRookie = fitByPick(drafted.map((p) => ({ pick: p.draft!.pick, v: rookieOvr(p)! })));
  const growth = growthByAge();
  const cases = pastCases(curves, growth, expPeak);
  // 아직 기록이 없는 지명자의 분포: 비슷한 순위로 뽑힌 선수들의 실제 전성기 (NBA에서 못 뛴 선수는 추정값)
  const byPick = (pick: number) => quantilesOf(players.filter((p) => p.draft && p.set === `draft${p.draft.year}` && p.draft.year >= OUTLOOK.from && p.draft.year <= OUTLOOK.to
    && Math.abs(Math.log(p.draft.pick / pick)) <= OUTLOOK.byPick).map((p) => curves.get(p.id)?.peak ?? Math.max(ESTIMATE.minPeak, expPeak(p.draft!.pick) + ESTIMATE.peak))).map(Math.round);

  for (const p of players) {
    const o = overrides[p.id] ?? {};
    const seasons = seasonsOf.get(p.id) ?? [];
    let pos = o.pos ?? p.pos;
    const estimated = !seasons.length;
    if (pos == null) pos = 1 + ([...p.id].reduce((s, c) => s + c.charCodeAt(0), 0) % 5); // 기록이 없으면 이름에서 정한 아무 포지션 (손 보정 대상)

    let window: { s: SeasonLine; w: number }[];
    let usgWindow: { s: SeasonLine; w: number }[];
    let target: number;
    let age: number;
    if (isRoster(p)) {
      // 지금 실력: 1983-84와 1984-85 (1984-85를 두 배로)
      window = seasons.filter((s) => s.season === 1983 || s.season === 1984).map((s) => ({ s, w: s.season === 1984 ? 2 : 1 }));
      target = targetOvr(p.id, window).ovr;
      usgWindow = window;
      age = seasons.find((s) => s.season === 1984)?.age ?? 25;
    } else {
      // 신인 때 실력: 첫 시즌 (출전이 적으면 순위의 기대치 쪽으로). 개성은 처음 네 시즌에서
      const pick = p.draft?.pick ?? 70;
      const prior = SHRINK.prior + 2.5 * Math.max(0, (15 - pick) / 14);
      target = seasons.length ? targetOvr(p.id, [{ s: seasons[0], w: 1 }], prior).ovr : 0;
      window = seasons.slice(0, 4).map((s) => ({ s, w: 1 }));
      usgWindow = seasons.slice(0, 1).map((s) => ({ s, w: 1 }));
      const year = Number(p.set.replace('draft', ''));
      age = ageAt(p.birth, year, 6) ?? (seasons[0]?.age != null ? seasons[0].age - (seasons[0].season - year) : 22);
    }

    let curve = curves.get(p.id);
    let level: number, ratings: Ratings, tweaks: Partial<Ratings>;
    const fresh = (p.draft?.year ?? 0) >= FRESH_FROM;
    if (estimated) {
      const pick = p.draft?.pick ?? 60;
      target = o.estimate?.level ?? Math.max(ESTIMATE.minLevel, expRookie(pick) + (fresh ? 0 : ESTIMATE.level));
      curve = { peak: o.estimate?.peak ?? Math.max(ESTIMATE.minPeak, expPeak(pick) + (fresh ? 0 : ESTIMATE.peak)), peakAge: 27, declineAge: 31 };
      ({ level, ratings, tweaks } = makeRatings(p, pos, target, [], o));
    } else {
      ({ level, ratings, tweaks } = makeRatings(p, pos, target, window, o));
    }
    const ovrNow = overall({ id: '', name: '', pos, ratings });
    let c = curve ?? { peak: ovrNow, peakAge: 27, declineAge: 31 };
    const projection = !estimated && (p.last ?? 0) >= PROJECT.activeFrom ? project(p, c, growth, expPeak(p.draft?.pick ?? 60)) : null;
    if (projection) c = projection;
    let peak = Math.round(Math.max(c.peak, ovrNow) + (o.peak ?? 0));
    // 숨은 성향(슛 욕심·3점·파울)은 평생 같으므로 전성기 무렵의 기록과 능력치로 잰다. 전성기 전에 들어온 1984 로스터 선수(조던 21세)도 같다:
    // 신인 때로 재면 자라며 3점 능력치가 오를 때 3점 성향이 그대로 곱해져, 조던이 전성기에 3점을 실제의 두 배 쏘았다
    const atPrime = !isRoster(p) || age < (o.peakAge ?? c.peakAge) - PEAK_USG.before;
    if (atPrime) {
      const prime = seasons.filter((s) => s.age != null && s.age >= (o.peakAge ?? c.peakAge) - PEAK_USG.before && s.age <= (o.declineAge ?? c.declineAge));
      if (prime.length) usgWindow = prime.map((s) => ({ s, w: 1 }));
    }
    const grow = estimated ? undefined : growthOf(p, pos, peak, ratings, o);
    const usgRatings = atPrime && !estimated ? peakRatings(ratings, pos, peak, grow) : ratings;
    const b: Built = {
      p, pos, age, level, ratings, tweaks, target, peak, peakAge: o.peakAge ?? c.peakAge, declineAge: o.declineAge ?? c.declineAge,
      estimated, trait: o.trait, consistency: o.consistency ?? 60, projected: !!projection?.projected,
      shotsRaw: shotsRaw(usgOf(usgWindow), usgRatings, pos), shots: 1, mp: usgWindow.reduce((s, x) => s + (x.s.mp ?? 0), 0),
      stealsRaw: stealsRaw(stlPctOf(pos, window, 1985), ratings, pos), steals: 1, stlMp: window.reduce((s, x) => s + (x.s.mp ?? 0), 0),
      threesRaw: threeOdds(usgWindow) ** THREES.exp / modelThreeOdds(usgRatings, pos), threes: 1, modelOdds: modelThreeOdds(usgRatings, pos), nowOdds: modelThreeOdds(ratings, pos),
      ftRel: ftRelOf(usgWindow), fouls: 1, usgRatings,
      fga: usgWindow.reduce((s, x) => s + x.w * ((x.s.fg2a ?? 0) + (x.s.fg3a ?? 0)), 0), fg3a: usgWindow.reduce((s, x) => s + x.w * (x.s.fg3a ?? 0), 0),
      grow,
    };
    const lastAge = seasons.at(-1)?.age;
    if (!isRoster(p) && o.peak == null) {
      const shown = curve?.peak ?? 0;
      if (projection && lastAge! < OUTLOOK.until) b.outlook = outlookOf(cases, { age: lastAge!, big: bigSeasons(p.id), peak: projection.peak, gap: projection.peak - shown }, shown);
      else if (estimated && fresh && p.draft) b.outlook = byPick(p.draft.pick);
      if (b.outlook?.every((x) => x === b.outlook![0])) delete b.outlook; // 이미 다 큰 선수
      if (b.outlook && p.draft && p.draft.pick <= 14) b.hope = Math.round(expPeak(p.draft.pick));
    }
    if (!isRoster(p) && p.draft && p.debut != null && p.debut > p.draft.year) b.arrives = p.debut;
    // 실제로 은퇴한 나이 (마지막 시즌이 끝난 선수만): 이 세계의 은퇴를 실제 쪽으로 조금 끌어당긴다 (src/game/nba/aging.ts)
    if (p.last != null && p.last < PROJECT.activeFrom && lastAge != null) b.retire = lastAge;

    // 기대에 못 미친 로터리 지명자
    if (p.draft && p.draft.pick <= 14 && p.draft.year >= 1980 && !estimated && !projection?.projected) {
      const expected = Math.round(expPeak(p.draft.pick));
      if (peak < expected - CEILING_GAP) {
        b.ceiling = expected;
        const early = seasons.filter((s) => s.season <= (p.debut ?? 0) + 6);
        const missed = early.some((s, i) => i < early.length - 1 && (s.g ?? 82) < 35)
          || early.some((s, i) => i > 0 && s.season - early[i - 1].season > 1);
        b.shortfall = missed ? 'injury' : 'other';
      }
    }
    if (o.ceiling != null) b.ceiling = o.ceiling;
    if (o.shortfall) b.shortfall = o.shortfall;
    if (b.ceiling != null && b.ceiling <= peak) { delete b.ceiling; delete b.shortfall; }
    peak = b.peak = peak;
    built.push(b);
  }

  // 슛 욕심의 눈금: 1984-85 로스터의 (출전 시간 가중) 기하평균이 1이 되게
  const rosterBuilt = built.filter((b) => isRoster(b.p));
  const scale = Math.exp(rosterBuilt.reduce((s, b) => s + b.mp * Math.log(b.shotsRaw), 0) / rosterBuilt.reduce((s, b) => s + b.mp, 0));
  const stealScale = Math.exp(rosterBuilt.reduce((s, b) => s + b.stlMp * Math.log(b.stealsRaw), 0) / rosterBuilt.reduce((s, b) => s + b.stlMp, 0)); // 가로채기 성향도 같은 방식
  // 3점 성향: 1984-85 로스터의 (출전 시간 가중) 3점 오즈의 평균이 실제 1984-85 리그의 오즈가 되는 눈금을 이분 탐색으로 찾는다
  const threesOf = (b: Built, scale: number) => {
    if (b.estimated) return 1;
    const ln = Math.log(b.threesRaw / scale);
    const w = ln > 0 ? b.fg3a / (b.fg3a + THREES.att) : b.fga / (b.fga + THREES.shrink);
    return Math.round(100 * clamp(Math.exp(ln * w), THREES.min, THREES.max)) / 100;
  };
  const odds1984 = eraOf(1984).threeRate / (1 - eraOf(1984).threeRate);
  const rosterOdds = (scale: number) => rosterBuilt.reduce((s, b) => s + b.mp * threesOf(b, scale) * b.nowOdds, 0) / rosterBuilt.reduce((s, b) => s + b.mp, 0);
  let lo = -10, hi = 15;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (rosterOdds(Math.exp(mid)) > odds1984) lo = mid; else hi = mid; }
  const threeScale = Math.exp((lo + hi) / 2);
  for (const b of built) {
    const o = overrides[b.p.id] ?? {};
    b.shots = o.shots ?? (b.estimated ? 1 : Math.round(100 * clamp(b.shotsRaw / scale, SHOTS.min, SHOTS.max)) / 100); // 기록이 없으면 보통
    b.steals = o.steals ?? (b.estimated ? 1 : Math.round(100 * clamp(b.stealsRaw / stealScale, STEALS.min, STEALS.max)) / 100);
    b.threes = threesOf(b, threeScale);
  }
  // 파울 얻어 내기: 1984-85 로스터의 (출전 시간 가중) 슈팅 파울 확률이 그대로가 되는 눈금을 이분 탐색으로 찾는다
  const nowFoul = new Map(rosterBuilt.map((b) => [b, modelFoul(b.ratings, b.pos, b.threes)]));
  const lgFoul = rosterBuilt.reduce((s, b) => s + b.mp * nowFoul.get(b)!, 0) / rosterBuilt.reduce((s, b) => s + b.mp, 0);
  const foulsRaw = (b: Built) => b.ftRel ** FOULS.exp / (modelFoul(b.usgRatings, b.pos, b.threes) / lgFoul);
  const foulsOf = (b: Built, scale: number) => (b.estimated ? 1 : Math.round(100 * clamp(foulsRaw(b) / scale, FOULS.min, FOULS.max)) / 100);
  const rosterFoul = (scale: number) => rosterBuilt.reduce((s, b) => s + b.mp * foulsOf(b, scale) * nowFoul.get(b)!, 0) / rosterBuilt.reduce((s, b) => s + b.mp, 0);
  lo = -5; hi = 5;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (rosterFoul(Math.exp(mid)) > lgFoul) lo = mid; else hi = mid; }
  const foulScale = Math.exp((lo + hi) / 2);
  for (const b of built) b.fouls = overrides[b.p.id]?.fouls ?? foulsOf(b, foulScale);
  // 나이에 따른 성향 (TENDENCIES): 실제 시즌 재현으로 맞춘 값이 있으면 위의 셈 대신 쓴다
  const tend: Record<string, TendPoint[]> = existsSync(TENDENCIES) ? JSON.parse(readFileSync(TENDENCIES, 'utf8')) : {};
  for (const b of built) {
    const pts = tend[b.p.id];
    if (!pts) continue;
    (['shots', 'threes', 'fouls'] as const).forEach((k, i) => {
      if (overrides[b.p.id]?.[k] != null) return;
      const fit = ageCurve(pts.map((x) => ({ age: x[1], w: x[2], v: x[3 + i] })));
      if (fit.length === 2) b[k] = fit[1];
      else (b.byAge ??= {})[k] = fit;
    });
  }

  // 볼 점유 필요도와 오프볼 가치 (BALL): 기록이 없는 선수는 같은 포지션 선수들의 평균
  const ball: Record<string, [number, number]> = existsSync(BALL) ? JSON.parse(readFileSync(BALL, 'utf8')) : {};
  const known = built.filter((b) => ball[b.p.id] && !newcomers.has(b.p.id));
  for (const b of built) {
    const same = known.filter((x) => x.pos === b.pos).map((x) => ball[x.p.id]);
    const r2 = (x: number) => Math.round(100 * x) / 100;
    b.ball = overrides[b.p.id]?.ball ?? ball[b.p.id] ?? (same.length ? [r2(mean(same.map((v) => v[0]))), r2(mean(same.map((v) => v[1])))] : undefined);
  }

  if (process.argv.includes('--backtest')) backtest(curves, growth, expPeak, cases);

  writeRosters(built.filter((b) => isRoster(b.p)));
  writeDraftClasses(built.filter((b) => !isRoster(b.p)));
  summarize(built, report, expPeak, expRookie);
}

// 전성기 내다보기의 검증: 2006~2014년 지명자를 처음 k시즌까지만 있다고 치고 내다본 전성기를 실제 전성기와 견준다
// 그리고 분포(outlook)의 검증: 2004~2014년의 시즌마다 그때까지의 기록만 있다고 치고, 여섯 해 안에 지명된 선수들의 분포를 만들어(같은 해 지명자의 사례는 뺀다)
// 거기서 나오는 스타의 수를 실제로 된 스타의 수와 견준다
function backtest(curves: Map<string, ReturnType<typeof curveOf>>, growth: Map<number, number>, expPeak: (pick: number) => number, cases: Case[]) {
  console.log('[나이별 한 해 성장] ' + [...growth].sort((a, b) => a[0] - b[0]).map(([a, d]) => `${a}세 ${d.toFixed(1)}`).join(' · '));
  for (const k of [1, 2, 3, 4]) {
    const errs: number[] = [];
    for (const p of players) {
      if (!p.draft || p.draft.year < 2006 || p.draft.year > 2014 || p.draft.pick > 30) continue;
      const full = seasonsOf.get(p.id) ?? [];
      const real = curves.get(p.id);
      if (full.length < k + 3 || !real) continue;
      seasonsOf.set(p.id, full.slice(0, k));
      const part = curveOf(p, 0);
      const proj = part ? project(p, part, growth, expPeak(p.draft.pick)) : null;
      seasonsOf.set(p.id, full);
      if (proj?.projected) errs.push(proj.peak - real.peak);
    }
    const m = mean(errs), sd = Math.sqrt(mean(errs.map((e) => (e - m) ** 2)));
    console.log(`  처음 ${k}시즌으로 내다본 전성기 - 실제: 평균 ${m.toFixed(1)} · 표준편차 ${sd.toFixed(1)} (${errs.length}명)`);
  }
  const at = OUTLOOK.at, marks = [90, 85, 80, 75];
  const sum = { real: marks.map(() => 0), one: marks.map(() => 0), spread: marks.map(() => 0) };
  let n = 0, inside = 0, below = 0, above = 0;
  for (let now = 2004; now <= 2014; now++) for (const p of players) {
    const year = Number(p.set.replace('draft', ''));
    const full = seasonsOf.get(p.id) ?? [], real = curves.get(p.id);
    if (!(year > now - 6 && year <= now) || !real) continue;
    const seen = full.filter((s) => s.season <= now);
    if (!seen.length || seen.at(-1)!.season < now || seen.at(-1)!.age! >= OUTLOOK.until) continue;
    seasonsOf.set(p.id, seen);
    const part = curveOf(p, 0), proj = part ? project(p, part, growth, expPeak(p.draft?.pick ?? 60)) : null;
    const c = { age: seen.at(-1)!.age!, big: bigSeasons(p.id), peak: proj?.peak ?? 0, gap: (proj?.peak ?? 0) - (part?.peak ?? 0) };
    seasonsOf.set(p.id, full);
    if (!part || !proj) continue;
    const q = outlookOf(cases.filter((x) => x.year !== year), c, part.peak);
    const value = (u: number) => { let i = 0; while (i < at.length - 2 && u > at[i + 1]) i++; return Math.round(q[i] + ((q[i + 1] - q[i]) * (clamp(u, at[0], at[at.length - 1]) - at[i])) / (at[i + 1] - at[i])); };
    const draws = Array.from({ length: 100 }, (_, i) => value((i + 0.5) / 100));
    marks.forEach((m, i) => { sum.real[i] += +(Math.round(real.peak) >= m); sum.one[i] += +(Math.round(proj.peak) >= m); sum.spread[i] += draws.filter((x) => x >= m).length / 100; });
    n++; const r = Math.round(real.peak); if (r < q[1]) below++; else if (r > q[5]) above++; else inside++;
  }
  const row = (xs: number[]) => marks.map((m, i) => `${m}+ ${(xs[i] / 11).toFixed(1)}`).join(' · ');
  console.log(`  분포(outlook)의 검증: 2004~2014년에 각각 서서 본 여섯 해 치 젊은 선수 (모두 ${n}명). 전성기가 높은 선수 수 (한 해에 서서 본 평균)`);
  console.log(`    실제            ${row(sum.real)}\n    내다본 값 하나   ${row(sum.one)}\n    분포에서 고르면   ${row(sum.spread)}`);
  console.log(`    실제 전성기가 분포의 10~90% 안 ${(100 * inside / n).toFixed(0)}% (아래 ${(100 * below / n).toFixed(0)}%, 위 ${(100 * above / n).toFixed(0)}%)`);
}

// ---------- 파일 쓰기 ----------
const HEADER = (what: string) => `// 자동 생성 파일: node scripts/nba/build-data.ts
// 손으로 고치지 않는다. 기록은 data-src/*.csv(extract.ts), 손 보정은 data-src/overrides.json을 고친 뒤 다시 만든다.
// ${what}
// 개성(t)은 RATING_KEYS 순서다: hgt str spd jmp end ins dnk ft mid tp oiq diq mdf tdf drb pss reb.
// 곡선(c)은 [전성기, 전성기 나이, 하락 시작 나이]. 능력치 = 수준 + 포지션 원형 + 개성 (draft.ts specRatings). 블록(blk)만 따로 적는다
// grow는 성장 비중(player.ts GROW_KEYS 순서: 위 순서 + blk): 들어올 때의 능력치에서 실제 전성기 시즌들의 능력치 모양 쪽으로 자란다
`;
const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const tw = (b: Built) => `[${RATING_KEYS.map((k) => b.tweaks[k] ?? 0).join(', ')}]`;
function extras(b: Built, roster: boolean) {
  const e: string[] = [];
  if (roster && b.p.draft) e.push(`draft: { year: ${b.p.draft.year}, round: ${b.p.draft.round}, pick: ${b.p.draft.pick}, teamId: ${q(b.p.draft.teamId)} }`);
  if (!roster && b.p.draft && b.p.draft.year >= FIRST_POOL) e.push(`real: { pick: ${b.p.draft.pick}, teamId: ${q(b.p.draft.teamId)} }`);
  if (b.arrives != null) e.push(`arrives: ${b.arrives}`);
  if (b.ceiling != null) e.push(`ceiling: ${b.ceiling}`, `shortfall: ${q(b.shortfall ?? 'other')}`);
  if (b.trait) e.push(`trait: ${q(b.trait)}`);
  if (b.consistency !== 60) e.push(`consistency: ${b.consistency}`);
  if (b.shots !== 1 && !b.byAge?.shots) e.push(`shots: ${b.shots}`);
  if (b.steals !== 1) e.push(`steals: ${b.steals}`);
  if (b.threes !== 1 && !b.byAge?.threes) e.push(`threes: ${b.threes}`);
  if (b.fouls !== 1 && !b.byAge?.fouls) e.push(`fouls: ${b.fouls}`);
  if (b.byAge) e.push(`byAge: { ${(['shots', 'threes', 'fouls'] as const).filter((k) => b.byAge![k]).map((k) => `${k}: [${b.byAge![k]!.join(', ')}]`).join(', ')} }`);
  if (b.ratings.blk != null) e.push(`blk: ${b.ratings.blk}`);
  if (b.retire != null) e.push(`retire: ${b.retire}`);
  if (b.grow) e.push(`grow: [${b.grow.join(', ')}]`);
  if (b.ball) e.push(`ball: [${b.ball.join(', ')}]`);
  if (b.estimated) e.push('estimated: true');
  if (b.outlook) e.push(`outlook: [${b.outlook.join(', ')}]`);
  if (b.hope != null) e.push(`hope: ${b.hope}`);
  return e.length ? `, { ${e.join(', ')} }` : '';
}

function writeRosters(list: Built[]) {
  const teams = [...new Set(list.map((b) => b.p.team))].sort();
  const lines = [
    HEADER('1984-85 개막 로스터: 그 시즌 처음 뛴 구단에서 출전 시간이 많은 12명. 수준·개성은 1983-84와 1984-85 기록에서 (1984-85를 두 배로).'),
    "import { RATING_KEYS } from '../../team/generate.ts';",
    "import type { RosterSpec } from '../types.ts';",
    '',
    "const tweaks = (t: number[]) => Object.fromEntries(RATING_KEYS.map((k, i) => [k, t[i]]).filter(([, v]) => v)) as RosterSpec['tweaks'];",
    'const r = (id: string, kr: string, en: string, teamId: string, pos: number, age: number, exp: number, level: number, c: [number, number, number], t: number[], extra: Partial<RosterSpec> = {}): RosterSpec =>',
    '  ({ id, name: { kr, en }, teamId, pos, age, exp, level, peak: c[0], peakAge: c[1], declineAge: c[2], consistency: 60, tweaks: tweaks(t), ...extra });',
    '',
    'export const ROSTERS_1984: RosterSpec[] = [',
  ];
  for (const team of teams) {
    lines.push(`  // ${team}`);
    for (const b of list.filter((x) => x.p.team === team).sort((x, y) => overall({ id: '', name: '', pos: y.pos, ratings: y.ratings }) - overall({ id: '', name: '', pos: x.pos, ratings: x.ratings }))) {
      lines.push(`  r(${q(b.p.id)}, ${q(b.p.kr)}, ${q(b.p.en)}, ${q(team)}, ${b.pos}, ${b.age}, ${b.p.exp}, ${b.level}, [${b.peak}, ${b.peakAge}, ${b.declineAge}], ${tw(b)}${extras(b, true)}),`);
    }
  }
  lines.push('];', '');
  writeFileSync(join(OUT_DIR, 'rosters-1984.ts'), lines.join('\n'));
}

// 드래프트 풀 파일의 구간 (연도 범위). 파일 하나가 너무 커지지 않게 10년 안팎씩 나눈다
export const DRAFT_FILES: [number, number][] = [[1985, 1990], [1991, 2000], [2001, 2010], [2011, 2020], [2021, 2026]];
const draftFile = ([from, to]: [number, number]) => `draft-${from}-${to}`;
const draftConst = ([from, to]: [number, number]) => `DRAFT_${from}_${to}`;

function writeDraftClasses(list: Built[]) {
  for (const range of DRAFT_FILES) {
    const [from, to] = range;
    const lines = [
      HEADER(`${from}~${to}년 드래프트 풀. 풀(누가 그해에 리그에 들어오는가)은 실제 역사 그대로이고, 지명 순서는 이 세계의 성적이 정한다 (draft.ts).
// 그해 1~3라운드 지명자 전원(NBA에서 못 뛴 선수는 순위로 추정: estimated) + 4라운드 이하에서 NBA에서 뛴 선수 + 미지명으로 그 시즌에 데뷔한 선수.
// 수준·개성은 신인 시즌(늦게 온 선수는 합류한 시즌)과 처음 네 시즌의 기록에서. 나이는 드래프트 때 나이. 아직 뛰는 젊은 선수의 전성기는 내다본 값이다.
// retire는 실제로 은퇴한 시즌의 나이다 (은퇴한 선수만).`),
      "import { RATING_KEYS } from '../../team/generate.ts';",
      "import type { DraftClass, ProspectSpec } from '../types.ts';",
      '',
      "const tweaks = (t: number[]) => Object.fromEntries(RATING_KEYS.map((k, i) => [k, t[i]]).filter(([, v]) => v)) as ProspectSpec['tweaks'];",
      'const p = (id: string, kr: string, en: string, pos: number, age: number, level: number, c: [number, number, number], t: number[], extra: Partial<ProspectSpec> = {}): ProspectSpec =>',
      '  ({ id, name: { kr, en }, pos, age, level, peak: c[0], peakAge: c[1], declineAge: c[2], consistency: 60, tweaks: tweaks(t), ...extra });',
      '',
      `export const ${draftConst(range)}: Record<number, DraftClass> = {`,
    ];
    for (let year = from; year <= to; year++) {
      lines.push(`  ${year}: {`, `    year: ${year},`, '    prospects: [');
      for (const b of list.filter((x) => x.p.set === `draft${year}`)) {
        lines.push(`      p(${q(b.p.id)}, ${q(b.p.kr)}, ${q(b.p.en)}, ${b.pos}, ${b.age}, ${b.level}, [${b.peak}, ${b.peakAge}, ${b.declineAge}], ${tw(b)}${extras(b, false)}),`);
      }
      lines.push('    ],', '  },');
    }
    lines.push('};', '');
    writeFileSync(join(OUT_DIR, `${draftFile(range)}.ts`), lines.join('\n'));
  }
  const index = [
    `// 자동 생성 파일: node scripts/nba/build-data.ts`,
    `// 연도별 드래프트 풀 (${FIRST_POOL}~${LAST_POOL})을 한데 모은다. 풀은 구간별 파일(draft-YYYY-YYYY.ts)에 있다.`,
    "import type { DraftClass } from '../types.ts';",
    ...DRAFT_FILES.map((r) => `import { ${draftConst(r)} } from './${draftFile(r)}.ts';`),
    '',
    `export const DRAFT_CLASSES: Record<number, DraftClass> = { ${DRAFT_FILES.map((r) => `...${draftConst(r)}`).join(', ')} };`,
    '',
  ];
  writeFileSync(join(OUT_DIR, 'draft-classes.ts'), index.join('\n'));
}

// ---------- 요약 ----------
function summarize(built: Built[], report: boolean, expPeak: (pick: number) => number, expRookie: (pick: number) => number) {
  const ovr = (b: Built) => overall({ id: '', name: '', pos: b.pos, ratings: b.ratings });
  const roster = built.filter((b) => b.p.set === 'roster1984');
  const sorted = roster.map(ovr).sort((a, b) => b - a);
  const at = (rank: number) => sorted[Math.min(sorted.length - 1, rank - 1)];
  console.log(`1984-85 로스터 ${roster.length}명 · 종합: 1위 ${at(1)} · 5위 ${at(5)} · 24위(올스타 수) ${at(24)} · 115위(주전 수) ${at(115)} · 200위 ${at(200)} · 최하 ${at(sorted.length)}`);
  const teams = [...new Set(roster.map((b) => b.p.team))];
  const strength = teams.map((t) => {
    const top = roster.filter((b) => b.p.team === t).map(ovr).sort((a, b) => b - a);
    return { t, top5: mean(top.slice(0, 5)), top8: mean(top.slice(0, 8)) };
  }).sort((a, b) => b.top8 - a.top8);
  console.log(`구단 전력(상위 8명 평균): ${strength.map((x) => `${x.t} ${x.top8.toFixed(1)}`).join(' · ')}`);
  for (let y = FIRST_POOL; y <= LAST_POOL; y++) {
    if (!report && y > 1990 && y % 5 !== 0 && y !== LAST_POOL) continue;
    const pool = built.filter((b) => b.p.set === `draft${y}`);
    const best = [...pool].sort((a, b) => b.peak - a.peak).slice(0, 5);
    console.log(`${y} 풀 ${pool.length}명 · 전성기 상위: ${best.map((b) => `${b.p.kr} ${b.peak}`).join(', ')} · 추정 ${pool.filter((b) => b.estimated).length}명`);
  }
  console.log(`순위 기대 전성기: 1순위 ${expPeak(1).toFixed(1)} · 3순위 ${expPeak(3).toFixed(1)} · 10순위 ${expPeak(10).toFixed(1)} · 30순위 ${expPeak(30).toFixed(1)} · 50순위 ${expPeak(50).toFixed(1)} / 신인 종합 1순위 ${expRookie(1).toFixed(1)} · 30순위 ${expRookie(30).toFixed(1)}`);
  const ceil = built.filter((b) => b.ceiling != null);
  console.log(`기대에 못 미친 로터리 지명자 ${ceil.length}명: ${ceil.map((b) => `${b.p.kr}(${b.p.draft?.year} ${b.p.draft?.pick}순위, ${b.peak}→${b.ceiling} ${b.shortfall})`).join(', ')}`);
  if (report) {
    console.log('\n[1984-85 상위 40명] 종합(목표) 전성기 · 능력치');
    for (const b of [...roster].sort((a, b) => ovr(b) - ovr(a)).slice(0, 40)) {
      console.log(`  ${b.p.kr.padEnd(10)} ${b.p.team} ${b.pos} ${b.age}세  ${ovr(b)}(${b.target.toFixed(0)}) 전성기 ${b.peak}/${b.peakAge}~${b.declineAge} 슛욕심 ${b.shots}  ${RATING_KEYS.map((k) => `${k} ${b.ratings[k]}`).join(' ')}`);
    }
  }
}

// 다른 스크립트가 기록 → 종합 환산(targetOvr)만 가져다 쓸 때는 데이터를 다시 만들지 않는다
if (import.meta.main) main();
