// 사용법: node scripts/check/nba-pause-check.ts [시즌 수, 기본 3] [시드 수, 기본 3]
// 건너뛰기를 멈추는 까닭(src/game/nba/pause.ts)이 너무 잦거나 드물지 않은지 본다 (NBA_PLAN 4.4절: 모두 건너뛰는 시즌은 30~40분).
// 기본 세계에서 구단 하나를 맡아 감독은 아무것도 하지 않고(사건은 무난한 답) 날마다 보내며, 그날 멈출 까닭이 생긴 횟수를 센다.
//   - 트레이드 마감: 정규 시즌마다 꼭 한 번
//   - 주축 부상: 정규 시즌·플레이오프를 합쳐 시즌마다 평균 1~6번 (너무 잦으면 건너뛰기가 끊기고, 없으면 부상을 놓친다)
//   - 시리즈 결과: 우리 구단이 플레이인·플레이오프에 나간 시즌마다, 이긴 시리즈마다 한 번씩 알리고 끝(탈락·준우승·우승)은 꼭 한 번 알린다.
//     나가지 못한 시즌에는 알리지 않는다
//   - 멈출 일 고르기: 부상을 끄면 부상으로, 마감을 끄면 마감으로 멈추지 않고, 끄지 않은 쪽은 그대로다
//   - 정규 시즌이 끝났을 때의 자리: 1~6위는 진출, 7~10위는 플레이인, 그 아래는 탈락(플레이인이 없던 시대는 1~8위가 진출).
//     플레이인을 마치면 진출이라고 한 구단이 1라운드 대진에 나온 구단과 같고, 시드도 같다
// 맡는 구단은 시드마다 전력 순위의 위·가운데·아래에서 하나씩 고른다.
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { clubsOf, createNbaCareer, playDay, teamStrength } from '../../src/game/nba/league.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { ALL_STOPS, pauseBefore, pauseReason, postseasonSpot, seriesResult } from '../../src/game/nba/pause.ts';

const SEASONS = Number(process.argv[2] ?? 3);
const SEEDS = Number(process.argv[3] ?? 3);
const r = checkPack(JSON.parse(readFileSync('worlds/default.pack.json', 'utf8')));
if (!r.ok) throw new Error(r.errors.join(' / '));
openWorld(r.pack!);

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const t0 = Date.now();
const injuries: number[] = [];
let leaks = 0; // 끈 일로 멈춘 횟수
for (let seed = 1; seed <= SEEDS; seed++) {
  const probe = createNbaCareer({ seed });
  const order = clubsOf(probe.season).map((x) => x.id).sort((a, b) => teamStrength(probe.teams[b]) - teamStrength(probe.teams[a]));
  const team = order[Math.round(((seed - 1) % 3) / 2 * (order.length - 1))];
  const c = createNbaCareer({ seed, userTeamId: team, firing: false });
  const end = c.season + SEASONS;
  const per = new Map<number, { deadline: number; injury: number }>();
  const post = new Map<number, { in: boolean; results: string[]; ends: number }>(); // 시즌마다: 플레이오프에 나갔는가, 알린 결과, 끝을 알린 횟수
  for (let guard = 0; guard < 100_000 && c.season < end && !c.finished; guard++) {
    if (c.event) resolveEvent(c, safeChoice(c.event.key));
    if (c.phase === 'draft' || c.phase === 'market') { playDay(c); continue; }
    const season = c.season, pb = pauseBefore(c);
    playDay(c);
    const po = post.get(season) ?? { in: false, results: [], ends: 0 };
    post.set(season, po);
    if (pb.round > 0 || pb.playIn !== 'none') po.in = true;
    const sr = seriesResult(c, pb);
    if (sr) { po.results.push(sr.title); if (!sr.won || sr.title.endsWith('우승')) po.ends++; }
    const why = c.season === season ? pauseReason(c, pb) : null;
    if (!why) continue;
    const hurt = why.startsWith('주축 부상');
    const noInjury = pauseReason(c, pb, { ...ALL_STOPS, injury: false }), noDeadline = pauseReason(c, pb, { ...ALL_STOPS, deadline: false });
    if (noInjury?.startsWith('주축 부상') || (!hurt && noInjury !== why)) leaks++;
    if (hurt ? noDeadline !== why : noDeadline !== null) leaks++;
    if (pauseReason(c, pb, { ...ALL_STOPS, injury: false, deadline: false }) !== null) leaks++;
    const row = per.get(season) ?? { deadline: 0, injury: 0 };
    if (hurt) row.injury++; else row.deadline++;
    per.set(season, row);
  }
  const rows = [...per.entries()];
  console.log(`시드 ${seed} · ${team}: ${rows.map(([s, x]) => `${s} 마감 ${x.deadline} · 부상 ${x.injury}`).join(' / ')}`);
  check(rows.length === SEASONS && rows.every(([, x]) => x.deadline === 1), `시드 ${seed}: 트레이드 마감에서 시즌마다 한 번 멈춘다`);
  injuries.push(...rows.map(([, x]) => x.injury));
  const posts = [...post.entries()].filter(([s]) => s < end);
  console.log(`  플레이오프: ${posts.map(([s, x]) => `${s} ${x.in ? x.results.join(' → ') || '알림 없음' : '못 나감'}`).join(' / ')}`);
  check(posts.every(([, x]) => (x.in ? x.ends === 1 : x.results.length === 0)), `시드 ${seed}: 플레이오프에 나간 시즌마다 끝을 한 번 알리고, 못 나간 시즌에는 알리지 않는다`);
}
// 정규 시즌이 끝났을 때와 플레이인을 치르는 동안, 모든 구단의 자리를 대진과 견준다
{
  const c = createNbaCareer({ seed: 11, firing: false });
  let wrong = 0, seen = 0, days = 0;
  while (c.phase !== 'playoffs' && !c.finished) { if (c.event) resolveEvent(c, safeChoice(c.event.key)); playDay(c); }
  const spots = () => clubsOf(c.season).map((x) => ({ id: x.id, at: postseasonSpot({ ...c, userTeamId: x.id })! }));
  const first = spots(), early = new Map<string, number>();
  for (const { at } of first) { seen++; if (at.kind !== (c.playoffs!.playIn ? (at.seed <= 6 ? 'in' : at.seed <= 10 ? 'playIn' : 'out') : at.seed <= 8 ? 'in' : 'out')) wrong++; }
  check(seen === 30 && wrong === 0, `정규 시즌이 끝났을 때의 자리: 진출 ${first.filter((x) => x.at.kind === 'in').length} · 플레이인 ${first.filter((x) => x.at.kind === 'playIn').length} · 탈락 ${first.filter((x) => x.at.kind === 'out').length} (어긋남 ${wrong})`);
  for (; !c.playoffs!.series.length && days < 10; days++) { playDay(c); for (const { id, at } of spots()) if (at.kind === 'in' && !early.has(id)) early.set(id, at.seed); }
  const round1 = c.playoffs!.series.filter((s) => s.round === 1).flatMap((s) => [s.high, s.low]);
  const done = spots().filter((x) => x.at.kind === 'in');
  check(round1.length === 16 && done.length === 16 && done.every((x) => round1.includes(x.id)) && [...early].every(([id, seed]) => c.playoffs!.seeds[id] === seed), `플레이인 ${days}일 뒤: 진출 ${done.length}개 구단이 1라운드 대진과 같고, 먼저 알린 시드도 그대로다`);
}
const avg = injuries.reduce((s, x) => s + x, 0) / Math.max(1, injuries.length);
check(avg >= 1 && avg <= 6, `주축 부상으로 멈추는 횟수: 시즌마다 평균 ${avg.toFixed(1)}번 (1~6) — ${injuries.join(' ')}`);
check(leaks === 0, `멈추지 않기로 한 일로는 멈추지 않는다 (어긋남 ${leaks}번)`);
console.log(`\n${failed ? `FAIL ${failed}개` : 'ALL OK'} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
process.exit(failed ? 1 : 0);
