// NBA 판의 리그 규칙과 리그 양상 (docs/NBA_PLAN.md 5절).
// 엔진(match/engine.ts)의 조정 계수(TUNING)는 고교 판 값이 기본이라, NBA 경기를 돌리거나 NBA 선수의 종합 능력치를 셈하기 전에 이 값을 덧입힌다.
// 능력치를 만드는 쪽(scripts/nba/build-data.ts)과 경기를 돌리는 쪽이 같은 값을 써야 한다: reboundSkill은 종합 능력치(overall)의 계산에도 들어간다.
// NBA_1984는 1984-85 시즌에 맞춘 기본값이고, 시즌마다 시대의 양상(페이스, 3점 비중, 3점 성공률)은 eraTuning이, 제도(플레이오프·로스터·지역방어)는 seasonRules가 준다.
// 시대의 양상은 종합 능력치에 들어가지 않는 값만 바꾼다: 같은 선수의 종합은 어느 시즌에 셈해도 같다.
import { TUNING } from '../match/engine.ts';

// 능력치 눈금이 고교 판보다 18쯤 높아(벤치 60·주전 70대), 눈금에 묶인 기준점(…Pivot, midVolumeCap)도 그만큼 올린다
export const NBA_1984 = {
  periodSeconds: 720, // 12분 쿼터
  foulOutLimit: 6,
  possessionMean: 12.8, // 1984-85 페이스(팀당 102.1포제션, Basketball-Reference의 pace 식으로 잰다)에 맞춘 공격 시간
  shotMixWeight: { ...TUNING.shotMixWeight, three: 0.2 }, // 3점이 드물던 시대 (팀당 경기에 3개 안팎)
  // 슛 성공률·슈팅 파울·어시스트: 1984-85 리그 야투 49%, 팀당 자유투 29개, 어시스트 26.3개
  shot: Object.fromEntries(Object.entries(TUNING.shot).map(([k, v]) => [k, { ...v, make: v.make + (k === 'three' ? -0.05 : 0.024), foul: v.foul * 1.25, assist: v.assist * 1.07 }])) as typeof TUNING.shot,
  makeSkill: 0.105, // 고교보다 전력이 고른 리그: 능력치 차이가 점수 차로 덜 번진다 (실제 승수 분포 63~22승)
  midVolumeCap: 0.7,
  insidePivot: 0.74,
  endurancePivot: 0.8,
  passPivot: 0.65,
  // 교체: 48분에 110점씩 나는 리그라 17점 차는 아직 승부가 난 것이 아니다. 주전을 일찍 빼지 않는다 (래리 버드 39.5분)
  garbageMargin: 24, garbageMarginEarly: 32,
  // 경기마다의 기복: 82경기 리그는 한 경기의 운이 고교 단판보다 작다 (실제 평균 점수 차 11점 안팎)
  formSd: 0.008, formInconsistency: 0.02, runBoostMax: 0.02,
  coastMargin: 7, coastMake: -0.1, coastSeconds: 1.5, // 앞선 팀은 일찍부터 무리하지 않는다 (강팀의 득실차가 실제처럼 승수에 비해 덜 벌어진다: 득실 1점당 약 2.9승)
  energyDrain: 0.00088, enduranceDrain: 4.5,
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
  shooterPivot: 0.53, // 존: 3점 능력이 리그 평균인 팀에게는 존의 외곽 보정이 기본값(zone.outsideMake)만큼만
  softPivot: -0.007, // 공격 중심: 상대의 외곽·골밑 수비 차이가 리그 평균이면 득도 실도 없다
  spread: { ...TUNING.spread, spacingPivot: 0.59 }, // 5아웃: 리그 평균보다 3점이 조금 나은 팀부터 돌파 공간이 열린다 (고교 판과 같은 간격)
};

// 기준점을 잰 1984-85 개막 로스터의 평균 (구단마다 종합 상위 8명의 능력 묶음). 블록은 네제곱 평균이 아니라 산술 평균이다
export const LEAGUE_1984 = { three: 0.53, soft: -0.007, passing: 0.719, blocking: 0.57 };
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
export const eraOf = (season: number) => {
  const row = ERA.find((r) => r[0] === season) ?? (season < ERA[0][0] ? ERA[0] : ERA.at(-1)!);
  return { season: row[0], pace: row[1], threeRate: row[2], threePct: row[3], twoPct: row[4] };
};

// 시대 양상 -> 엔진 계수. 1984-85(NBA_1984)를 기준으로 비례해 옮긴다.
//   공격 시간: 페이스에 반비례 (paceExp 제곱)
//   3점 비중: 3점 시도 비율의 비에 따라 (threeExp 제곱). 선수의 3점 능력치는 같은 시즌 안에서 견준 값이라(build-data.ts) 시대가 바뀌어도 고르다
//   3점 성공률: 실제 성공률의 차이만큼 (threeMake배)
// 같은 3점 비중이라도 선수들의 3점 능력이 시대마다 달라(1980년대 선수는 3점을 덜 연습했다, build-data.ts TP_ERA) 실제 기록이 어긋난다.
// 그래서 세계마다 지난 시즌의 실제 기록(이 세계)과 그 시즌의 실제 역사를 견줘 다음 시즌의 보정을 고친다 (adjust, league.ts에서 시즌마다)
export const ERA_FIT = { paceExp: 1.15, threeExp: 1.05, threeMake: 0.8, twoMake: 1 };
export interface EraAdjust { pace: number; three: number; make: number; two?: number } // 공격 시간 배율, 3점 비중 배율, 3점 성공률 더하기, 2점 성공률 더하기
export function eraTuning(season: number, adjust: EraAdjust = { pace: 1, three: 1, make: 0 }) {
  const base = eraOf(1984), e = eraOf(season);
  if (e.season === base.season && adjust.pace === 1 && adjust.three === 1 && !adjust.make && !adjust.two) return {};
  const shot = NBA_1984.shot;
  const two = (k: 'rim' | 'post' | 'mid') => ({ ...shot[k], make: shot[k].make + ERA_FIT.twoMake * (e.twoPct - base.twoPct) + (adjust.two ?? 0) });
  return {
    possessionMean: NBA_1984.possessionMean * (base.pace / e.pace) ** ERA_FIT.paceExp * adjust.pace,
    shotMixWeight: { ...NBA_1984.shotMixWeight, three: NBA_1984.shotMixWeight.three * (e.threeRate / base.threeRate) ** ERA_FIT.threeExp * adjust.three },
    shot: { ...shot, rim: two('rim'), post: two('post'), mid: two('mid'), three: { ...shot.three, make: shot.three.make + ERA_FIT.threeMake * (e.threePct - base.threePct) + adjust.make } },
  };
}
// 한 시즌의 이 세계 기록(포제션, 3점 시도 비율, 3점 성공률, 2점 성공률)으로 보정을 고친다. 반쯤만 고쳐 해마다의 운에 휘둘리지 않게
export const ERA_LEARN = 0.8;
export function learnEra(adjust: EraAdjust, season: number, measured: { pace: number; threeRate: number; threePct: number; twoPct: number }): EraAdjust {
  const e = eraOf(season);
  return {
    pace: adjust.pace * (measured.pace / e.pace) ** ERA_LEARN,
    three: adjust.three * (e.threeRate / Math.max(0.005, measured.threeRate)) ** ERA_LEARN,
    make: adjust.make + ERA_LEARN * (e.threePct - measured.threePct),
    two: (adjust.two ?? 0) + ERA_LEARN * (e.twoPct - measured.twoPct),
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
