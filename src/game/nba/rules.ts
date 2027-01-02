// NBA 판의 리그 규칙과 리그 양상 (docs/NBA_PLAN.md 5절).
// 엔진(match/engine.ts)의 조정 계수(TUNING)는 고교 판 값이 기본이라, NBA 경기를 돌리거나 NBA 선수의 종합 능력치를 셈하기 전에 이 값을 덧입힌다.
// 능력치를 만드는 쪽(scripts/nba/build-data.ts)과 경기를 돌리는 쪽이 같은 값을 써야 한다: reboundSkill은 종합 능력치(overall)의 계산에도 들어간다.
// NBA_1984는 1984-85 시즌에 맞춘 기본값이고, 시즌마다 시대의 양상(페이스, 3점 비중, 3점 성공률)은 eraTuning이, 제도(플레이오프·로스터·지역방어)는 seasonRules가 준다.
// 시대의 양상은 종합 능력치에 들어가지 않는 값만 바꾼다: 같은 선수의 종합은 어느 시즌에 셈해도 같다.
import { TUNING } from '../match/engine.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// 능력치 눈금이 고교 판보다 18쯤 높아(벤치 60·주전 70대), 눈금에 묶인 기준점(…Pivot, midVolumeCap)도 그만큼 올린다
export const NBA_1984 = {
  periodSeconds: 720, // 12분 쿼터
  foulOutLimit: 6,
  possessionMean: 12.8, // 1984-85 페이스(팀당 102.1포제션, Basketball-Reference의 pace 식으로 잰다)에 맞춘 공격 시간
  shotMixWeight: { ...TUNING.shotMixWeight, three: 0.2 }, // 3점이 드물던 시대 (팀당 경기에 3개 안팎)
  // 시대의 3점(eraTuning이 시즌마다 정한다)이 늘어난 만큼은 미드레인지가 내준다. 실제로 2000-01 → 2023-24에 3점은 야투의 17% → 40%, 3m 넘는 2점은 39% → 15%가 되었고
  // 3m 안의 슛(44% → 45%)과 블록 수(구단 경기당 5.3 → 5.1개)는 그대로였다 (Basketball-Reference 시즌 페이지의 거리별 슛, 리그 평균)
  eraThree: 1, threeFromMid: 1,
  // 교체 기준 (엔진 기본값과 같다). 시대마다 주전을 쓰는 시간(MINUTES)에 맞춰 eraTuning이 옮긴다
  tiredEnergy: 0.6, restedEnergy: 0.85,
  // 슛 성공률·슈팅 파울·어시스트: 1984-85 리그 야투 49%, 팀당 자유투 29개, 어시스트 26.3개
  shot: Object.fromEntries(Object.entries(TUNING.shot).map(([k, v]) => [k, { ...v, make: v.make + (k === 'three' ? -0.05 : 0.024), foul: v.foul * 1.25, assist: v.assist * 1.07 }])) as typeof TUNING.shot,
  nonShootingFoul: TUNING.nonShootingFoul, // 슛과 무관한 파울 (엔진 기본값과 같다). 시대의 자유투 비율에 맞춰 eraTuning이 옮긴다
  makeSkill: 0.105, // 고교보다 전력이 고른 리그: 능력치 차이가 점수 차로 덜 번진다 (실제 승수 분포 63~22승)
  // 3점은 슈터의 실력이 크게 갈린다 (실제 3점을 많이 쏜 선수들의 실력 차는 표준편차 2.5%p, 커리 +6.5%p). makeSkill만으로는 3점 능력치 10이 1%p라
  // 스타들의 3점 성공률이 모두 36~38%로 뭉친다. 3점 능력치(build-data.ts TP)는 실력 1%p당 4라, (0.105 + 이 값) × 0.85 × 0.04 ≈ 0.01이 되게 둔다
  threeShooter: 0.19,
  midVolumeCap: 0.7,
  insidePivot: 0.74,
  // 슛을 나누는 무게 (엔진 usagePower, 고교 판 3)와 전술 중심에 맞는 선수에게 몰리는 정도 (focusUsageBias, 고교 판 1).
  // 세계에서 같은 선수·같은 시즌의 36분당 야투 시도가 세계마다 로그 표준편차 0.20으로 흔들려 슛을 몰아 쏘는 선수가 실제보다 많았다
  // (1500분 넘게 뛴 선수의 상위 1% 24.9개, 실제 21.8개. 25점 넘는 선수 시즌당 9~16명, 실제 4~10명). 능력치가 실제와 조금만 달라도 세제곱으로 몫이 바뀌고,
  // AI 구단의 전술(골밑·외곽 중심)이 선수의 몫을 0.5~1.8배로 바꾼 탓이다. 2제곱·0.5에서 세계 사이의 흔들림이 0.20 → 0.17·0.16으로 준다. 선수의 몫은 성향(shots)이 더 정한다
  usagePower: 2, focusUsageBias: 0.5,
  // 키: 실제 3피트 안 야투 성공률은 키를 따라 오른다 (Basketball-Reference 거리별 슛, 1997-98~2024-25 PG 0.56~0.62, C 0.63~0.70. 3~10피트도 C가 4~5%p 높다).
  // 엔진은 맡은 선수의 골밑 수비가 키를 지워, 이것이 없으면 센터의 골밑슛이 가드보다 덜 들어갔다 (2000-01 실제 로스터 재현 C 0.51, PG 0.53)
  sizeMake: { rim: 0.27, post: 0.13 }, sizePivot: 0.7,
  endurancePivot: 0.8,
  passPivot: 0.65,
  // 교체: 48분에 110점씩 나는 리그라 17점 차는 아직 승부가 난 것이 아니다. 주전을 일찍 빼지 않는다 (래리 버드 39.5분)
  garbageMargin: 24, garbageMarginEarly: 32,
  // 경기마다의 기복: 82경기 리그는 한 경기의 운이 고교 단판보다 작다 (실제 평균 점수 차 11점 안팎)
  formSd: 0.008, formInconsistency: 0.02, runBoostMax: 0.02,
  // 앞선 팀은 일찍부터 무리하지 않는다 (강팀의 득실차가 실제처럼 승수에 비해 덜 벌어진다: 실제 득실 1점당 2.4~2.7승).
  // -0.1에서는 20점 넘게 갈린 경기가 16%(실제의 평균 점수 차 11점 안팎보다 크다)였고 득실 1점당 2.3승이었다
  coastMargin: 7, coastMake: -0.13, coastSeconds: 1.5,
  // 파울 작전은 4~10점 질 때만: 1~3점 지는 팀은 마지막 공격을 막고 동점·역전을 노린다. 1점 차부터 걸면 1~3점 차 경기가 사라지고
  // 파울로 벌어진 9점 차 경기가 튀었다 (3점 안에서 끝난 경기 14% → 17.5%)
  lateFoul: { seconds: 35, min: 4, max: 10 },
  // 한 번에 더 오래 뛰고 벤치에서 더 오래 쉬도록 소모와 회복을 함께 늦춘다.
  breakRecovery: { quarter: 0.12, half: 0.32 },
  energyDrain: 0.00044, energyRecover: 0.0006, enduranceDrain: 3.0,
  // 기록의 분포 (1984-85: 팀당 리바운드 43.5, 블록 5.3, 턴오버 18.0, 스틸 8.6)
  // 블록 능력치는 실제 블록 비율의 4제곱근에 비례한다 (build-data.ts BLK). 개인 몫(blockPower 4)과 팀 합계를 모두 4제곱으로 두면 블록 수가 실제 비율을 따른다
  blockPivot: 0.6, blockTeamPower: 4, blockTeamExp: 4,
  // 리바운드: 리바운드 능력치(실제 리바운드 비율의 세제곱근에 비례, build-data.ts REB)만으로 셈하고 3.3제곱 비율로 나눈다.
  // 능력치의 세제곱보다 조금 더 가파르게 나눠야 리바운드 전문가(모제스 말론 13.1개)의 몫이 실제만큼 나온다.
  // 키·점프·힘은 그 능력치를 만든 실제 기록에 이미 들어 있다 (키만 큰 카림 압둘자바가 리바운드 전문가만큼 잡지 않게). 종합 능력치에도 들어간다
  reboundPower: 3.3,
  reboundSkill: 1,
  homeMake: 0.018, // 홈 이점: 홈 승률 약 60%, 3점 안팎
  assistSkill: 1,
  assistTeam: 3.5, // 팀 패스 능력이 팀 어시스트 수를 가른다 (1984-85 팀당 21.5~31.4개, 표준편차 2.1)
  assistPower: 6, // 패스 능력치(build-data.ts AST)가 실제 어시스트 비율을 따르게 (아이재아 토마스 13.9개, 매직 존슨 12.6개)
  teamRebound: 0.11, // 빗나간 슛의 일부는 아무도 못 잡는다 (팀 리바운드)
  offReboundWeight: 0.46,
  turnoverBase: 0.16,
  stealShare: 0.49,
  // 리그 평균에 묶인 기준점 (1984-85 개막 로스터의 평균, LEAGUE_1984). 시즌마다 그 리그의 평균으로 옮긴다 (leaguePivots)
  shooterPivot: 0.452, // 존: 3점 능력이 리그 평균인 팀에게는 존의 외곽 보정이 기본값(zone.outsideMake)만큼만. 슈터의 실력(threeShooter)도 여기서 잰다
  softPivot: -0.007, // 공격 중심: 상대의 외곽·골밑 수비 차이가 리그 평균이면 득도 실도 없다
  spread: { ...TUNING.spread, spacingPivot: 0.512 }, // 5아웃: 리그 평균보다 3점이 조금 나은 팀부터 돌파 공간이 열린다 (고교 판과 같은 간격)
};

// 기준점을 잰 1984-85 개막 로스터의 평균 (구단마다 종합 상위 8명의 능력 묶음). 블록은 네제곱 평균이 아니라 산술 평균이다
export const LEAGUE_1984 = { three: 0.452, soft: -0.007, passing: 0.719, blocking: 0.57 };
export type LeagueAverages = typeof LEAGUE_1984;
// 시즌의 리그 평균에 맞춘 기준점: 선수들의 능력 분포가 시대마다 달라도(3점 능력은 갈수록 오른다) 전술의 득실과 블록·어시스트 수가 1984-85와 같은 눈금으로 나온다
export function leaguePivots(avg: LeagueAverages) {
  return {
    shooterPivot: avg.three,
    softPivot: avg.soft,
    spread: { ...NBA_1984.spread, spacingPivot: avg.three + (NBA_1984.spread.spacingPivot - LEAGUE_1984.three) },
    passPivot: NBA_1984.passPivot + (avg.passing - LEAGUE_1984.passing),
    blockPivot: (NBA_1984.blockPivot * avg.blocking) / LEAGUE_1984.blocking,
  };
}

// 엔진의 조정 계수에 NBA 규칙을 덧입힌다 (전역 TUNING을 바꾼다). 여러 번 불러도 같다.
// season을 주면 그 시즌의 시대 양상(페이스·3점 비중·3점 성공률)까지 덧입힌다. 없으면 1984-85. adjust: 세계마다의 보정 (league.ts EraAdjust)
// league: 그 시즌 리그의 평균 (league.ts leagueAverages). 주면 리그 평균에 묶인 기준점을 옮긴다
export const applyNbaRules = (season = 1984, adjust?: EraAdjust, league?: LeagueAverages) =>
  Object.assign(TUNING, NBA_1984, eraTuning(season, adjust), league ? leaguePivots(league) : {});

// ---------- 시대의 양상 ----------

// 리그 평균 (Basketball-Reference 'League Average'): 시즌, 페이스(48분당 포제션), 야투 가운데 3점 시도의 비율, 3점 성공률, 2점 성공률.
// 2점 성공률은 eFG%·3점 시도 비율·3점 성공률에서 셈한다. 2026-27은 시즌 초 기록이라 2025-26 값을 쓴다
export const ERA: [number, number, number, number, number][] = [
  [1984, 102.1, 0.035, 0.282, 0.499], [1985, 102.1, 0.038, 0.281, 0.496], [1986, 100.8, 0.053, 0.301, 0.49], [1987, 99.6, 0.057, 0.316, 0.49], [1988, 100.6, 0.074, 0.323, 0.489],
  [1989, 98.3, 0.076, 0.331, 0.488], [1990, 97.8, 0.082, 0.316, 0.488], [1991, 96.6, 0.087, 0.338, 0.485], [1992, 96.8, 0.104, 0.336, 0.489], [1993, 95.1, 0.117, 0.333, 0.483],
  [1994, 92.9, 0.188, 0.359, 0.491], [1995, 91.8, 0.2, 0.367, 0.486], [1996, 90.1, 0.212, 0.36, 0.48], [1997, 90.3, 0.159, 0.346, 0.47], [1998, 88.9, 0.168, 0.339, 0.457],
  [1999, 93.1, 0.167, 0.353, 0.468], [2000, 91.3, 0.17, 0.354, 0.461], [2001, 90.7, 0.181, 0.354, 0.465], [2002, 91.0, 0.182, 0.349, 0.463], [2003, 90.1, 0.187, 0.347, 0.46],
  [2004, 90.9, 0.196, 0.356, 0.469], [2005, 90.5, 0.202, 0.358, 0.478], [2006, 91.9, 0.213, 0.358, 0.485], [2007, 92.4, 0.222, 0.362, 0.484], [2008, 91.7, 0.224, 0.367, 0.485],
  [2009, 92.7, 0.222, 0.355, 0.492], [2010, 92.1, 0.222, 0.358, 0.487], [2011, 91.3, 0.226, 0.349, 0.476], [2012, 92.0, 0.243, 0.359, 0.482], [2013, 93.9, 0.259, 0.36, 0.487],
  [2014, 93.9, 0.268, 0.35, 0.485], [2015, 95.8, 0.285, 0.354, 0.49], [2016, 96.4, 0.316, 0.358, 0.503], [2017, 97.3, 0.337, 0.362, 0.51], [2018, 100.0, 0.359, 0.355, 0.519],
  [2019, 100.3, 0.384, 0.358, 0.524], [2020, 99.2, 0.392, 0.367, 0.53], [2021, 98.2, 0.399, 0.354, 0.533], [2022, 99.1, 0.387, 0.361, 0.547], [2023, 98.5, 0.395, 0.366, 0.546],
  [2024, 98.8, 0.421, 0.36, 0.545], [2025, 99.4, 0.415, 0.36, 0.55], [2026, 98.1, 0.431, 0.36, 0.55],
];
// 리그의 실책·가로채기·어시스트: 시즌, 포제션당 실책, 실책 가운데 가로채기의 몫, 야투 성공 가운데 어시스트의 몫.
// data-src의 선수 기록 합계(seasons.csv)와 구단 페이스(teams.csv)로 셈했다. 실책은 1984-85 100포제션당 17.0개에서 2024-25 13.5개로 줄었고, 가로채기의 몫은 0.49에서 0.61로 늘었다
export const BOX: [number, number, number, number][] = [
  [1984, 0.1703, 0.485, 0.598], [1985, 0.1656, 0.499, 0.602], [1986, 0.1595, 0.517, 0.607], [1987, 0.1602, 0.519, 0.613], [1988, 0.1640, 0.536, 0.607],
  [1989, 0.1552, 0.545, 0.596], [1990, 0.1578, 0.550, 0.599], [1991, 0.1545, 0.571, 0.593], [1992, 0.1575, 0.554, 0.607], [1993, 0.1611, 0.576, 0.621],
  [1994, 0.1647, 0.537, 0.614], [1995, 0.1651, 0.523, 0.613], [1996, 0.1655, 0.545, 0.611], [1997, 0.1632, 0.565, 0.613], [1998, 0.1636, 0.572, 0.606],
  [1999, 0.1587, 0.533, 0.606], [2000, 0.1567, 0.543, 0.610], [2001, 0.1514, 0.565, 0.606], [2002, 0.1556, 0.556, 0.602], [2003, 0.1575, 0.557, 0.609],
  [2004, 0.1516, 0.542, 0.592], [2005, 0.1503, 0.520, 0.575], [2006, 0.1566, 0.498, 0.584], [2007, 0.1457, 0.537, 0.584], [2008, 0.1459, 0.541, 0.566],
  [2009, 0.1455, 0.533, 0.564], [2010, 0.1466, 0.539, 0.575], [2011, 0.1508, 0.550, 0.572], [2012, 0.1506, 0.560, 0.596], [2013, 0.1480, 0.547, 0.583],
  [2014, 0.1447, 0.564, 0.587], [2015, 0.1433, 0.569, 0.581], [2016, 0.1371, 0.575, 0.580], [2017, 0.1375, 0.563, 0.582], [2018, 0.1339, 0.564, 0.599],
  [2019, 0.1367, 0.550, 0.596], [2020, 0.1315, 0.573, 0.603], [2021, 0.1304, 0.583, 0.607], [2022, 0.1338, 0.542, 0.603], [2023, 0.1289, 0.579, 0.632],
  [2024, 0.1346, 0.605, 0.637], [2025, 0.1350, 0.606, 0.636]
];
// 자유투·공격 리바운드·블록: 시즌, 야투 시도당 자유투 시도, 리바운드 가운데 공격 리바운드의 몫, 2점 시도당 블록. data-src seasons.csv 선수 기록의 합으로 셈했다.
// 자유투는 0.33에서 0.25 안팎으로, 공격 리바운드의 몫은 0.33에서 0.22~0.25로 줄었고(속공을 막으려 돌아간다), 블록은 2점이 골밑에 몰리며 0.061에서 0.09 남짓으로 늘었다
export const RATES: [number, number, number, number][] = [
  [1984, 0.330, 0.329, 0.0614], [1985, 0.342, 0.324, 0.0612], [1986, 0.344, 0.334, 0.0652], [1987, 0.332, 0.328, 0.0643], [1988, 0.326, 0.331, 0.0644],
  [1989, 0.328, 0.321, 0.0619], [1990, 0.321, 0.323, 0.0653], [1991, 0.306, 0.329, 0.0692], [1992, 0.322, 0.319, 0.0675], [1993, 0.315, 0.322, 0.0697],
  [1994, 0.332, 0.314, 0.0782], [1995, 0.329, 0.305, 0.0788], [1996, 0.319, 0.308, 0.0782], [1997, 0.330, 0.314, 0.0757], [1998, 0.330, 0.302, 0.0763],
  [1999, 0.307, 0.289, 0.0756], [2000, 0.309, 0.282, 0.0786], [2001, 0.293, 0.288, 0.0786], [2002, 0.303, 0.284, 0.0760], [2003, 0.303, 0.286, 0.0779],
  [2004, 0.325, 0.287, 0.0754], [2005, 0.333, 0.272, 0.0744], [2006, 0.328, 0.271, 0.0736], [2007, 0.306, 0.266, 0.0747], [2008, 0.306, 0.267, 0.0764],
  [2009, 0.300, 0.262, 0.0763], [2010, 0.300, 0.263, 0.0771], [2011, 0.275, 0.269, 0.0807], [2012, 0.270, 0.265, 0.0825], [2013, 0.285, 0.255, 0.0767],
  [2014, 0.273, 0.251, 0.0785], [2015, 0.276, 0.238, 0.0819], [2016, 0.271, 0.232, 0.0810], [2017, 0.253, 0.223, 0.0845], [2018, 0.259, 0.229, 0.0868],
  [2019, 0.261, 0.224, 0.0892], [2020, 0.247, 0.221, 0.0900], [2021, 0.249, 0.231, 0.0889], [2022, 0.267, 0.239, 0.0859], [2023, 0.245, 0.241, 0.0948],
  [2024, 0.243, 0.251, 0.0941], [2025, 0.265, 0.258, 0.0921], [2026, 0.274, 0.271, 0.0964],
];
export const ratesOf = (season: number) => {
  const row = RATES.find((r) => r[0] === season) ?? (season < RATES[0][0] ? RATES[0] : RATES.at(-1)!);
  return { ftr: row[1], orb: row[2], blk: row[3] };
};
const odds = (p: number) => p / (1 - p);
// 주전을 얼마나 오래 쓰는가: 시즌, 경기의 70% 넘게 뛴 선수 가운데 출전 시간 상위 30명의 평균(분). data-src seasons.csv로 셈했다.
// 2009-10까지 37~40분이던 것이 2014-15부터 35분 안팎으로 줄었다 (36분 넘게 뛴 선수도 시즌당 30~45명에서 3~12명으로)
export const MINUTES: [number, number][] = [
  [1984, 36.7], [1985, 36.1], [1986, 37.5], [1987, 37.2], [1988, 37.6], [1989, 37.4], [1990, 37.9], [1991, 38.1], [1992, 38.2], [1993, 37.8],
  [1994, 38.0], [1995, 38.6], [1996, 39.3], [1997, 38.7], [1998, 38.4], [1999, 38.5], [2000, 39.9], [2001, 39.2], [2002, 39.6], [2003, 38.6],
  [2004, 38.7], [2005, 39.3], [2006, 38.2], [2007, 38.4], [2008, 37.8], [2009, 37.8], [2010, 37.1], [2011, 36.4], [2012, 36.9], [2013, 36.3],
  [2014, 35.2], [2015, 35.4], [2016, 35.3], [2017, 35.0], [2018, 34.6], [2019, 35.0], [2020, 34.9], [2021, 35.1], [2022, 35.7], [2023, 35.5],
  [2024, 35.5], [2025, 34.5]
];
export const minutesOf = (season: number) => (MINUTES.find((r) => r[0] === season) ?? (season < MINUTES[0][0] ? MINUTES[0] : MINUTES.at(-1)!))[1];
export const boxOf = (season: number) => {
  const row = BOX.find((r) => r[0] === season) ?? (season < BOX[0][0] ? BOX[0] : BOX.at(-1)!);
  return { tov: row[1], stl: row[2], ast: row[3] };
};
export const eraOf = (season: number) => {
  const row = ERA.find((r) => r[0] === season) ?? (season < ERA[0][0] ? ERA[0] : ERA.at(-1)!);
  return { season: row[0], pace: row[1], threeRate: row[2], threePct: row[3], twoPct: row[4] };
};

// 시대 양상 -> 엔진 계수. 1984-85(NBA_1984)를 기준으로 비례해 옮긴다.
//   공격 시간: 페이스에 반비례 (paceExp 제곱)
//   3점 비중: 3점 시도 비율의 비에 따라 3점의 오즈를 곱한다 (threeExp 제곱, 엔진 eraThree). 선수의 3점 능력치는 같은 시즌 안에서 견준 값이라(build-data.ts) 시대가 바뀌어도 고르다
//   3점 성공률: 실제 성공률의 차이만큼 (threeMake배)
// 같은 3점 비중이라도 선수들의 3점 능력이 시대마다 달라(1980년대 선수는 3점을 덜 연습했다, build-data.ts TP_ERA) 실제 기록이 어긋난다.
// 그래서 세계마다 지난 시즌의 실제 기록(이 세계)과 그 시즌의 실제 역사를 견줘 다음 시즌의 보정을 고친다 (adjust, league.ts에서 시즌마다)
export const ERA_FIT = { paceExp: 1.15, threeExp: 1.05, threeMake: 0.8, twoMake: 1 };
// 공격 시간 배율, 3점 비중 배율, 3점 성공률 더하기, 2점 성공률 더하기, 실책·가로채기 몫·어시스트 배율, 주전이 버티는 정도(작을수록 일찍 쉰다),
// 파울(자유투)·공격 리바운드(오즈)·블록 배율
export interface EraAdjust { pace: number; three: number; make: number; two?: number; tov?: number; stl?: number; ast?: number; minutes?: number; ft?: number; orb?: number; blk?: number }
export function eraTuning(season: number, adjust: EraAdjust = { pace: 1, three: 1, make: 0 }) {
  const base = eraOf(1984), e = eraOf(season);
  const box0 = boxOf(1984), box = boxOf(season);
  const tov = adjust.tov ?? 1, stl = adjust.stl ?? 1, ast = adjust.ast ?? 1, minutes = adjust.minutes ?? 1, ft = adjust.ft ?? 1, orb = adjust.orb ?? 1, blk = adjust.blk ?? 1;
  if (e.season === base.season && adjust.pace === 1 && adjust.three === 1 && !adjust.make && !adjust.two && tov === 1 && stl === 1 && ast === 1 && minutes === 1 && ft === 1 && orb === 1 && blk === 1) return {};
  const shot = NBA_1984.shot;
  const r0 = ratesOf(1984), r = ratesOf(season);
  const astRate = (box.ast / box0.ast) * ast;
  // 파울은 자유투 비율의 비만큼, 블록은 2점 시도당 블록의 비만큼, 공격 리바운드는 몫의 오즈의 비만큼 (엔진에서 공격 리바운드의 몫 = 공격 무게 / (공격 무게 + 수비 무게))
  const ftRate = (r.ftr / r0.ftr) * ft, blkRate = (r.blk / r0.blk) * blk;
  const adj = (k: keyof typeof shot) => ({ foul: shot[k].foul * ftRate, block: shot[k].block * blkRate });
  const two = (k: 'rim' | 'post' | 'mid') => ({ ...shot[k], ...adj(k), make: shot[k].make + ERA_FIT.twoMake * (e.twoPct - base.twoPct) + (adjust.two ?? 0), assist: shot[k].assist * astRate });
  return {
    possessionMean: NBA_1984.possessionMean * (base.pace / e.pace) ** ERA_FIT.paceExp * adjust.pace,
    eraThree: (e.threeRate / base.threeRate) ** ERA_FIT.threeExp * adjust.three,
    shot: { ...shot, rim: two('rim'), post: two('post'), mid: two('mid'), three: { ...shot.three, ...adj('three'), make: shot.three.make + ERA_FIT.threeMake * (e.threePct - base.threePct) + adjust.make, assist: shot.three.assist * astRate } },
    nonShootingFoul: NBA_1984.nonShootingFoul * ftRate,
    offReboundWeight: NBA_1984.offReboundWeight * (odds(r.orb) / odds(r0.orb)) * orb,
    turnoverBase: NBA_1984.turnoverBase * (box.tov / box0.tov) * tov,
    stealShare: Math.min(0.95, NBA_1984.stealShare * (box.stl / box0.stl) * stl),
    // 지친 선수를 빼는 기준과 다시 넣는 기준: 1에서 떨어진 몫을 minutes배로 (작으면 덜 지쳐도 뺀다)
    tiredEnergy: 1 - (1 - NBA_1984.tiredEnergy) * minutes,
    restedEnergy: 1 - (1 - NBA_1984.restedEnergy) * minutes,
  };
}
// 한 시즌의 이 세계 기록(포제션, 3점 시도 비율, 3점 성공률, 2점 성공률, 실책·가로채기·어시스트)으로 보정을 고친다. 반쯤만 고쳐 해마다의 운에 휘둘리지 않게
export const ERA_LEARN = 0.8;
// 실책(포제션당)·가로채기(실책 가운데 몫)·어시스트(야투 성공 가운데 몫)도 같은 식으로 그 시즌의 리그(BOX)에 맞춘다. 주전의 출전 시간은 MINUTES에
// 주전의 출전 시간(minutes)은 버티는 정도의 몇 제곱으로 움직이므로 MINUTES_LEARN만큼 더 크게 고친다
export const MINUTES_LEARN = 2;
export function learnEra(adjust: EraAdjust, season: number, measured: { pace: number; threeRate: number; threePct: number; twoPct: number; tovRate?: number; stlShare?: number; astShare?: number; top30?: number; ftRate?: number; orbShare?: number; blkRate?: number }): EraAdjust {
  const e = eraOf(season), b = boxOf(season), rt = ratesOf(season);
  const ratio = (cur: number | undefined, real: number, got: number | undefined) => (cur ?? 1) * (got ? (real / got) ** ERA_LEARN : 1);
  return {
    pace: adjust.pace * (measured.pace / e.pace) ** ERA_LEARN,
    three: adjust.three * (e.threeRate / Math.max(0.005, measured.threeRate)) ** ERA_LEARN,
    make: adjust.make + ERA_LEARN * (e.threePct - measured.threePct),
    two: (adjust.two ?? 0) + ERA_LEARN * (e.twoPct - measured.twoPct),
    tov: ratio(adjust.tov, b.tov, measured.tovRate),
    stl: ratio(adjust.stl, b.stl, measured.stlShare),
    ast: ratio(adjust.ast, b.ast, measured.astShare),
    minutes: clamp((adjust.minutes ?? 1) * (measured.top30 ? (minutesOf(season) / measured.top30) ** (ERA_LEARN * MINUTES_LEARN) : 1), 0.5, 1.5),
    ft: ratio(adjust.ft, rt.ftr, measured.ftRate),
    orb: (adjust.orb ?? 1) * (measured.orbShare ? (odds(rt.orb) / odds(measured.orbShare)) ** ERA_LEARN : 1),
    blk: ratio(adjust.blk, rt.blk, measured.blkRate),
  };
}

// ---------- 제도 ----------

export interface SeasonRules {
  season: number;
  rosterMax: number; // 로스터 한도 (1984~2004 12명, 2005~ 15명)
  rosterMin: number; // 이보다 적으면 자유계약 선수로 채운다
  firstRoundBestOf: 5 | 7; // 플레이오프 1라운드 (2003년 플레이오프 = 2002-03 시즌부터 7전)
  playIn: boolean; // 2020-21 시즌부터: 각 콘퍼런스 7~10위가 마지막 두 자리를 다툰다
  divisionSeeds: number; // 디비전 1위가 보장받는 시드 (1984~2003 2, 2004~05 3, 2006~14 4, 2015~ 없음)
  zone: boolean; // 지역방어 (2001-02 시즌부터 허용)
}

export function seasonRules(season: number): SeasonRules {
  return {
    season,
    rosterMax: season >= 2005 ? 15 : 12,
    rosterMin: season >= 2005 ? 13 : 11,
    firstRoundBestOf: season >= 2002 ? 7 : 5,
    playIn: season >= 2020,
    divisionSeeds: season >= 2015 ? 0 : season >= 2006 ? 4 : season >= 2004 ? 3 : 2,
    zone: season >= 2001,
  };
}

// 샐러리캡 (백만 달러, 시즌 시작 해). 연봉은 캡에 대한 비율로 저장하고, 보여 줄 때만 이 값을 곱한다
export const SALARY_CAP: [number, number][] = [
  [1984, 3.6], [1985, 4.233], [1986, 4.945], [1987, 6.164], [1988, 7.232], [1989, 9.802], [1990, 11.871], [1991, 12.5], [1992, 14.0], [1993, 15.175],
  [1994, 15.964], [1995, 23.0], [1996, 24.363], [1997, 26.9], [1998, 30.0], [1999, 34.0], [2000, 35.5], [2001, 42.5], [2002, 40.271], [2003, 43.84],
  [2004, 43.87], [2005, 49.5], [2006, 53.135], [2007, 55.63], [2008, 58.68], [2009, 57.7], [2010, 58.044], [2011, 58.044], [2012, 58.044], [2013, 58.679],
  [2014, 63.065], [2015, 70.0], [2016, 94.143], [2017, 99.093], [2018, 101.869], [2019, 109.14], [2020, 109.14], [2021, 112.414], [2022, 123.655],
  [2023, 136.021], [2024, 140.588], [2025, 154.647], [2026, 165.0],
];
export const capOf = (season: number) => (SALARY_CAP.find((r) => r[0] === season) ?? (season < 1984 ? SALARY_CAP[0] : SALARY_CAP.at(-1)!))[1];
