// 사용법: node scripts/check/nba-records-check.ts [시드, 기본 1] [마지막 시즌, 기본 2026]
// 기록실과 결산 (records.ts, data/history.ts, 기록실 화면, 계획서 15절 5단계)을 본다:
//   1) 실제 역사 자료: 1984-85~2025-26의 42시즌. 우승 구단은 그 시즌의 구단이고, 우승 구단의 선수는 8명 넘는다.
//      수상 자료가 있는 시즌은 MVP가 있고 올-NBA가 15명(3팀이 없던 1988-89 전은 10명)이며 MVP는 올-NBA 1팀에 든다.
//      손으로 아는 값: 조던의 실제 우승 6·MVP 5·올-NBA 11, 카림 압둘자바(1984-85부터) 우승 3
//   2) 시카고를 맡은 감독(손을 놓는다)으로 마지막 시즌까지 돌리고 게임이 끝나는지 본다
//   3) 이 세계의 모든 선수: id가 겹치지 않고, 로스터·해외·자유계약·은퇴를 모두 센다
//   4) 수상 횟수: 선수들이 가진 MVP·파이널 MVP·신인왕·올-NBA 수가 시즌 결산의 상과 같다. 통산 순위는 내림차순이다
//   5) 드래프트: 해마다 지명 순서가 1부터 빈틈없고, 1라운드는 시즌 결산의 1라운드와 같다
//   6) 감독 생활: 맡은 시즌이 시즌 결산과 같고 승패가 순위표와 같다. 내가 뽑은 선수는 모두 시카고가 지명했다
//   7) 실제와 견주기: 시즌마다 이 세계와 실제의 우승 구단, 구단별 우승의 합, 실제의 큰 선수들
//   8) 마지막 세계에서 기록실 한 번 그리는 셈(모든 선수, 통산 순위, 드래프트, 결산)이 0.3초 안
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, playDay, userManager, type LeagueContext } from '../../src/game/nba/league.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { HONOR } from '../../src/game/nba/awards.ts';
import { FRANCHISE, franchisesIn } from '../../data-real/franchises.ts';
import { REAL_SEASONS } from '../../data-real/history.ts';
import {
  championsVsReal, draftOf, draftYears, everyone, honorCount, LEADER_KEYS, leaders, legendsVsReal, managedSeasons, myDraftees, realHonors, type LeaderKey,
} from '../../src/game/nba/records.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const SEED = Number(process.argv[2] ?? 1);
const LAST = Number(process.argv[3] ?? 2026);
const ME = 'CHI';
const t0 = Date.now();

// ---------- 1) 실제 역사 자료 ----------
{
  const seasons = Object.keys(REAL_SEASONS).map(Number);
  check(seasons.length === 42 && seasons[0] === 1984 && seasons.at(-1) === 2025, `실제 역사 ${seasons.length}시즌 (${seasons[0]}~${seasons.at(-1)})`);
  const bad: string[] = [];
  for (const season of seasons) {
    const s = REAL_SEASONS[season];
    if (!franchisesIn(season).some((x) => x.id === s.champion)) bad.push(`${season} 우승 ${s.champion}`);
    if (s.titles.length < 8) bad.push(`${season} 우승 선수 ${s.titles.length}명`);
    if (season <= 2024) {
      const n = s.allNba.flat().length;
      if (!s.mvp) bad.push(`${season} MVP 없음`);
      if (n !== (season >= 1988 ? 15 : 10)) bad.push(`${season} 올-NBA ${n}명`);
      if (s.mvp && !s.allNba[0]?.includes(s.mvp)) bad.push(`${season} MVP가 1팀에 없다`);
    }
  }
  check(!bad.length, `시즌마다 우승 구단·선수·MVP·올-NBA가 맞다${bad.length ? `: ${bad.slice(0, 5).join(', ')}` : ''}`);
  const mj = realHonors('jordami01', 2025), kareem = realHonors('abdulka01', 2025);
  check(mj.title === 6 && mj.mvp === 5 && mj.allNba === 11, `조던의 실제 기록: 우승 ${mj.title} · MVP ${mj.mvp} · 올-NBA ${mj.allNba} (6 · 5 · 11)`);
  check(kareem.title === 3, `카림 압둘자바의 1984-85부터의 우승 ${kareem.title} (3)`);
}

// ---------- 2) 감독이 맡은 세계를 끝까지 ----------
const ctx: LeagueContext = { managers: { [ME]: userManager } };
const c = createNbaCareer({ seed: SEED, userTeamId: ME, lastSeason: LAST }, ctx);
for (let guard = 0; guard < 200000 && !c.finished; guard++) {
  if (c.event) resolveEvent(c, safeChoice(c.event.key));
  playDay(c, ctx);
}
const seasons = c.history.length;
check(!!c.finished && c.history.at(-1)?.season === LAST && seasons === LAST - 1984 + 1, `${seasons}시즌을 돌고 ${LAST}-${String((LAST + 1) % 100).padStart(2, '0')} 파이널 뒤에 게임이 끝난다 (${((Date.now() - t0) / 1000).toFixed(0)}초)`);

// ---------- 3) 이 세계의 모든 선수 ----------
const t1 = performance.now();
const people = everyone(c);
const tEveryone = performance.now() - t1;
{
  const ids = new Set(people.map((p) => p.id));
  const expect = Object.values(c.teams).reduce((s, t) => s + t.players.length + t.stash.length, 0) + c.freeAgents.length + c.retired.length;
  check(ids.size === people.length && people.length === expect, `모든 선수 ${people.length}명, id가 겹치지 않는다 (로스터·해외·자유계약·은퇴 ${expect})`);
}

// ---------- 4) 수상 횟수와 통산 순위 ----------
{
  const given = (k: 'mvp' | 'finalsMvp' | 'roy') => c.history.filter((h) => h.awards[k]).length;
  const held = (k: 'mvp' | 'finalsMvp' | 'roy') => people.reduce((s, p) => s + honorCount(p.honors, k), 0);
  const nbaGiven = c.history.reduce((s, h) => s + h.awards.allNba.flat().length, 0);
  const nbaHeld = people.reduce((s, p) => s + honorCount(p.honors, 'allNba'), 0);
  const parts = (['mvp', 'finalsMvp', 'roy'] as const).map((k) => `${k} ${held(k)}/${given(k)}`);
  check((['mvp', 'finalsMvp', 'roy'] as const).every((k) => held(k) === given(k)) && nbaHeld === nbaGiven, `선수들이 가진 상이 시즌 결산과 같다 (${parts.join(' · ')} · 올-NBA ${nbaHeld}/${nbaGiven})`);
  const champs = c.history.reduce((s, h) => s + (h.champion ? 1 : 0), 0);
  const titleSeasons = new Set(people.flatMap((p) => p.honors.filter((x) => x.endsWith(HONOR.title)).map((x) => x.slice(0, 4))));
  check(titleSeasons.size === champs, `우승 반지가 있는 시즌 ${titleSeasons.size} = 우승 ${champs}`);
  const sorted = (Object.keys(LEADER_KEYS) as LeaderKey[]).every((k) => { const l = leaders(people, k, 30); return l.every((x, i) => i === 0 || l[i - 1].v >= x.v); });
  check(sorted, '통산 순위는 모든 기준에서 내림차순이다');
  for (const k of ['pts', 'reb', 'ast', 'mvp', 'title'] as const) console.log(`     ${LEADER_KEYS[k]}: ${leaders(people, k, 3).map((x) => `${x.p.name} ${x.v.toLocaleString()}`).join(' · ')}`);
}

// ---------- 5) 드래프트 ----------
{
  const years = draftYears(c);
  const bad: string[] = [];
  for (const y of years) {
    const lines = draftOf(c, y, people);
    const picks = lines.map((x) => x.pick);
    if (picks.some((p, i) => p !== i + 1)) bad.push(`${y}: 순서 ${picks.slice(0, 5).join(',')}…`);
    const first = c.history.find((h) => h.season === y - 1)!.draft!;
    const mine = lines.filter((x) => x.round === 1);
    if (mine.length !== first.length || first.some((d, i) => mine[i]?.id !== d.id)) bad.push(`${y}: 1라운드 ${mine.length}/${first.length}`);
  }
  check(years.length === seasons - (c.history.at(-1)?.draft ? 0 : 1) && !bad.length, `드래프트 ${years.length}번 (${years[0]}~${years.at(-1)}): 지명 순서와 1라운드가 맞다${bad.length ? `: ${bad.slice(0, 4).join(' / ')}` : ''}`);
}

// ---------- 6) 감독 생활 ----------
{
  const ms = managedSeasons(c);
  const okLines = ms.every((m) => { const line = c.history.find((h) => h.season === m.season)!.standings.find((x) => x.teamId === m.team)!; return line.wins === m.wins && line.losses === m.losses; });
  check(ms.length === seasons && ms.every((m) => m.team === ME) && okLines, `감독 생활 ${ms.length}시즌, 모두 ${ME}이고 승패가 순위표와 같다`);
  const titles = ms.filter((m) => m.round === 5).length;
  check(titles === (c.titles[ME] ?? 0), `감독 생활의 우승 ${titles} = 구단의 우승 ${c.titles[ME] ?? 0}`);
  const mine = myDraftees(c, people);
  const gone = mine.filter((d) => !d.who).length;
  check(mine.length >= draftYears(c).length && mine.every((d) => d.teamId === ME && (!d.who || d.who.draft?.teamId === ME)),
    `내가 뽑은 선수 ${mine.length}명, 모두 ${ME}의 지명이다 (한 경기도 뛰지 못하고 떠난 선수 ${gone}명)`);
  const best = mine.filter((d) => d.who).sort((a, b) => b.who!.peakOvr - a.who!.peakOvr).slice(0, 3);
  console.log(`     가장 크게 된 지명: ${best.map((d) => `${d.year} ${d.pick}순위 ${d.name} (실제 ${d.realPick ?? '-'}) 최고 ${d.who!.peakOvr}`).join(' · ')}`);
}

// ---------- 7) 실제와 견주기 ----------
{
  const cv = championsVsReal(c);
  const compared = c.history.filter((h) => REAL_SEASONS[h.season]).length;
  const sumWorld = cv.teams.reduce((s, t) => s + t.world, 0), sumReal = cv.teams.reduce((s, t) => s + t.real, 0);
  check(cv.rows.length === compared && sumWorld === compared && sumReal === compared && cv.rows.every((r) => r.real === REAL_SEASONS[r.season].champion && FRANCHISE[r.world]),
    `우승을 견준 시즌 ${cv.rows.length} (실제와 같은 우승 ${cv.same}번), 구단별 합 ${sumWorld}/${sumReal}`);
  const lv = legendsVsReal(c, people);
  const mj = lv.legends.find((x) => x.p.realId === 'jordami01');
  check(lv.legends.length === 20 && !!mj && mj.real.mvp === realHonors('jordami01', lv.upto!).mvp, `실제의 큰 선수 ${lv.legends.length}명 (${lv.legends.slice(0, 4).map((x) => x.p.name).join(', ')} …), 조던이 든다`);
  console.log(`     조던: 실제 우승 ${mj?.real.title} · MVP ${mj?.real.mvp} · 올-NBA ${mj?.real.allNba} → 이 세계 ${mj?.world.title} · ${mj?.world.mvp} · ${mj?.world.allNba}`);
  console.log(`     실제보다 크게: ${lv.risers.slice(0, 4).map((x) => `${x.p.name} ${x.real.score}→${x.world.score}`).join(' · ')}`);
  console.log(`     실제보다 작게: ${lv.fallers.slice(0, 4).map((x) => `${x.p.name} ${x.real.score}→${x.world.score}`).join(' · ')}`);
}

// ---------- 8) 기록실 한 번 그리는 셈 ----------
{
  const t = performance.now();
  const ppl = everyone(c);
  for (const k of Object.keys(LEADER_KEYS) as LeaderKey[]) leaders(ppl, k, 30);
  draftOf(c, draftYears(c).at(-1)!, ppl);
  managedSeasons(c); myDraftees(c, ppl); championsVsReal(c); legendsVsReal(c, ppl);
  const ms = performance.now() - t;
  check(ms < 300, `기록실 한 번 그리는 셈 ${ms.toFixed(0)}ms (모든 선수 ${tEveryone.toFixed(0)}ms, ${ppl.length}명)`);
}

console.log(failed ? `\nFAIL ${failed} · ${((Date.now() - t0) / 1000).toFixed(0)}s` : `\nALL OK · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exit(failed ? 1 : 0);
