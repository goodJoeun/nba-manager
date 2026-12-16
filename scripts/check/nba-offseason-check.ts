// 사용법: node scripts/check/nba-offseason-check.ts [시즌 수=6]
// 오프시즌 기록(c.offseason, league.ts의 moved)이 빠짐없는지 확인한다. 오프시즌 화면(OffseasonView)은 이 기록만 보고 그린다.
//   1) 구단마다 '시즌 끝 로스터 - 나간 기록 + 들어온 기록 = 새 시즌 로스터'다. 나감: 은퇴·떠남·확장 드래프트로 감·트레이드로 감·방출,
//      들어옴: 지명(해외에 남지 않은 선수)·해외에서 합류·자유계약 입단·확장 드래프트로 옴·트레이드로 옴
//   2) 계약이 끝난 선수(은퇴한 선수 빼고)는 모두 재계약이나 떠남으로 한 번씩 적힌다
//   3) 은퇴로 적힌 선수는 은퇴 명단에 있고 어느 로스터에도 없다
//   4) 시즌 중에는 기록이 늘지 않는다 (부상 대체 입단·시즌 중 트레이드는 오프시즌 기록이 아니다)
// 사람 감독(화면, 드래프트에서 멈춘다)과 AI만 도는 리그를 하나씩 돌리고, 오프시즌마다 몇 명이 움직였는지와 기록의 크기를 적는다.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, playDay, userManager } from '../../src/game/nba/league.ts';
import type { LeagueContext } from '../../src/game/nba/league.ts';
import type { MoveKind, NbaCareer } from '../../src/game/nba/types.ts';

const SEASONS = Number(process.argv[2] ?? 6);
const RUNS: [number, string | null][] = [[21, 'CHI'], [8, null]];
const KINDS: MoveKind[] = ['retire', 'resign', 'leave', 'expansion', 'arrive', 'sign', 'cut'];

let fails = 0;
const check = (ok: boolean, label: string, detail = '') => {
  if (ok) return;
  fails++;
  if (fails <= 20) console.log(`  FAIL ${label}${detail ? `: ${detail}` : ''}`);
};
const rosters = (c: NbaCareer) => new Map(Object.values(c.teams).map((t) => [t.id, new Set(t.players.map((p) => p.id))]));

const t0 = performance.now();
for (const [seed, user] of RUNS) {
  const ctx: LeagueContext = user ? { managers: { [user]: userManager } } : {};
  const c = createNbaCareer({ seed, userTeamId: user }, ctx);
  console.log(`시드 ${seed} · ${user ? `${user}를 사람 감독이` : 'AI만'}`);
  console.log(`  오프시즌  ${KINDS.join(' ')} 트레이드  기록(KB)`);
  const sizes: number[] = [];
  for (let n = 0; n < SEASONS && !c.finished; n++) {
    const start = c.season;
    let before = rosters(c);
    let expiring = new Set<string>();
    let movesAtStart = c.offseason?.moves.length ?? 0;
    let guard = 0;
    while (c.season === start && !c.finished && guard++ < 1000) {
      if (c.phase === 'playoffs') {
        before = rosters(c);
        expiring = new Set(Object.values(c.teams).flatMap((t) => t.players.filter((p) => p.contract.years === 1).map((p) => p.id)));
        // 4) 정규 시즌이 끝날 때까지 오프시즌 기록은 그대로다
        if (movesAtStart >= 0) { check((c.offseason?.moves.length ?? 0) === movesAtStart, '시즌 중에 오프시즌 기록이 늘었다', `${start}`); movesAtStart = -1; }
      }
      playDay(c, ctx);
    }
    if (c.finished) break;
    const log = c.offseason;
    check(!!log && log.season === c.season, '새 시즌의 오프시즌 기록이 없다', `${c.season}`);
    if (!log) continue;
    const after = rosters(c);
    const trades = (c.trades ?? []).filter((t) => t.window === 'offseason' && t.season === log.season);
    // 1) 로스터 맞추기
    const out = new Map<string, string[]>(), inn = new Map<string, string[]>();
    const push = (m: Map<string, string[]>, team: string | undefined, id: string) => { if (team) m.set(team, [...(m.get(team) ?? []), id]); };
    for (const m of log.moves) {
      if (m.kind === 'retire' || m.kind === 'leave' || m.kind === 'cut') push(out, m.from, m.id);
      if (m.kind === 'expansion') { push(out, m.from, m.id); push(inn, m.to, m.id); }
      if (m.kind === 'arrive' || m.kind === 'sign') push(inn, m.to, m.id);
    }
    for (const t of trades) for (const i of [0, 1]) for (const id of t.players[i]) { push(out, t.teams[i], id); push(inn, t.teams[1 - i], id); }
    for (const p of [...Object.values(c.teams).flatMap((t) => [...t.players, ...t.stash]), ...c.freeAgents]) {
      if (p.draft?.year === log.season && !(p.arrives && p.arrives > log.season)) push(inn, p.draft.teamId, p.id);
    }
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const b = before.get(id) ?? new Set<string>(), a = after.get(id) ?? new Set<string>();
      const o = out.get(id) ?? [], i = inn.get(id) ?? [];
      check(a.size === b.size - o.length + i.length, '로스터 수가 기록과 맞지 않는다', `${log.season} ${id}: ${b.size} - ${o.length} + ${i.length} ≠ ${a.size}`);
      for (const pid of a) if (!b.has(pid)) check(i.includes(pid), '들어온 선수의 기록이 없다', `${log.season} ${id} ${pid}`);
      for (const pid of b) if (!a.has(pid)) check(o.includes(pid), '나간 선수의 기록이 없다', `${log.season} ${id} ${pid}`);
    }
    // 2) 계약이 끝난 선수
    const retired = new Set(log.moves.filter((m) => m.kind === 'retire').map((m) => m.id));
    const decided = log.moves.filter((m) => m.kind === 'resign' || m.kind === 'leave').map((m) => m.id);
    check(new Set(decided).size === decided.length, '재계약·떠남에 두 번 적힌 선수가 있다', `${log.season}`);
    const want = [...expiring].filter((id) => !retired.has(id)).sort().join();
    check([...decided].sort().join() === want, '계약이 끝난 선수와 재계약·떠남 기록이 다르다', `${log.season} ${expiring.size - retired.size}명 / ${decided.length}명`);
    // 3) 은퇴
    const onRoster = new Set([...Object.values(c.teams).flatMap((t) => [...t.players, ...t.stash]), ...c.freeAgents].map((p) => p.id));
    for (const id of retired) check(c.retired.some((r) => r.id === id) && !onRoster.has(id), '은퇴로 적힌 선수가 은퇴 명단에 없거나 아직 뛴다', `${log.season} ${id}`);
    const bytes = JSON.stringify(log).length;
    sizes.push(bytes);
    console.log(`  ${log.season}      ${KINDS.map((k) => String(log.moves.filter((m) => m.kind === k).length).padStart(k.length)).join(' ')} ${String(trades.length).padStart(5)}  ${(bytes / 1024).toFixed(1).padStart(7)}`);
  }
  console.log(`  기록의 크기: 평균 ${(sizes.reduce((s, x) => s + x, 0) / Math.max(1, sizes.length) / 1024).toFixed(1)}KB, 가장 큰 ${(Math.max(...sizes) / 1024).toFixed(1)}KB (가장 최근 오프시즌 하나만 저장한다)`);
}
console.log(`${((performance.now() - t0) / 1000).toFixed(1)}초`);
console.log(fails ? `FAIL ${fails}건` : '모두 통과');
process.exitCode = fails ? 1 : 0;
