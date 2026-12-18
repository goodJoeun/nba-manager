// 사용법: node scripts/check/achievements-check.ts [시즌 수, 기본 6]
// 도전 과제 판정(src/game/nba/achievements.ts)을 본다: 기본 세계에서 가장 강한 구단을 맡아 무인으로 돌리고
//   - 판정이 오류 없이 돌고, 키가 모두 ACHIEVEMENTS에 있다
//   - 강팀이라 플레이오프에 나가고(FIRST_PLAYOFFS), 우승했으면 FIRST_TITLE이 함께 나온다
//   - 판정이 결산에서 다시 센 것과 맞는다 (맡은 구단의 우승 수, 60승 시즌)
//   - 무인 진행(맡은 구단이 없다)에서는 아무것도 열리지 않는다
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { closeMarket, createNbaCareer, playDay, teamStrength, userManager, type LeagueContext } from '../../src/game/nba/league.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { ACHIEVEMENTS, earnedAchievements } from '../../src/game/nba/achievements.ts';
import type { WorldPack } from '../../src/game/world/pack.ts';

const SEASONS = Number(process.argv[2] ?? 6);
let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? '통과' : '실패'}  ${msg}`); if (!ok) failed++; };

const r = checkPack(JSON.parse(readFileSync('worlds/default.pack.json', 'utf8')) as WorldPack);
if (!r.ok) throw new Error(r.errors.join('\n'));
openWorld(r.pack!);

// 가장 강한 구단 고르기: 한 번 만들어 전력을 재고, 같은 시드로 그 구단을 맡아 다시 만든다
const probe = createNbaCareer({ seed: 5 });
const best = Object.values(probe.teams).sort((a, b) => teamStrength(b) - teamStrength(a))[0].id;
const ctx: LeagueContext = { managers: { [best]: userManager } };
const c = createNbaCareer({ seed: 5, userTeamId: best, firing: false }, ctx);
const seen = new Set<string>();
for (let guard = 0; guard < 100000 && c.history.length < SEASONS; guard++) {
  if (c.event) resolveEvent(c, safeChoice(c.event.key));
  if (c.phase === 'market') { closeMarket(c, ctx, true); continue; } // FA 시장은 프런트에 맡긴다
  const before = c.history.length;
  playDay(c, ctx);
  if (c.history.length > before) for (const k of earnedAchievements(c)) seen.add(k);
}
check(c.history.length >= SEASONS, `${c.history.length}시즌을 돌았다`);
const keys = [...seen];
check(keys.every((k) => k in ACHIEVEMENTS), `판정 키가 모두 등록된 과제다 (${keys.join(', ') || '없음'})`);
const titles = c.history.filter((h) => h.champion === best).length;
const wins60 = c.history.some((h) => (h.standings.find((s) => s.teamId === best)?.wins ?? 0) >= 60);
const playoffs = c.history.some((h) => h.standings.find((s) => s.teamId === best)?.round != null);
check(seen.has('FIRST_PLAYOFFS') === playoffs, `플레이오프 진출 ${playoffs ? '있음' : '없음'} ↔ FIRST_PLAYOFFS`);
check(seen.has('FIRST_TITLE') === titles > 0, `우승 ${titles}번 ↔ FIRST_TITLE`);
check(seen.has('WINS_60') === wins60, `60승 시즌 ${wins60 ? '있음' : '없음'} ↔ WINS_60`);
check(!seen.has('TEN_SEASONS') || c.history.length >= 10, '열 시즌 전에는 TEN_SEASONS가 없다');

const idle = createNbaCareer({ seed: 5 });
check(earnedAchievements(idle).length === 0, '맡은 구단이 없으면 아무것도 열리지 않는다');

console.log(`\n${failed ? `FAIL ${failed}개` : 'ALL OK'}`);
process.exit(failed ? 1 : 0);
