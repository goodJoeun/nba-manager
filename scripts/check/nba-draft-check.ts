// 사용법: node scripts/check/nba-draft-check.ts
// NBA 판 드래프트 골격이 규칙대로 도는지 본다: 시대별 로터리, 플레이오프 팀의 순서, AI 지명과 내 차례에서의 멈춤.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { makeRng } from '../../src/game/rng.ts';
import { franchisesIn } from '../../data-real/franchises.ts';
import { DRAFT_CLASSES } from '../../data-real/draft-classes.ts';
import { ROSTERS_1984 } from '../../data-real/rosters-1984.ts';
import { rollPeak, advanceDraft, draftDone, draftOrder, onTheClock, openDraft, userSelect } from '../../src/game/nba/draft.ts';
import type { DraftClass, StandingLine } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };

const teams = franchisesIn(1984);
check(teams.length === 23, `1984-85 시즌 구단 23개 (${teams.length})`);
check(franchisesIn(1989).length === 27, '1989-90 시즌 구단 27개');

// 가짜 성적: 순번이 뒤일수록 승이 많고, 위 16팀이 플레이오프
const standings: StandingLine[] = teams.map((t, i) => ({ teamId: t.id, wins: 15 + i * 2, losses: 67 - i * 2, playoff: i >= 7 }));
const worst = standings[0].teamId;

for (const year of [1985, 1987, 1990]) {
  const N = 4000;
  let top = 0;
  let outside = 0;
  for (let seed = 0; seed < N; seed++) {
    const order = draftOrder(makeRng(seed), year, standings, 2);
    if (order[0].teamId === worst) top++;
    if (order.slice(0, 7).some((s) => standings.find((x) => x.teamId === s.teamId)!.playoff)) outside++;
    if (seed === 0) {
      check(order.length === 46, `${year}: 2라운드 46자리`);
      check(order.slice(7, 23).every((s, i, a) => i === 0 || standings.findIndex((x) => x.teamId === a[i - 1].teamId) < standings.findIndex((x) => x.teamId === s.teamId)), `${year}: 플레이오프 팀은 성적 역순`);
      check(order[23].teamId === worst, `${year}: 2라운드는 추첨 없이 최하위부터`);
    }
  }
  const expected = year >= 1990 ? 7 / 28 : 1 / 7;
  check(Math.abs(top / N - expected) < 0.03, `${year}: 최하위 팀의 1순위 확률 ${(100 * top / N).toFixed(1)}% (기대 ${(100 * expected).toFixed(1)}%)`);
  check(outside === 0, `${year}: 로터리 자리는 탈락 팀만`);
}

// 실제 드래프트 풀 (scripts/nba/build-data.ts)
for (let y = 1985; y <= 1990; y++) {
  const ps = DRAFT_CLASSES[y]?.prospects ?? [];
  check(ps.length >= 60 && new Set(ps.map((x) => x.id)).size === ps.length, `${y} 드래프트 풀 ${ps.length}명`);
}
const ewing = DRAFT_CLASSES[1985].prospects.find((x) => x.id === 'ewingpa01');
check(ewing?.real?.pick === 1 && ewing.peak >= 88, '1985년 1순위 패트릭 유잉');
const sabonis = DRAFT_CLASSES[1986].prospects.find((x) => x.id === 'sabonar01');
check(sabonis?.arrives === 1995, '사보니스는 1986년에 지명되고 1995년에 온다');

// 지명: 견본 풀(1985년 실제 풀)의 전성기·수준을 순서대로 바꿔 한 라운드를 돌린다
const base = DRAFT_CLASSES[1985].prospects;
const cls: DraftClass = {
  year: 1985,
  prospects: Array.from({ length: 50 }, (_, i) => ({ ...base[i % base.length], id: `p${i}`, peak: 95 - i, level: 75 - Math.floor(i / 2), ceiling: undefined, shortfall: undefined, arrives: undefined, real: { pick: i + 1, teamId: 'X' } })),
};
const rng = makeRng(7);
const order = draftOrder(rng, 1985, standings, 2);
const user = order[4].teamId;
const state = openDraft(rng, cls, order, user);
const rosters = Object.fromEntries(teams.map((t) => [t.id, { id: t.id, players: [] }]));
const before = advanceDraft(state, rosters, user);
check(before.length === 4 && onTheClock(state)?.teamId === user, '내 차례(5순위)에서 멈춘다');
check(userSelect(state, user, 'nope') === null, '풀에 없는 선수는 지명할 수 없다');
check(userSelect(state, user, state.pool[0].spec.id) !== null, '내 지명');
while (!draftDone(state)) {
  advanceDraft(state, rosters, user);
  if (onTheClock(state)) userSelect(state, user, state.pool[0].spec.id);
}
check(state.picks.length === 46 && state.pool.length === 4, '46명 지명, 4명은 미지명(FA)');
check(new Set(state.picks.map((x) => x.prospectId)).size === 46, '같은 선수를 두 번 뽑지 않는다');
const firstFive = state.picks.slice(0, 5).map((x) => Number(x.prospectId.slice(1)));
console.log(`     상위 5지명의 실제 순위: ${firstFive.map((i) => i + 1).join(', ')}`);
check(Math.max(...firstFive) < 15, '상위 지명은 대체로 좋은 선수');

// 전성기: 역사와 비슷하게, 기대에 못 미쳤던 선수는 기대만큼 클 수도 있다
// 1984년 지명자는 개막 로스터에 들어 있다
const jordan = ROSTERS_1984.find((x) => x.id === 'jordami01')!;
const bowie = ROSTERS_1984.find((x) => x.id === 'bowiesa01')!;
const bust = { ...bowie, shortfall: 'other' as const };
const roll = (spec: typeof jordan) => Array.from({ length: 4000 }, (_, i) => rollPeak(makeRng(i + 1), spec));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const j = roll(jordan).map((x) => x.peak);
check(Math.abs(mean(j) - jordan.peak) < 1.5 && Math.min(...j) >= jordan.peak - 9, `조던의 전성기는 역사와 비슷하다 (평균 ${mean(j).toFixed(1)}, 최저 ${Math.min(...j)})`);
const b = roll(bowie);
const ceil = bowie.ceiling!;
check(bowie.shortfall === 'injury' && Math.abs(mean(b.map((x) => x.peak)) - ceil) < 1 && b.every((x) => (x.fragile ?? 1) > 1), `부상으로 못 큰 선수(보위): 전성기는 기대치 ${ceil}, 대신 잘 다친다`);
const o = roll(bust).map((x) => x.peak);
const reached = o.filter((x) => x >= ceil - 2).length / o.length;
const mid = (bowie.peak + ceil) / 2;
check(reached > 0.25 && reached < 0.5 && Math.abs(mean(o) - mid) < 4, `그 밖의 이유로 못 큰 선수: 기대만큼 크는 비율 ${(100 * reached).toFixed(0)}%, 평균 ${mean(o).toFixed(1)} (실제 ${bowie.peak}, 기대 ${ceil})`);

process.exit(failed ? 1 : 0);
