// 순위와 플레이오프 (docs/NBA_PLAN.md 4.5절).
//   순위: 승률, 같으면 콘퍼런스 승률, 그래도 같으면 추첨 (상대 전적은 아직 따지지 않는다)
//   시드: 콘퍼런스마다 8팀. 디비전 1위는 rules.divisionSeeds 안의 시드를 보장받는다 (2015-16 시즌부터는 순위대로)
//   플레이인(2020-21~): 7·8위 경기의 승자가 7번 시드, 9·10위 경기의 승자와 7·8위 경기의 패자가 붙어 이긴 팀이 8번 시드
//   대진: 1-8, 4-5, 2-7, 3-6. 다음 라운드는 같은 쪽끼리. 파이널의 홈 어드밴티지는 승률이 높은 팀
//   시리즈 홈 순서: 7전 2-2-1-1-1, 5전 2-2-1
import type { Rng } from '../rng.ts';
import type { Conference, Division, Record82, Series } from './types.ts';
import type { SeasonRules } from './rules.ts';

export interface Club { id: string; conference: Conference; division: Division }

export const winPct = (r: Pick<Record82, 'w' | 'l'>) => r.w / Math.max(1, r.w + r.l);
const confPct = (r: Record82) => r.confW / Math.max(1, r.confW + r.confL);

// 콘퍼런스 순위 (좋은 순). tie: 팀마다 미리 굴린 추첨값
export function rankConference(clubs: Club[], conference: Conference, table: Record<string, Record82>, tie: Record<string, number>) {
  return clubs.filter((c) => c.conference === conference)
    .sort((a, b) => winPct(table[b.id]) - winPct(table[a.id]) || confPct(table[b.id]) - confPct(table[a.id]) || tie[b.id] - tie[a.id]);
}

// 시드 순서 (좋은 순). 디비전 1위를 보장 시드 안으로 올린다
export function seedConference(clubs: Club[], conference: Conference, table: Record<string, Record82>, tie: Record<string, number>, rules: SeasonRules) {
  const ranked = rankConference(clubs, conference, table, tie);
  if (!rules.divisionSeeds) return ranked;
  const winners = [...new Set(ranked.map((c) => c.division))].map((d) => ranked.find((c) => c.division === d)!);
  const top = winners.slice(0, rules.divisionSeeds);
  // 보장 시드 안에 못 든 디비전 1위를 그 끝자리로 올린다
  const out = [...ranked];
  for (const w of top) {
    const at = out.indexOf(w);
    if (at >= rules.divisionSeeds) { out.splice(at, 1); out.splice(rules.divisionSeeds - 1, 0, w); }
  }
  return out;
}

export const BRACKET = [[1, 8], [4, 5], [2, 7], [3, 6]];
export const HOME_PATTERN: Record<number, boolean[]> = {
  5: [true, true, false, false, true],
  7: [true, true, false, false, true, false, true],
};

export const seriesOver = (s: Series) => Math.max(...s.wins) > s.bestOf / 2;
export const seriesWinner = (s: Series) => (s.wins[0] > s.bestOf / 2 ? s.high : s.wins[1] > s.bestOf / 2 ? s.low : null);
export const seriesLoser = (s: Series) => (seriesWinner(s) === s.high ? s.low : seriesWinner(s) === s.low ? s.high : null);
// 다음 경기: 홈 팀과 원정 팀
export function nextGame(s: Series) {
  const g = s.wins[0] + s.wins[1];
  const highHome = HOME_PATTERN[s.bestOf][g];
  return highHome ? { home: s.high, away: s.low } : { home: s.low, away: s.high };
}

// 1라운드 대진 (seeds: 콘퍼런스별 1~8번 시드 팀 id)
export function firstRound(seeds: Record<Conference, string[]>, rules: SeasonRules): Series[] {
  const out: Series[] = [];
  for (const conf of ['east', 'west'] as Conference[]) {
    for (const [a, b] of BRACKET) out.push({ round: 1, high: seeds[conf][a - 1], low: seeds[conf][b - 1], wins: [0, 0], bestOf: rules.firstRoundBestOf });
  }
  return out;
}

// 끝난 라운드에서 다음 라운드 대진: 같은 콘퍼런스의 이웃한 두 시리즈의 승자끼리. 파이널은 두 콘퍼런스 챔피언
export function nextRound(done: Series[], round: number, better: (a: string, b: string) => boolean): Series[] {
  const winners = done.map((s) => seriesWinner(s)!);
  const out: Series[] = [];
  for (let i = 0; i < winners.length; i += 2) {
    const [a, b] = [winners[i], winners[i + 1]];
    const [high, low] = better(a, b) ? [a, b] : [b, a];
    out.push({ round, high, low, wins: [0, 0], bestOf: 7 });
  }
  return out;
}

export const ROUND_LABEL = ['', '1라운드', '콘퍼런스 준결승', '콘퍼런스 결승', '파이널'];
export const shuffleTie = (rng: Rng, ids: string[]) => Object.fromEntries(ids.map((id) => [id, rng.next()]));
