// 새 세계의 시작 보정 길들이기 (RELEASE_PLAN.md 4.4절).
// ERA_2026은 실제 팩의 세계가 2026년에 이른 보정의 평균이라, 로스터가 다른 가상 세계에서는 첫 시즌의 3점 비중이
// 실제(43.1%)에서 2~4%p 벗어나곤 했다(같은 보정에서 세계마다 41~48%). 시즌을 거치며 learnEra가 따라잡지만 그동안이 어긋난다.
// 그래서 세계를 만든 뒤 첫 시즌의 앞부분을 몇 번 미리 돌려 보고, 경기 양상(페이스·3점 비중·성공률·2점 성공률)의 보정만 배워 팩에 적는다.
// 미리 돌린 경력은 버린다. 시드가 정해져 있어 같은 팩은 언제나 같은 보정을 얻는다(random-<시드> 세계를 다시 만들어도 같다).
import { openWorld, world, worldOpen } from '../world/world.ts';
import { createNbaCareer, leagueShape, playDay, type LeagueContext } from '../nba/league.ts';
import { resolveEvent, safeChoice } from '../nba/people.ts';
import { learnEra } from '../nba/rules.ts';
import type { WorldPack } from '../world/pack.ts';
import { generateWorld, type GenOptions } from './world.ts';

export const WARM = { rounds: 4, days: 50 };

export function warmEra(pack: WorldPack): WorldPack {
  const prev = worldOpen() ? world() : null;
  try {
    for (let round = 0; round < WARM.rounds; round++) {
      openWorld({ ...pack });
      const ctx: LeagueContext = {};
      const c = createNbaCareer({ seed: 7 + round, userTeamId: pack.franchises[0].id, firing: false }, ctx);
      const day0 = c.dayIndex;
      for (let guard = 0; guard < 5000 && c.phase === 'regular' && c.dayIndex - day0 < WARM.days; guard++) {
        if (c.event) resolveEvent(c, safeChoice(c.event.key));
        playDay(c, ctx);
      }
      const shape = leagueShape(Object.values(c.teams).flatMap((t) => t.players.map((p) => p.stats)));
      const base = { pace: 1, three: 1, make: 0, two: 0, ...pack.era };
      const learned = learnEra(base, c.season, shape);
      pack.era = { ...base, pace: learned.pace, three: learned.three, make: learned.make, two: learned.two };
    }
  } finally {
    if (prev) openWorld(prev);
  }
  return pack;
}

// 세계를 만들고 시작 보정을 길들인다. 앱과 스크립트는 이것으로 세계를 만든다
export const makeWorld = (opts: GenOptions): WorldPack => warmEra(generateWorld(opts));
