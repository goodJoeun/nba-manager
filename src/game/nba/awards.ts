// 시즌 수상 (docs/NBA_PLAN.md 4.6절): 기록에서 공식으로 뽑는다.
//   MVP: 경기당 게임 스코어(홀린저) × (0.6 + 팀 승률). 이긴 팀의 에이스가 받는다
//   신인왕: 신인 가운데 경기당 게임 스코어
//   올해의 수비 선수: 수비 능력치(수비IQ·대인·팀 수비)와 경기당 스틸·블록·수비 리바운드, 팀 승률
//   올 NBA: MVP 점수 순으로 가드 2·포워드 2·센터 1씩 세 팀
//   부문 1위: 경기당 득점·리바운드·어시스트·스틸·블록
// 상의 자격: 정규 시즌의 70% 이상 출전 (신인왕은 절반)
import { gameScore, ovrOf, perGame } from './player.ts';
import type { NbaPlayer, Record82, SeasonAwards } from './types.ts';
import { winPct } from './playoffs.ts';
import { leagueShort } from '../world/world.ts';

export const AWARD_MIN = { share: 0.7, rookieShare: 0.5, games: 82 };

export interface Candidate { p: NbaPlayer; teamId: string }

export const mvpScore = (p: NbaPlayer, record: Record82) => (gameScore(p.stats) / Math.max(1, p.stats.gp)) * (0.6 + winPct(record));
const defScore = (p: NbaPlayer, record: Record82) =>
  (p.ratings.diq + p.ratings.mdf + p.ratings.tdf) / 3 + 3 * perGame(p.stats, 'stl') + 3 * perGame(p.stats, 'blk') + 0.5 * perGame(p.stats, 'drb') + 10 * winPct(record);

const group = (pos: number) => (pos <= 2 ? 0 : pos <= 4 ? 1 : 2); // 가드·포워드·센터

export function seasonAwards(all: Candidate[], table: Record<string, Record82>): SeasonAwards {
  const games = AWARD_MIN.games;
  const eligible = all.filter((c) => c.p.stats.gp >= games * AWARD_MIN.share);
  const best = <T>(list: T[], score: (x: T) => number) => list.reduce<T | undefined>((b, x) => (b === undefined || score(x) > score(b) ? x : b), undefined);
  const mvp = best(eligible, (c) => mvpScore(c.p, table[c.teamId]));
  const roy = best(all.filter((c) => c.p.exp === 0 && c.p.stats.gp >= games * AWARD_MIN.rookieShare), (c) => gameScore(c.p.stats) / c.p.stats.gp + ovrOf(c.p) * 0.05);
  const dpoy = best(eligible.filter((c) => c.p.stats.sec / c.p.stats.gp >= 24 * 60), (c) => defScore(c.p, table[c.teamId]));
  // 올 NBA: 포지션 묶음마다 MVP 점수 순
  const ranked = [...eligible].sort((a, b) => mvpScore(b.p, table[b.teamId]) - mvpScore(a.p, table[a.teamId]));
  const need = [2, 2, 1];
  const used = new Set<string>();
  const allNba: string[][] = [];
  for (let t = 0; t < 3; t++) {
    const team: string[] = [];
    for (let g = 0; g < 3; g++) {
      for (const c of ranked) {
        if (team.filter((id) => group(all.find((x) => x.p.id === id)!.p.pos) === g).length >= need[g]) break;
        if (used.has(c.p.id) || group(c.p.pos) !== g) continue;
        team.push(c.p.id); used.add(c.p.id);
      }
    }
    allNba.push(team);
  }
  const lead = (k: 'pts' | 'reb' | 'ast' | 'stl' | 'blk') => {
    const v = (p: NbaPlayer) => (k === 'reb' ? (p.stats.orb + p.stats.drb) / p.stats.gp : perGame(p.stats, k));
    const top = best(eligible, (c) => v(c.p));
    return { id: top?.p.id ?? '', value: top ? Math.round(v(top.p) * 10) / 10 : 0 };
  };
  return {
    mvp: mvp?.p.id, roy: roy?.p.id, dpoy: dpoy?.p.id, allNba,
    leaders: { pts: lead('pts'), reb: lead('reb'), ast: lead('ast'), stl: lead('stl'), blk: lead('blk') },
  };
}

export const HONOR = {
  mvp: 'MVP', roy: '신인왕', dpoy: '올해의 수비 선수', finalsMvp: '파이널 MVP', title: '우승',
  get allNba() { const l = leagueShort(); return [`올 ${l} 1팀`, `올 ${l} 2팀`, `올 ${l} 3팀`]; }, pts: '득점왕', reb: '리바운드왕', ast: '어시스트왕',
};
