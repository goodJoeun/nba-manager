// 사용법: node scripts/check/nba-pause-check.ts [시즌 수, 기본 3] [시드 수, 기본 3]
// 건너뛰기를 멈추는 까닭(src/game/nba/pause.ts)이 너무 잦거나 드물지 않은지 본다 (NBA_PLAN 4.4절: 모두 건너뛰는 시즌은 30~40분).
// 기본 세계에서 구단 하나를 맡아 감독은 아무것도 하지 않고(사건은 무난한 답) 날마다 보내며, 그날 멈출 까닭이 생긴 횟수를 센다.
//   - 트레이드 마감: 정규 시즌마다 꼭 한 번
//   - 주축 부상: 정규 시즌·플레이오프를 합쳐 시즌마다 평균 1~6번 (너무 잦으면 건너뛰기가 끊기고, 없으면 부상을 놓친다)
// 맡는 구단은 시드마다 전력 순위의 위·가운데·아래에서 하나씩 고른다.
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { clubsOf, createNbaCareer, playDay, teamStrength } from '../../src/game/nba/league.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { pauseBefore, pauseReason } from '../../src/game/nba/pause.ts';

const SEASONS = Number(process.argv[2] ?? 3);
const SEEDS = Number(process.argv[3] ?? 3);
const r = checkPack(JSON.parse(readFileSync('worlds/default.pack.json', 'utf8')));
if (!r.ok) throw new Error(r.errors.join(' / '));
openWorld(r.pack!);

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const t0 = Date.now();
const injuries: number[] = [];
for (let seed = 1; seed <= SEEDS; seed++) {
  const probe = createNbaCareer({ seed });
  const order = clubsOf(probe.season).map((x) => x.id).sort((a, b) => teamStrength(probe.teams[b]) - teamStrength(probe.teams[a]));
  const team = order[Math.round(((seed - 1) % 3) / 2 * (order.length - 1))];
  const c = createNbaCareer({ seed, userTeamId: team, firing: false });
  const end = c.season + SEASONS;
  const per = new Map<number, { deadline: number; injury: number }>();
  for (let guard = 0; guard < 100_000 && c.season < end && !c.finished; guard++) {
    if (c.event) resolveEvent(c, safeChoice(c.event.key));
    if (c.phase === 'draft' || c.phase === 'market') { playDay(c); continue; }
    const season = c.season, pb = pauseBefore(c);
    playDay(c);
    const why = c.season === season ? pauseReason(c, pb) : null;
    if (!why) continue;
    const row = per.get(season) ?? { deadline: 0, injury: 0 };
    if (why.startsWith('주축 부상')) row.injury++; else row.deadline++;
    per.set(season, row);
  }
  const rows = [...per.entries()];
  console.log(`시드 ${seed} · ${team}: ${rows.map(([s, x]) => `${s} 마감 ${x.deadline} · 부상 ${x.injury}`).join(' / ')}`);
  check(rows.length === SEASONS && rows.every(([, x]) => x.deadline === 1), `시드 ${seed}: 트레이드 마감에서 시즌마다 한 번 멈춘다`);
  injuries.push(...rows.map(([, x]) => x.injury));
}
const avg = injuries.reduce((s, x) => s + x, 0) / Math.max(1, injuries.length);
check(avg >= 1 && avg <= 6, `주축 부상으로 멈추는 횟수: 시즌마다 평균 ${avg.toFixed(1)}번 (1~6) — ${injuries.join(' ')}`);
console.log(`\n${failed ? `FAIL ${failed}개` : 'ALL OK'} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
process.exit(failed ? 1 : 0);
