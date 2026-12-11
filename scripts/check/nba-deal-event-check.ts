// 사용법: node scripts/check/nba-deal-event-check.ts [시드, 기본 1]
// 4단계의 사건 (people.ts의 계약 연장 요청, 트레이드 요구, 구단주의 압박, docs/NBA_PLAN.md 9절)을 본다:
//   1) 사람 감독 여섯 구단 × 두 시즌, 고르기는 무작위: 두 사건이 나오고 주인공이 조건에 맞는다.
//      연장: 계약의 마지막 해, 종합 상위 8명, 연장해도 연봉 총액이 구단주가 허락하는 선 안.
//      트레이드 요구: 마감 5일 전까지, 경력 3년 이상, 신인 계약이 아니다, 사기가 낮거나 지는 팀의 상위 3명(27세 이상)
//   2) 연장에 합의한 선수는 시즌이 끝나면 합의한 연봉·연수로 남는다 (제한적 FA가 아니어도). 합의한 선수의 재계약은 화면에서 바꾸지 못한다.
//      낮춰 부른 연봉이 받아들여지는 비율이 화면에 보인 확률과 맞는다. 연장 값의 바탕인 '시즌 끝 요구 연봉 어림'(askNextOf)이
//      AI 리그의 계약 마지막 해 상위 8명에서 실제와 평균으로 맞는다 (나이대마다)
//   3) 트레이드 약속: 마감이 지나도 남아 있으면 어긴 것이다 (그 선수 사기 −20, 나머지 −2). 트레이드하면 지킨 것이다
//   4) 구단주의 압박: 성적을 묻는 목표에 못 미치는 형편일 때 시즌에 한 번까지 온다. 고른 대로 신임과 목표가 바뀌고,
//      목표를 약속하고 못 미치면 평가에서 더 깎인다
//   5) 고르지 않고 하루를 넘기면 무난한 쪽을 고른 것과 같은 세계다
import { createHash } from 'node:crypto';
import { answerTrade, budgetOf, createNbaCareer, makeTrade, playDay, setResign, tradeDay, tradeDesk, tradeOpen, userManager, type LeagueContext } from '../../src/game/nba/league.ts';
import { DEAL, describeEvent, extensionTerms, moraleOf, resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { gamesPlayed, goalStatus, gradeOf, OWNER, resultOf } from '../../src/game/nba/owner.ts';
import { askNextOf, askOf, maxYears, payroll } from '../../src/game/nba/contracts.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { makeRng } from '../../src/game/rng.ts';
import type { NbaCareer, NbaPlayer } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 1) => x.toFixed(d);
const SEED = Number(process.argv[2] ?? 1);
const t0 = Date.now();
const hashOf = (c: NbaCareer) => createHash('md5').update(JSON.stringify(c)).digest('hex');
const human = (id: string): LeagueContext => ({ managers: { [id]: userManager } });
const healthyRank = (ps: NbaPlayer[]) => ps.filter((p) => !p.injuredDays).sort((a, b) => ovrOf(b) - ovrOf(a));

interface Agreed { id: string; name: string; salary: number; years: number; season: number }
interface Stats {
  ext: number; req: number; bad: string[]; agreed: Agreed[]; honored: number; gone: number; locked: number;
  counter: { shown: number; won: boolean }[]; promises: number; broken: number; brokenDrop: number[]; teamDrop: number[]; value: number[]; calls: number; pledges: number;
}
const stats: Stats = { ext: 0, req: 0, bad: [], agreed: [], honored: 0, gone: 0, locked: 0, counter: [], promises: 0, broken: 0, brokenDrop: [], teamDrop: [], value: [], calls: 0, pledges: 0 };
const trustOf = (c: NbaCareer) => c.trust ?? OWNER.start;
// 평가의 신임 변화가 결산과 약속에 맞는가 (평가 전의 신임 = trust - change)
const reviewFits = (r: NonNullable<NbaCareer['reviews']>[number], pledged: boolean) => {
  const before = r.trust - r.change;
  return r.change === Math.max(0, Math.min(100, before + OWNER.change[r.grade] + (pledged && r.grade < 0 ? OWNER.pledge.miss : 0))) - before && (pledged ? r.pledge === (r.grade < 0 ? 'broken' : 'kept') : !r.pledge);
};

// ---------- 1)~3) 여섯 구단 × 두 시즌, 무작위로 고른다 ----------
function run(seed: number, id: string) {
  const ctx = human(id);
  const c = createNbaCareer({ seed, userTeamId: id }, ctx);
  const rng = makeRng(seed * 31 + id.charCodeAt(0));
  const calls = new Set<number>(), pledged = new Set<number>();
  for (let s = 0; s < 2; s++) {
    const season = c.season;
    const pending: Agreed[] = [];
    const guess = new Map<string, number>(); // 연장 요청 때의 시즌 끝 요구 연봉 어림
    while (c.season === season) {
      const team = c.teams[id];
      if (c.event && (c.event.key === 'extension' || c.event.key === 'tradeRequest')) {
        const ev = c.event;
        const a = team.players.find((p) => p.id === ev.a)!;
        const rank = healthyRank(team.players).indexOf(a);
        const view = describeEvent(c, ev)!;
        // 트레이드 요구는 둘에 하나꼴로 약속한다 (약속이 깨지는 쪽을 보려고)
        const pick = ev.key === 'tradeRequest' && stats.req % 2 === 0 ? 0 : rng.int(0, view.options.length - 1);
        if (ev.key === 'extension') {
          stats.ext++;
          guess.set(a.id, askNextOf(a));
          const t = extensionTerms(a);
          if (a.contract.years !== 1 || rank < 0 || rank >= DEAL.top || payroll(team) - a.contract.salary + t.salary > budgetOf(team) + 1e-9) stats.bad.push(`연장 ${a.name}: 계약 ${a.contract.years}년, ${rank + 1}위`);
          const shown = pick === 1 ? Number(/약 (\d+)%/.exec(view.options[1].hint)?.[1] ?? NaN) / 100 : 0;
          resolveEvent(c, pick);
          const d = c.resign?.season === c.season ? c.resign.plan[a.id] : undefined;
          if (pick === 1) stats.counter.push({ shown, won: !!d?.agreed });
          if ((pick === 0 || (pick === 1 && d?.agreed)) && !d?.agreed) stats.bad.push(`연장 ${a.name}: 합의했는데 계획에 없다`);
          if (pick === 2 && d?.agreed) stats.bad.push(`연장 ${a.name}: 미뤘는데 합의되었다`);
          if (d?.agreed) {
            pending.push({ id: a.id, name: a.name, salary: d.salary!, years: d.years, season: c.season });
            if (!setResign(c, a.id, false) && c.resign!.plan[a.id].agreed) stats.locked++;
          }
        } else {
          stats.req++;
          const deadline = tradeDay(c, 'deadline');
          const lose = (() => { const r = c.standings[id]; return r.w + r.l >= DEAL.losingGp && r.w / (r.w + r.l) < DEAL.losing; })();
          const why = moraleOf(a) < DEAL.unhappy || (lose && rank < 3 && a.age >= 27);
          if (c.dayIndex > deadline - DEAL.notice || a.exp < 3 || a.contract.rookie || rank < 0 || rank >= DEAL.top || !why) stats.bad.push(`트레이드 요구 ${a.name}: ${c.dayIndex}일(마감 ${deadline}), 경력 ${a.exp}, ${rank + 1}위, 사기 ${fx(moraleOf(a), 0)}`);
          resolveEvent(c, pick);
          if (pick === 0) {
            stats.promises++;
            if (!c.promise || c.promise.id !== a.id || c.promise.until !== deadline) stats.bad.push(`트레이드 요구 ${a.name}: 약속이 적히지 않았다`);
          }
        }
      } else if (c.event?.key === 'ownerCall') {
        stats.calls++;
        const s = goalStatus(c), gp = gamesPlayed(c);
        if (!c.goal || c.goal.tier < 1 || s?.tone !== 'bad' || gp < OWNER.call.from || gp > OWNER.call.to || calls.has(c.season)) stats.bad.push(`구단주의 압박 ${c.season} ${gp}경기: 목표 ${c.goal?.tier}, 형편 ${s?.tone}`);
        calls.add(c.season);
        const t = trustOf(c), tier = c.goal!.tier;
        const pick = rng.int(0, 3);
        resolveEvent(c, pick);
        const dt = trustOf(c) - t, dg = tier - c.goal!.tier;
        const ok = pick === 0 ? dt === OWNER.pledge.now && !!c.ownerCall?.pledge : pick === 1 ? (dg === 1 && dt === -2) || (dg === 0 && dt === -5) : pick === 2 ? dt === 2 && dg === 0 : dt === 0 && dg === 0;
        if (!ok) stats.bad.push(`구단주의 압박 ${pick}번: 신임 ${dt}, 목표 -${dg}`);
        if (pick === 0) { stats.pledges++; pledged.add(c.season); }
      } else if (c.event) resolveEvent(c, rng.int(0, (describeEvent(c, c.event)?.options.length ?? 1) - 1));
      // 약속이 깨지는 밤: 그 선수와 나머지의 사기
      const pr = c.promise && !c.promise.done ? c.promise : null;
      const before = pr ? new Map(team.players.map((p) => [p.id, moraleOf(p)])) : null;
      playDay(c, ctx);
      if (pr && pr.done === 'broken' && before) {
        stats.broken++;
        const p = c.teams[id].players.find((x) => x.id === pr.id);
        if (p) stats.brokenDrop.push(before.get(p.id)! - moraleOf(p));
        stats.teamDrop.push(mean(c.teams[id].players.filter((x) => x.id !== pr.id && before.has(x.id)).map((x) => before.get(x.id)! - moraleOf(x))));
      }
    }
    // 오프시즌: 합의한 연장이 그대로 되었는가
    const moves = c.offseason?.season === season + 1 ? c.offseason.moves : [];
    for (const g of pending) {
      const m = moves.find((x) => x.id === g.id && (x.kind === 'resign' || x.kind === 'leave' || x.kind === 'retire'));
      if (!m || m.kind === 'retire' || (m.kind === 'leave' && m.from !== id)) { stats.gone++; continue; } // 시즌 중에 트레이드되었거나 은퇴했다
      const p = c.teams[id].players.find((x) => x.id === g.id);
      const age = p?.age ?? m.age;
      if (m.kind === 'resign' && m.to === id && m.extended && m.contract && Math.abs(m.contract.salary - g.salary) < 1e-9 && m.contract.years === Math.min(g.years, maxYears(age))) {
        stats.honored++;
      } else stats.bad.push(`연장 ${g.name}: 오프시즌에 ${m.kind} ${m.contract ? `${m.contract.years}년 ${fx(m.contract.salary, 4)}` : ''} (합의 ${g.years}년 ${fx(g.salary, 4)})`);
    }
    stats.agreed.push(...pending);
    const r = c.reviews?.find((x) => x.season === season && x.team === id);
    if (r && !reviewFits(r, pledged.has(season))) stats.bad.push(`구단주 평가 ${season}: 신임 ${r.change}, 약속 ${r.pledge ?? '없음'}`);
    const everyone = [...Object.values(c.teams).flatMap((t) => t.players), ...c.freeAgents];
    for (const [pid, g] of guess) { const p = everyone.find((x) => x.id === pid); if (p) stats.value.push(askOf(p) / g); }
  }
}

const TEAMS = ['CHI', 'GSW', 'IND', 'LAL', 'SEA', 'NYK'];
TEAMS.forEach((id, i) => { const t1 = Date.now(); run(SEED + i, id); console.log(`  (${id} ${fx((Date.now() - t1) / 1000, 0)}초) 연장 요청 ${stats.ext} · 트레이드 요구 ${stats.req} (누계)`); });
const seasons = TEAMS.length * 2;
check(stats.ext >= seasons / 2, `계약 연장 요청이 나온다 (${seasons}시즌에 ${stats.ext}번)`);
check(stats.req >= 1, `트레이드 요구가 나온다 (${seasons}시즌에 ${stats.req}번)`);
check(stats.bad.length === 0, `주인공이 조건에 맞고, 고른 대로 적힌다 (어긋남 ${stats.bad.length}${stats.bad.length ? `: ${stats.bad.slice(0, 3).join(' / ')}` : ''})`);
check(stats.agreed.length > 0 && stats.honored === stats.agreed.length - stats.gone, `합의한 연장 ${stats.agreed.length}건: 시즌이 끝나고 합의한 연봉·연수로 남았다 ${stats.honored}건 (시즌 중에 떠남·은퇴 ${stats.gone}건)`);
check(stats.locked === stats.agreed.length, `합의한 선수의 재계약은 계약 화면에서 바꾸지 못한다 (${stats.locked}/${stats.agreed.length})`);
const shown = mean(stats.counter.map((x) => x.shown)), won = mean(stats.counter.map((x) => (x.won ? 1 : 0)));
// 보인 확률과 굴린 확률은 같은 식이다. 표본이 작으니 허용 폭은 이항 분포의 표준편차 2.5배 + 0.05
const room = 2.5 * Math.sqrt((shown * (1 - shown)) / Math.max(1, stats.counter.length)) + 0.05;
check(stats.counter.length < 4 || Math.abs(shown - won) <= room, `낮춰 부른 연장: 보인 확률 평균 ${fx(shown, 2)}, 받아들인 비율 ${fx(won, 2)} (${stats.counter.length}건, 허용 ±${fx(room, 2)})`);
console.log(`  우리 구단의 연장 요청 ${stats.value.length}건: 시즌 끝 실제 요구 연봉 / 요청 때의 어림 ${fx(mean(stats.value), 2)}, 범위 ${fx(Math.min(...stats.value), 2)}~${fx(Math.max(...stats.value), 2)} (감독의 결정이 성장에 더한 몫이 섞인다)`);
{
  // 어림의 정확도: AI만 도는 리그, 시즌 60일째의 계약 마지막 해 상위 8명 → 그 시즌이 끝난 뒤의 요구 연봉
  const c = createNbaCareer({ seed: SEED + 20, userTeamId: null }, {});
  const rows: { age: number; r: number }[] = [];
  for (let s = 0; s < 6; s++) {
    const season = c.season;
    let rec: Map<string, { age: number; g: number }> | null = null;
    while (c.season === season) {
      if (!rec && c.phase === 'regular' && c.dayIndex === 60) {
        rec = new Map();
        for (const t of Object.values(c.teams)) for (const p of healthyRank(t.players).slice(0, DEAL.top)) if (p.contract.years === 1 && p.exp >= 1) rec.set(p.id, { age: p.age, g: askNextOf(p) });
      }
      playDay(c, {});
    }
    for (const p of [...Object.values(c.teams).flatMap((t) => [...t.players, ...t.stash]), ...c.freeAgents]) { const x = rec?.get(p.id); if (x) rows.push({ age: x.age, r: askOf(p) / x.g }); }
  }
  const groups = [[19, 25], [26, 29], [30, 40]].map(([lo, hi]) => ({ lo, hi, xs: rows.filter((x) => x.age >= lo && x.age <= hi).map((x) => x.r) }));
  check(rows.length >= 200 && Math.abs(mean(rows.map((x) => x.r)) - 1) <= 0.05 && groups.every((g) => Math.abs(mean(g.xs) - 1) <= 0.1),
    `시즌 끝 요구 연봉 어림이 평균으로 맞는다 (AI 리그 ${rows.length}명): 실제 / 어림 ${fx(mean(rows.map((x) => x.r)), 2)} · ${groups.map((g) => `${g.lo}~${g.hi}세 ${fx(mean(g.xs), 2)}`).join(' · ')}`);
}
check(stats.promises > 0 && stats.broken === stats.promises && stats.brokenDrop.every((d) => d >= 15) && stats.teamDrop.every((d) => d >= 1.5),
  `트레이드하지 않은 약속 ${stats.promises}건은 마감에 깨진다 ${stats.broken}건 (그 선수 사기 −${fx(mean(stats.brokenDrop), 0)}, 나머지 −${fx(mean(stats.teamDrop), 1)})`);

// ---------- 3) 약속을 지키는 쪽: 트레이드 요구를 직접 띄우고 그 선수를 보낸다 ----------
{
  const id = 'CHI', ctx = human(id);
  const c = createNbaCareer({ seed: SEED, userTeamId: id }, ctx);
  while (c.dayIndex < 20) { if (c.event) resolveEvent(c, safeChoice(c.event.key)); playDay(c, ctx); }
  if (c.event) resolveEvent(c, safeChoice(c.event.key));
  const team = c.teams[id];
  const a = healthyRank(team.players).slice(3).find((p) => p.exp >= 3 && !p.contract.rookie)!;
  c.event = { key: 'tradeRequest', a: a.id, day: c.dayIndex };
  const before = moraleOf(a);
  resolveEvent(c, 0);
  const promised = c.promise?.id === a.id && moraleOf(a) > before;
  // 그 선수를 보낸다: 상대의 가장 싼 선수 하나를 받는 제안을 내고 (빈손 트레이드는 규칙에 어긋난다), 받지 않으면 상대의 역제안대로 한다
  let to: string | null = null;
  for (const t of Object.values(c.teams)) {
    if (t.id === id || !tradeOpen(c)) continue;
    const cheap = [...t.players].sort((x, y) => x.contract.salary - y.contract.salary)[0];
    const offer = { partner: t.id, give: [a.id], get: [cheap.id], givePicks: [], getPicks: [] };
    const ans = answerTrade(c, tradeDesk(c, ctx), offer);
    const go = ans && ans.accept && !ans.rule ? offer : ans?.counter?.give.includes(a.id) ? ans.counter : null;
    if (go && makeTrade(c, ctx, go)) { to = t.id; break; }
  }
  playDay(c, ctx);
  check(promised && !!to && c.promise?.done === 'kept', `약속하면 사기가 오르고, 그 선수를 트레이드하면 지킨 것이 된다 (${a.name} → ${to ?? '받는 구단 없음'}, ${c.promise?.done ?? '결과 없음'})`);
  // 시즌이 끝나면 약속이 남지 않는다
  const season = c.season;
  while (c.season === season) { if (c.event) resolveEvent(c, safeChoice(c.event.key)); playDay(c, ctx); }
  check(!c.promise, '시즌이 끝나면 약속이 남지 않는다');
}

// ---------- 4) 구단주의 압박: 목표를 약속하고 지키지 못하는 쪽과 지키는 쪽 ----------
console.log(`  구단주의 압박 ${stats.calls}번 (무작위로 고른 ${seasons}시즌, 약속 ${stats.pledges}번)`);
{
  const out: string[] = [];
  for (const [id, tier] of [['GSW', 6], ['BOS', 1]] as const) {
    const ctx = human(id);
    const c = createNbaCareer({ seed: SEED, userTeamId: id }, ctx);
    while (gamesPlayed(c) < 25) { if (c.event) resolveEvent(c, safeChoice(c.event.key)); playDay(c, ctx); }
    if (c.event) resolveEvent(c, safeChoice(c.event.key));
    c.goal = { ...c.goal!, tier }; // 골든스테이트에게 우승을 바란다 (못 미치게), 보스턴에게는 30승 (이루게)
    const top = healthyRank(c.teams[id].players)[0];
    c.event = { key: 'ownerCall', a: top.id, day: c.dayIndex };
    const view = describeEvent(c, c.event);
    const t = trustOf(c);
    resolveEvent(c, 0);
    const up = trustOf(c) - t;
    const season = c.season;
    while (c.season === season && !c.jobs) { if (c.event) resolveEvent(c, safeChoice(c.event.key)); playDay(c, ctx); }
    const r = c.reviews?.find((x) => x.season === season);
    const line = c.history.find((h) => h.season === season)?.standings.find((x) => x.teamId === id);
    const grade = line ? gradeOf(tier, resultOf(line), line.wins) : NaN;
    const want = grade < 0 ? 'broken' : 'kept';
    out.push(`${id} 목표 ${tier} → ${line?.wins}승, ${r?.pledge} (신임 ${r ? (r.change > 0 ? '+' : '') + r.change : '?'})`);
    if (!view || view.options.length !== 4 || up !== OWNER.pledge.now || !r || r.pledge !== want || !reviewFits(r, true)) failed++, out.push('어긋남');
  }
  console.log(`${out.includes('어긋남') ? 'FAIL' : 'ok  '} 목표를 약속하면 신임이 오르고, 시즌이 끝나 못 미치면 평가에서 ${-OWNER.pledge.miss} 더 깎인다: ${out.join(' · ')}`);
}

// ---------- 5) 고르지 않으면 무난한 쪽 ----------
{
  const same: string[] = [];
  for (const [k, id] of [[0, 'LAL'], [1, 'SEA']] as const) {
    const go = (choose: boolean) => {
      const ctx = human(id);
      const c = createNbaCareer({ seed: SEED + 10 + k, userTeamId: id }, ctx);
      let n = 0;
      const season = c.season;
      while (c.season === season) {
        if (c.event && (c.event.key === 'extension' || c.event.key === 'tradeRequest' || c.event.key === 'ownerCall')) n++;
        if (c.event && choose) resolveEvent(c, safeChoice(c.event.key));
        playDay(c, ctx);
      }
      return { hash: hashOf(c), n };
    };
    const a = go(false), b = go(true);
    same.push(`${id} ${a.hash === b.hash ? '같다' : '다르다'} (4단계 사건 ${a.n}번)`);
    if (a.hash !== b.hash) failed++;
  }
  console.log(`${same.every((x) => x.includes('같다')) ? 'ok  ' : 'FAIL'} 고르지 않고 넘기면 무난한 쪽과 같은 세계다: ${same.join(', ')}`);
}

console.log(`${fx((Date.now() - t0) / 1000)}초`);
console.log(failed ? `${failed}개 실패` : '모두 통과');
process.exit(failed ? 1 : 0);
