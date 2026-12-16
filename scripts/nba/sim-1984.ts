// 1984-85 시즌을 엔진으로 돌려 보는 스크립트들(nba-data-check.ts, sim-detail.ts)이 함께 쓰는 것:
// 개막 로스터로 만든 구단, 간단한 일정. NBA 규칙(12분 쿼터, 6반칙, 1984-85 리그 양상)은 src/game/nba/rules.ts에 있다.
// 2단계에서 시즌 진행(league.ts)이 생기면 이 파일의 구단 만들기와 일정은 그쪽으로 옮긴다.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { overall } from '../../src/game/match/engine.ts';
import { specRatings } from '../../src/game/nba/draft.ts';
import { hiddenOf } from '../../src/game/nba/player.ts';
import { ROSTERS_1984 } from '../../data-real/rosters-1984.ts';
import { franchisesIn } from '../../data-real/franchises.ts';
import type { Player, Team } from '../../src/game/types.ts';

export { applyNbaRules, NBA_1984 } from '../../src/game/nba/rules.ts';

export const FRANCHISES_1984 = franchisesIn(1984);
export const NAME_OF = new Map(ROSTERS_1984.map((s) => [s.id, s.name.kr]));

// 주전 다섯 자리: 다섯 자리 전체의 합이 가장 좋은 조합을 고른다 (고교 판 team/school.ts의 setLineup을 3단계에서 옮겨 왔다).
// 자리마다 상위 후보 5명씩 따져 본다. 한 자리씩 차례로 뽑으면 센터가 가드 자리를 먼저 차지하는 일이 생긴다.
function setLineup(team: Team) {
  const healthy = team.players.filter((p) => !p.injuredDays).sort((a, b) => overall(b) - overall(a));
  const injured = team.players.filter((p) => p.injuredDays);
  if (healthy.length < 5) { team.players = [...healthy, ...injured]; return; }
  const ovr = new Map(healthy.map((p) => [p, overall(p)]));
  const fit = (p: Player, pos: number) => ovr.get(p)! * (1 - 0.08 * Math.abs(p.pos - pos));
  const candidates = [1, 2, 3, 4, 5].map((pos) => [...healthy].sort((a, b) => fit(b, pos) - fit(a, pos)).slice(0, 5));
  let best: Player[] | null = null;
  let bestScore = -1;
  const search = (slot: number, chosen: Player[], score: number): void => {
    if (slot === 5) { if (score > bestScore) { bestScore = score; best = [...chosen]; } return; }
    for (const p of candidates[slot]) {
      if (chosen.includes(p)) continue;
      chosen.push(p);
      search(slot + 1, chosen, score + fit(p, slot + 1));
      chosen.pop();
    }
  };
  search(0, [], 0);
  const starters: Player[] = best ?? healthy.slice(0, 5);
  team.players = [...starters, ...healthy.filter((p) => !starters.includes(p)), ...injured];
}

export function buildTeam(id: string): Team {
  const players: Player[] = ROSTERS_1984.filter((s) => s.teamId === id).map((s) => ({
    id: s.id, name: s.name.kr, pos: s.pos, ratings: specRatings(s), year: 0, potential: 50,
    hidden: hiddenOf(s, s.age),
    condition: 100, injuredDays: 0, progress: {}, focus: null, trait: s.trait,
  }));
  const team: Team = { id, name: id, prestige: 50, players, tactics: {} };
  setLineup(team);
  return team;
}

// 일정: 같은 디비전 6경기, 같은 콘퍼런스 5경기, 다른 콘퍼런스 2경기 (동부는 78~79경기, 서부 82경기. 승수는 82경기로 환산해 본다)
export function simpleSchedule(): [string, string][] {
  const f = FRANCHISES_1984;
  const fixtures: [string, string][] = [];
  for (let i = 0; i < f.length; i++) {
    for (let j = i + 1; j < f.length; j++) {
      const games = f[i].division === f[j].division ? 6 : f[i].conference === f[j].conference ? 5 : 2;
      for (let k = 0; k < games; k++) fixtures.push(k % 2 ? [f[i].id, f[j].id] : [f[j].id, f[i].id]);
    }
  }
  return fixtures;
}
