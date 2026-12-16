// 사용법: node scripts/check/nba-owner-check.ts [시드, 기본 1]
// 구단주의 목표·신임·해임 (owner.ts, league.ts takeJob, 계획서 11절)을 본다:
//   1) AI끼리만 도는 리그 20시즌에서 구단마다 목표를 매겨 본다: AI 구단만큼 운영하면 목표를 6~8할쯤 이룬다
//      (등급별로 30승·플레이오프 0.55~0.9, 2라운드 0.4~0.8, 그 위 0.3~0.75). 재건하는 해는 3~20%.
//      그 성적으로 신임을 굴리면 시즌당 평균 0~+5, 해임은 100구단-시즌에 0.2~3번
//   2) 사람 감독(손을 놓는다) 네 구단, 다섯 시즌, 해임 있음: 해마다 개막 전에 목표가 서고, 시즌이 끝나면 평가가 하나씩 남는다.
//      평가의 등급과 신임 변화가 시즌 결산과 맞고, 정규 시즌 중 열 경기를 치른 뒤로는 목표까지의 형편(goalStatus)이 보인다
//   3) 해임 있음과 없음은 해임되기 전까지 같은 세계다 (목표와 신임은 리그의 난수를 쓰지 않는다)
//   4) 일부러 지는 감독(정규 시즌 내내 종합 상위 여섯 명을 쉬게 한다)을 강팀에 두면 세 시즌 안에 해임된다. 제안은 셋, 모두 기대치 하위 40%의 다른 구단이고,
//      고르기 전에는 오프시즌이 열리지 않는다. 고르면 그 구단의 감독으로 드래프트부터 하고, 신임은 50에서 다시 시작하며, 옛 구단은 AI가 맡는다.
//      같은 시드와 같은 결정이면 같은 세계다. 해임 없음이면 신임이 바닥나도 자리를 지킨다. 제안을 받지 않으면 게임이 끝난다
//   5) 재건은 두 해까지: 같은 구단에서 재건 목표가 두 해 이어지면 다음 해에는 30승을 묻는다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createHash } from 'node:crypto';
import { createNbaCareer, playDay, simulateSeason, takeJob, userManager, type LeagueContext, type Manager } from '../../src/game/nba/league.ts';
import { expectations, gamesPlayed, goalFor, goalStatus, gradeOf, OWNER, resultOf } from '../../src/game/nba/owner.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import type { NbaCareer, OwnerGoal } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 2) => x.toFixed(d);
const SEED = Number(process.argv[2] ?? 1);
const t0 = Date.now();
const hashOf = (c: NbaCareer) => createHash('md5').update(JSON.stringify({ history: c.history, teams: c.teams, fa: c.freeAgents, retired: c.retired })).digest('hex');
// 감독은 c.userTeamId를 따라간다 (해임되어 구단을 옮기면 감독도 옮긴다)
const ctxOf = (c: NbaCareer, m: Manager): LeagueContext => (c.userTeamId ? { managers: { [c.userTeamId]: m } } : {});
function day(c: NbaCareer, m: Manager) {
  if (c.event) resolveEvent(c, safeChoice(c.event.key));
  return playDay(c, ctxOf(c, m));
}
// 해임되거나 게임이 끝나거나 시즌이 넘어갈 때까지
function season(c: NbaCareer, m: Manager, onDay?: () => void) {
  const s = c.season;
  while (c.season === s && !c.jobs && !c.finished) { day(c, m); onDay?.(); }
}

// ---------- 1) AI끼리만 도는 리그에 목표를 매겨 본다 ----------
{
  const c = createNbaCareer({ seed: SEED, userTeamId: null }, {});
  const met: Record<number, number[]> = {};
  const changes: number[] = [];
  const trust = new Map<string, number>();
  let fired = 0, total = 0, rebuild = 0;
  for (let s = 0; s < 20; s++) {
    const year = c.season;
    const goals = new Map<string, OwnerGoal>([...expectations(c).keys()].map((id) => [id, goalFor(c, id)]));
    simulateSeason(c, {});
    const sum = c.history.find((h) => h.season === year)!;
    for (const line of sum.standings) {
      const g = goals.get(line.teamId);
      if (!g) continue;
      const result = resultOf(line);
      (met[g.tier] ??= []).push(result >= g.tier ? 1 : 0);
      if (g.tier === 0) rebuild++;
      const d = OWNER.change[gradeOf(g.tier, result, line.wins)];
      changes.push(d);
      const t = Math.min(100, (trust.get(line.teamId) ?? OWNER.start) + d);
      if (t <= 0) { fired++; trust.set(line.teamId, OWNER.start); } else trust.set(line.teamId, t);
      total++;
    }
  }
  const rate = (tiers: number[]) => { const xs = tiers.flatMap((t) => met[t] ?? []); return { n: xs.length, p: mean(xs) }; };
  const all = rate([0, 1, 2, 3, 4, 5, 6]), low = rate([1]), po = rate([2]), r2 = rate([3]), top = rate([4, 5, 6]), rb = rate([1, 2, 3, 4, 5, 6]);
  console.log(`  목표별 (구단-시즌 ${total}): 재건 ${met[0]?.length ?? 0} · 30승 ${low.n}건 ${fx(low.p)} · 플레이오프 ${po.n}건 ${fx(po.p)} · 2라운드 ${r2.n}건 ${fx(r2.p)} · 그 위 ${top.n}건 ${fx(top.p)}`);
  check(rb.p >= 0.6 && rb.p <= 0.8, `AI만큼 운영하면 성적을 묻는 목표를 6~8할 이룬다 (${fx(rb.p)}, 재건 포함 ${fx(all.p)})`);
  check(low.p >= 0.55 && low.p <= 0.9 && po.p >= 0.55 && po.p <= 0.9, `30승·플레이오프 목표는 0.55~0.9 (${fx(low.p)}, ${fx(po.p)})`);
  check(r2.p >= 0.4 && r2.p <= 0.8, `2라운드 목표는 0.4~0.8 (${fx(r2.p)})`);
  check(top.n < 10 || (top.p >= 0.3 && top.p <= 0.75), `콘퍼런스 결승 이상 목표는 0.3~0.75 (${top.n}건 ${fx(top.p)}, 10건 미만이면 보지 않는다)`);
  check(rebuild / total >= 0.03 && rebuild / total <= 0.2, `재건하는 해는 3~20% (${fx(rebuild / total)})`);
  const per100 = (100 * fired) / total;
  check(mean(changes) >= 0 && mean(changes) <= 5, `AI만큼 운영하면 신임이 시즌당 평균 0~+5 (${fx(mean(changes), 1)})`);
  check(per100 >= 0.2 && per100 <= 3, `그 성적의 해임은 100구단-시즌에 0.2~3번 (${fired}번 / ${total} = ${fx(per100)})`);
}

// ---------- 2) 손을 놓은 사람 감독 ----------
{
  const issues: string[] = [];
  let reviews = 0, hits = 0, statusDays = 0, regularDays = 0, firedTimes = 0;
  for (const [k, id] of [[0, 'LAL'], [1, 'DAL'], [2, 'IND'], [3, 'ATL']] as const) {
    const c = createNbaCareer({ seed: SEED + 10 + k, userTeamId: id, firing: true }, ctxOf({ userTeamId: id } as NbaCareer, userManager));
    for (let s = 0; s < 5 && !c.finished; s++) {
      const year = c.season, team = c.userTeamId!;
      const g = c.goal;
      if (!g || g.season !== year || g.team !== team) issues.push(`${team} ${year}: 개막 전 목표가 없다`);
      if (c.goal && JSON.stringify(goalFor(c, team)) !== JSON.stringify(c.goal)) issues.push(`${team} ${year}: 목표가 그날의 기대와 다르다`);
      const before = c.trust ?? OWNER.start;
      const n = c.reviews?.length ?? 0;
      season(c, userManager, () => { if (c.phase === 'regular' && c.season === year) { if (gamesPlayed(c) >= OWNER.judgeAfter) regularDays++; if (goalStatus(c)) statusDays++; } });
      const r = c.reviews?.[n];
      const line = c.history.find((h) => h.season === year)?.standings.find((x) => x.teamId === team);
      if (!r || !line || (c.reviews?.length ?? 0) !== n + 1) { issues.push(`${team} ${year}: 평가가 하나 남지 않았다`); continue; }
      reviews++;
      const result = resultOf(line), grade = gradeOf(g!.tier, result, line.wins);
      const trust = Math.max(0, Math.min(100, before + OWNER.change[grade]));
      if (r.team !== team || r.goal !== g!.tier || r.result !== result || r.grade !== grade || r.trust !== trust || r.change !== trust - before) issues.push(`${team} ${year}: 평가가 결산과 다르다`);
      if (result >= g!.tier) hits++;
      if (c.jobs) {
        firedTimes++; if (!r.fired) issues.push(`${team} ${year}: 해임 표시 없이 제안이 왔다`);
        day(c, userManager); // 첫 제안을 받는다. 새 구단의 감독으로 오프시즌(드래프트·시장)을 마치고 새 시즌이 열릴 때까지 보낸다
        while (c.season === year && !c.finished) day(c, userManager);
      }
    }
  }
  console.log(`  평가 ${reviews}번, 목표 달성 ${hits}번 (${fx(hits / Math.max(1, reviews))}), 해임 ${firedTimes}번`);
  check(issues.length === 0, `해마다 목표가 서고 평가가 결산과 맞는다${issues.length ? ': ' + issues.slice(0, 3).join(' / ') : ''}`);
  check(reviews === 20, `네 구단 다섯 시즌의 평가가 모두 남았다 (${reviews})`);
  check(statusDays === regularDays && regularDays > 0, `정규 시즌 중 열 경기를 치른 뒤로는 목표까지의 형편이 보인다 (${statusDays}/${regularDays}일)`);
}

// ---------- 3) 해임 있음과 없음은 해임 전까지 같은 세계 ----------
{
  const run = (firing: boolean) => {
    const c = createNbaCareer({ seed: SEED + 20, userTeamId: 'CHI', firing }, ctxOf({ userTeamId: 'CHI' } as NbaCareer, userManager));
    for (let s = 0; s < 2; s++) season(c, userManager);
    return c;
  };
  const a = run(true), b = run(false);
  check(!a.jobs && hashOf(a) === hashOf(b) && JSON.stringify(a.reviews) === JSON.stringify(b.reviews), `해임 있음·없음, 두 시즌: 같은 세계, 같은 평가 (신임 ${a.trust})`);
}

// ---------- 4) 일부러 지는 감독 ----------
{
  // 정규 시즌 내내 종합 상위 여섯 명을 쉬게 한다. 가장 못하는 선수부터 뛰게 하는 것(출전 순서)만으로는 1984년 보스턴이 여전히 플레이오프에 나갔다
  const tank: Manager = { ...userManager, rest: (_c, team) => new Set([...team.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 6).map((p) => p.id)) };
  const run = (firing: boolean, pick: (c: NbaCareer) => string | null) => {
    const c = createNbaCareer({ seed: SEED + 30, userTeamId: 'BOS', firing }, ctxOf({ userTeamId: 'BOS' } as NbaCareer, tank));
    const log: string[] = [];
    let firedAt = 0, offers: string[] = [], offerOk = true, waited = true, phase = '';
    for (let s = 0; s < 3 && !c.jobs; s++) season(c, tank);
    if (c.jobs) {
      firedAt = c.jobs.season;
      offers = [...c.jobs.offers];
      const e = expectations(c);
      const ids = [...e.keys()].filter((id) => id !== c.jobs!.from).sort((x, y) => e.get(x)! - e.get(y)!);
      const pool = new Set(ids.slice(0, Math.max(OWNER.jobs, Math.round(ids.length * OWNER.pool))));
      offerOk = offers.length === OWNER.jobs && new Set(offers).size === offers.length && offers.every((id) => pool.has(id) && id !== 'BOS');
      phase = c.phase;
      waited = c.phase === 'offseason' && c.season === firedAt && c.offseason?.season !== firedAt + 1;
      const choice = pick(c);
      const ctx = ctxOf(c, tank);
      c.teams.BOS.ownTactics = true; // 감독이 전술을 정해 둔 구단이었다고 치고, 떠나면 풀리는지 본다
      takeJob(c, ctx, choice);
      log.push(`${choice ?? '끝냄'}`);
    }
    return { c, firedAt, offers, offerOk, waited, phase, log };
  };
  const a = run(true, (c) => c.jobs!.offers[1]);
  const reviewed = (a.c.reviews ?? []).map((r) => `${r.season} ${r.goal}→${r.result} ${r.change > 0 ? '+' : ''}${r.change}`).join(', ');
  console.log(`  보스턴 (일부러 진다): ${reviewed}${a.firedAt ? `, ${a.firedAt} 해임 · 제안 ${a.offers.join(' ')}` : ''}`);
  check(a.firedAt > 0 && a.firedAt <= 1986, `일부러 지는 감독은 세 시즌 안에 해임된다 (${a.firedAt || '해임 없음'})`);
  if (!a.firedAt) { console.log(`\nFAIL ${failed}건 (해임되지 않아 뒤의 확인을 건너뛴다)`); process.exit(1); }
  check(a.offerOk, `제안은 셋, 모두 기대치 하위 40%의 다른 구단 (${a.offers.join(' ')})`);
  check(a.waited, `고르기 전에는 오프시즌이 열리지 않는다 (단계 ${a.phase})`);
  const chosen = a.offers[1];
  // 고른 구단의 드래프트부터: 우리 차례가 오면 멈추고(phase 'draft'), 하루를 넘기면 AI의 눈으로 뽑는다
  const stopped = a.c.phase;
  for (let i = 0; i < 400 && a.c.season === a.firedAt; i++) day(a.c, tank);
  const drafted = [...a.c.teams[chosen].players, ...a.c.teams[chosen].stash].filter((p) => p.draft?.year === a.firedAt + 1 && p.draft.teamId === chosen).length;
  const g = a.c.goal;
  check(a.c.userTeamId === chosen && a.c.trust === OWNER.start && !!g && g.team === chosen && g.season === a.firedAt + 1,
    `고른 구단(${chosen})의 감독이 되고 신임은 ${OWNER.start}에서 다시, 새 시즌의 목표가 선다 (${g ? `목표 ${g.tier}` : '목표 없음'})`);
  check(stopped === 'draft' && drafted >= 1, `고른 구단의 감독으로 드래프트에서 멈추고 뽑았다 (단계 ${stopped}, ${drafted}명)`);
  check(!a.c.teams.BOS.ownTactics, '옛 구단은 AI가 맡는다 (감독이 정한 전술이 풀렸다)');
  const b = run(true, (c) => c.jobs!.offers[1]);
  for (let i = 0; i < 400 && b.c.season === b.firedAt; i++) day(b.c, tank);
  check(hashOf(a.c) === hashOf(b.c), '같은 시드와 같은 결정이면 해임 뒤에도 같은 세계');
  const quit = run(true, () => null);
  check(!!quit.c.finished && quit.c.ended === 'quit' && playDay(quit.c, ctxOf(quit.c, tank)) === 0, '제안을 받지 않으면 게임이 끝난다');
  const keep = run(false, () => null);
  check(!keep.firedAt && keep.c.userTeamId === 'BOS' && (keep.c.trust ?? 50) === 0 && !keep.c.finished, `해임 없음: 신임이 바닥나도 자리를 지킨다 (신임 ${keep.c.trust})`);
}

// ---------- 5) 재건은 두 해까지 ----------
{
  const c = createNbaCareer({ seed: SEED, userTeamId: null }, {});
  const e = expectations(c);
  const worst = [...e.keys()].sort((a, b) => e.get(a)! - e.get(b)!)[0];
  const first = goalFor(c, worst).tier;
  c.reviews = [1982, 1983].map((season) => ({ season, team: worst, goal: 0, result: 0, wins: 20, losses: 62, grade: 0, change: 5, trust: 50 }));
  const third = goalFor(c, worst).tier;
  c.reviews[0].team = 'BOS';
  const other = goalFor(c, worst).tier;
  check(first === 0 && third === 1 && other === 0, `기대치 꼴찌(${worst}, ${fx(e.get(worst)!)}) 재건 → 두 해 재건 뒤 30승 (${first} → ${third}, 다른 구단의 재건이 섞이면 ${other})`);
}

console.log(`\n${failed ? `FAIL ${failed}건` : '모두 통과'} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
process.exit(failed ? 1 : 0);
