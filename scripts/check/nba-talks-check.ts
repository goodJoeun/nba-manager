// 사용법: node scripts/check/nba-talks-check.ts [시드, 기본 1]
// 4단계의 덧붙임 (2026-12-11): 연봉 협상, 감독이 먼저 꺼내는 연장, 시즌 중의 자유계약 영입과 방출
// (league.ts setResign의 share·talkExtension·signInSeason·releasePlayer, contracts.ts NEGO)을 본다:
//   1) AI끼리만 도는 리그에는 연장·남은 연봉·연장 이야기가 생기지 않는다
//   2) 연봉 협상: 1988년(제약 없는 FA)부터 해마다 다른 구단을 사람 감독으로 두고, 계약이 끝나는 선수를 요구의 80~120%로 붙잡는다.
//      남으면 요구 × 비율로, 제한적 FA가 거절하면 요구의 110%(오퍼시트)로 남고, 아니면 '부른 연봉을 받아들이지 않았다'로 떠난다.
//      부른 연봉 그대로 남은 비율이 화면이 보인 어림(남을 마음 × 받아들일 어림)과 평균으로 맞는다
//   3) 먼저 꺼내는 연장: 계약이 한두 시즌 남은 선수(신인 계약은 마지막 해)에게만, 한 시즌에 한 번. 합의한 비율이 보인 어림과 맞고,
//      합의하면 계약이 끝나는 오프시즌에 합의한 연봉·연수로 남는다 (두 시즌 남았으면 한 해 건너, 구단이 바뀌었으면 간 구단에서).
//      선수가 먼저 요청하는 사건은 감독이 꺼낸 선수와 연장한 선수를 고르지 않는다
//   4) 시즌 중 영입과 방출: 로스터가 차면 영입하지 못한다. 방출하면 남은 연봉이 연봉 총액에 그대로 남고(오프시즌마다 한 해씩 줄어든다),
//      방출한 선수는 그 시즌에 다시 데려오지 못하며, 로스터 최소 인원 아래로는 방출하지 못한다. 영입은 이번 시즌 1년, 요구의 60%(최저 연봉 이상).
//      큰 계약은 캡 여유 안에서만. 플레이오프가 되면 닫힌다
//   5) 저장했다 다시 열어도(JSON) 같은 세계다. 예전 저장의 연장 합의(재계약 계획의 agreed)는 불러올 때 선수의 계약으로 옮긴다
//   6) 욕심 많은 감독(낼 수 있는 연장을 모두 85%로 꺼내고, 재계약은 모두 90%로 부르고, 시즌 중에는 더 나은 자유계약 선수로 바꾼다)도
//      리그를 휩쓸지 않는다: 프런트에 맡긴 같은 구단과 다섯 시즌을 견주어, 개막 로스터 전력이 해마다 1위이거나 평균 60승을 넘지 않는다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createHash } from 'node:crypto';
import {
  budgetOf, createNbaCareer, deadOf, expiring, extensionOdds, inSeasonAsk, playDay, releasePlayer, releaseProblem, resignOdds, resumeNbaCareer, setResign, signInSeason,
  signProblem, talkExtension, talkedTo, teamStrength, userManager, type LeagueContext,
} from '../../src/game/nba/league.ts';
import { askOf, canExtend, extensionMaxYears, NEGO, PAY, payroll } from '../../src/game/nba/contracts.ts';
import { goalFor } from '../../src/game/nba/owner.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { seasonRules } from '../../src/game/nba/rules.ts';
import { makeRng } from '../../src/game/rng.ts';
import type { NbaCareer, NbaPlayer } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 2) => x.toFixed(d);
const SEED = Number(process.argv[2] ?? 1);
const t0 = Date.now();
const rng = makeRng(SEED * 7 + 3);
const hashOf = (c: NbaCareer) => createHash('md5').update(JSON.stringify(c)).digest('hex');
const ctxOf = (c: NbaCareer): LeagueContext => (c.userTeamId ? { managers: { [c.userTeamId]: userManager } } : {});
const everyone = (c: NbaCareer) => [...Object.values(c.teams).flatMap((t) => t.players), ...c.freeAgents];
const clone = (c: NbaCareer) => resumeNbaCareer(JSON.parse(JSON.stringify(c)) as NbaCareer);
// 보인 확률과 굴린 결과: 허용 폭은 이항 분포의 표준편차 2.5배 + 0.05
function odds(label: string, xs: { shown: number; got: number }[]) {
  const shown = mean(xs.map((x) => x.shown)), got = mean(xs.map((x) => x.got));
  const room = 2.5 * Math.sqrt((shown * (1 - shown)) / Math.max(1, xs.length)) + 0.05;
  check(xs.length >= 10 && Math.abs(shown - got) <= room, `${label}: 보인 어림 평균 ${fx(shown)}, 실제 ${fx(got)} (${xs.length}건, 허용 ±${fx(room)})`);
}

// ---------- 1) AI끼리만 도는 리그 ----------
const base = createNbaCareer({ seed: SEED, userTeamId: null }, {});
for (let i = 0; i < 4000 && base.season < 1988; i++) playDay(base, {});
check(!everyone(base).some((p) => p.contract.ext) && !Object.values(base.teams).some((t) => t.dead) && !base.talks,
  `AI끼리의 리그에는 연장·남은 연봉·연장 이야기가 생기지 않는다 (${base.season}년 개막까지)`);

// ---------- 2)·3)·4) 해마다 다른 구단의 감독으로 ----------
interface Ext { id: string; name: string; salary: number; years: number; due: number } // due: 연장이 시작하는 시즌 (그 앞의 오프시즌에 바뀐다)
const res = { shown: [] as { shown: number; got: number }[], exact: 0, exactN: 0, sheet: 0, sheetN: 0, pay: 0, payBad: 0, budget: 0, kinds: new Map<string, number>() };
const talk = { shown: [] as { shown: number; got: number }[], bad: [] as string[], twice: 0, twiceN: 0, closed: 0, closedN: 0, evBad: 0, ev: 0 };
const pending: Ext[] = [];
const applied = { ok: 0, moved: 0, cut: 0, bad: [] as string[] };
const TEAMS = ['SEA', 'CHI', 'GSW', 'IND', 'LAL', 'NYK', 'BOS', 'DAL'];
// 그 선수가 지금 어디에 있는가 (확인의 어긋남을 읽으려고)
const whereIs = (c: NbaCareer, id: string) => { const t = Object.values(c.teams).find((x) => x.players.some((p) => p.id === id)); return t ? t.id : c.freeAgents.some((p) => p.id === id) ? '자유계약' : '없음'; };
// 감독을 이 구단으로 옮긴다 (지난 구단에 온 제안·약속·사건은 지운다)
function handOver(x: NbaCareer, id: string) {
  x.userTeamId = id; x.goal = goalFor(x, id);
  delete x.resign; delete x.talks; delete x.offers; delete x.promise; delete x.ownerCall; delete x.event;
}
const c = base;
let mech = false;
for (let k = 0; k < TEAMS.length; k++) {
  const id = TEAMS[k];
  handOver(c, id);
  const ctx = ctxOf(c);
  const season = c.season;
  const team = () => c.teams[id];
  // 개막 날: 꺼낼 수 있는 선수에게 모두 연장을 꺼낸다 (비율은 무작위). 같은 선수에게 두 번, 꺼낼 수 없는 선수에게는 되지 않는다
  for (const p of [...team().players]) {
    if (!canExtend(p)) {
      if (p.contract.years >= 3 || (p.contract.rookie && p.contract.years === 2)) { talk.closedN++; if ('problem' in talkExtension(c, p.id, 1, 1) && !talkedTo(c, p.id)) talk.closed++; }
      continue;
    }
    if (p.contract.years === 1 && rng.next() < 0.6) continue; // 마지막 해 선수는 넷에 하나꼴만 (재계약에서 볼 선수를 남긴다)
    const share = [0.85, 0.95, 1, 1.1][rng.int(0, 3)];
    const shown = extensionOdds(c, p, share);
    const r = talkExtension(c, p.id, share, extensionMaxYears(p));
    if ('problem' in r) { if (r.problem !== 'budget') talk.bad.push(`${p.name}: ${r.problem}`); continue; }
    talk.shown.push({ shown, got: r.agreed ? 1 : 0 });
    if (r.agreed) {
      if (!p.contract.ext || Math.abs(p.contract.ext.salary - r.salary) > 1e-9 || p.contract.ext.years !== r.years) talk.bad.push(`${p.name}: 합의했는데 계약에 연장이 없다`);
      pending.push({ id: p.id, name: p.name, salary: r.salary, years: r.years, due: season + p.contract.years });
    } else if (p.contract.ext) talk.bad.push(`${p.name}: 거절했는데 연장이 붙었다`);
    talk.twiceN++;
    const again = talkExtension(c, p.id, 1.1, 1);
    if ('problem' in again && (again.problem === 'tried' || again.problem === 'closed')) talk.twice++;
  }
  let planned: { p: NbaPlayer; share: number; shown: number; restricted: boolean }[] | null = null;
  while (c.season === season && !c.finished) {
    if (c.event) {
      if (c.event.key === 'extension') {
        talk.ev++;
        const a = team().players.find((p) => p.id === c.event!.a);
        if (!a || a.contract.ext || talkedTo(c, a.id)) talk.evBad++;
      }
      resolveEvent(c, safeChoice(c.event.key));
    }
    // 4) 첫 시즌 20일째: 영입과 방출의 규칙 (흐름을 바꾸지 않게 복사본에서)
    // 복사본이 다음 시즌까지 돌며 엔진의 시대 설정을 바꾸므로, 끝나면 이 커리어의 설정을 다시 입힌다
    if (!mech && c.phase === 'regular' && c.dayIndex >= 20) { mech = true; mechanics(clone(c)); saveLoad(c); resumeNbaCareer(c); }
    // 플레이오프 첫날: 계약이 끝나는 선수를 모두 붙잡는다 (3년, 비율은 무작위)
    if (!planned && c.phase === 'playoffs') {
      planned = [];
      for (const p of expiring(c)) {
        if (p.contract.ext) continue;
        const share = [0.8, 0.85, 0.9, 0.95, 1, 1.1, 1.2][rng.int(0, 6)];
        if (!setResign(c, p.id, true, 3, share)) continue;
        const s = c.resign!.plan[p.id].share ?? 1;
        const o = resignOdds(c, p, s);
        planned.push({ p, share: s, shown: o.stay * o.accept, restricted: o.restricted });
      }
    }
    playDay(c, ctx);
  }
  // 오프시즌의 결과
  const moves = c.offseason?.season === season + 1 ? c.offseason.moves : [];
  for (const pl of planned ?? []) {
    const m = moves.find((x) => x.id === pl.p.id && (x.kind === 'resign' || x.kind === 'leave' || x.kind === 'retire'));
    if (!m || m.kind === 'retire') continue;
    const key = m.kind === 'resign' ? (m.sheet ? 'sheet' : 'resign') : `leave-${m.reason}`;
    res.kinds.set(key, (res.kinds.get(key) ?? 0) + 1);
    if (m.kind === 'leave' && m.reason === 'budget') { res.budget++; continue; }
    const ask = askOf(pl.p);
    if (m.kind === 'resign' && !m.sheet) { res.exactN++; if (Math.abs(m.contract!.salary - (pl.share === 1 ? ask : Math.min(PAY.max, ask * pl.share))) < 1e-9) res.exact++; }
    if (m.sheet) { res.sheetN++; if (pl.restricted && pl.share < 1 && Math.abs(m.contract!.salary - Math.min(PAY.max, ask * NEGO.sheet)) < 1e-9) res.sheet++; }
    if (m.kind === 'leave' && m.reason === 'pay') { res.pay++; if (pl.restricted || pl.share >= 1) res.payBad++; }
    res.shown.push({ shown: pl.shown, got: m.kind === 'resign' && !m.sheet ? 1 : 0 });
  }
  // 연장이 시작하는 오프시즌: 합의한 그대로 (구단이 바뀌었어도)
  for (const g of pending.filter((x) => x.due === season + 1)) {
    const m = moves.find((x) => x.id === g.id && (x.kind === 'resign' || x.kind === 'leave' || x.kind === 'retire'));
    // 은퇴했거나, 트레이드되어 간 AI 구단이 방출해 계약이 없어졌다 (AI 구단의 방출은 남은 연봉을 남기지 않는다)
    if (m?.kind === 'retire' || (!m && c.freeAgents.some((p) => p.id === g.id))) { if (!m) applied.cut++; continue; }
    if (!m) { if (everyone(c).some((p) => p.id === g.id)) applied.bad.push(`${g.name}: 오프시즌 기록이 없다 (${whereIs(c, g.id)})`); continue; }
    if (m.kind === 'resign' && m.extended && Math.abs(m.contract!.salary - g.salary) < 1e-9 && m.contract!.years === g.years) { applied.ok++; if (m.to !== id) applied.moved++; }
    else applied.bad.push(`${g.name}: ${m.kind} ${m.reason ?? ''}`);
  }
  for (const g of pending.filter((x) => x.due > season + 1)) {
    const p = everyone(c).find((x) => x.id === g.id);
    if (p && c.freeAgents.includes(p)) { applied.cut++; g.due = -1; continue; } // 방출되었다 (위와 같다)
    if (p && (!p.contract.ext || p.contract.ext.salary !== g.salary)) applied.bad.push(`${g.name}: 한 해 남은 연장이 사라졌다 (${whereIs(c, g.id)}, 계약 ${p.contract.years}년)`);
  }
  // 시장에서 멈췄으면 프런트에 맡기고 새 시즌을 연다
  for (let i = 0; i < 3000 && c.phase !== 'regular' && !c.finished; i++) playDay(c, ctx);
  console.log(`  ${season} ${id}: 재계약 ${planned?.length ?? 0}명, 연장 이야기 누계 ${talk.shown.length}건 (${fx((Date.now() - t0) / 1000, 0)}초)`);
}
console.log(`  재계약 결과: ${[...res.kinds].map(([k, n]) => `${k} ${n}`).join(' · ')}`);
odds('재계약: 부른 연봉 그대로 남은 비율', res.shown);
check(res.exactN > 0 && res.exact === res.exactN, `받아들여 남은 선수는 요구 × 부른 비율로 계약한다 (${res.exact}/${res.exactN})`);
check(res.sheet === res.sheetN, `오퍼시트를 맞춘 재계약은 낮춰 부른 제한적 FA만, 요구의 ${NEGO.sheet}배로 (${res.sheet}/${res.sheetN})`);
check(res.payBad === 0, `'부른 연봉을 받아들이지 않았다'는 낮춰 부른 제약 없는 FA만 (${res.pay}건, 어긋남 ${res.payBad})`);
odds('먼저 꺼낸 연장: 합의한 비율', talk.shown);
check(talk.bad.length === 0, `연장의 합의는 계약에 그대로 붙는다 (어긋남 ${talk.bad.length}${talk.bad.length ? `: ${talk.bad.slice(0, 3).join(' / ')}` : ''})`);
check(talk.twice === talk.twiceN && talk.closed === talk.closedN, `한 선수에게 한 시즌에 한 번 (${talk.twice}/${talk.twiceN}), 계약이 셋 이상 남았거나 신인 계약이 둘 남은 선수에게는 꺼내지 못한다 (${talk.closed}/${talk.closedN})`);
check(applied.ok > 0 && applied.bad.length === 0, `합의한 연장이 계약이 끝나는 오프시즌에 그대로 된다 ${applied.ok}건 (구단이 바뀐 뒤 ${applied.moved}건, AI 구단이 방출 ${applied.cut}건${applied.bad.length ? `, 어긋남: ${applied.bad.slice(0, 3).join(' / ')}` : ''})`);
check(talk.evBad === 0, `선수가 먼저 요청하는 연장은 감독이 꺼낸 선수와 연장한 선수를 고르지 않는다 (요청 ${talk.ev}번, 어긋남 ${talk.evBad})`);

// ---------- 4) 시즌 중 영입과 방출 (복사본) ----------
function mechanics(c: NbaCareer) {
  const team = c.teams[c.userTeamId!];
  const rules = seasonRules(c.season);
  const ready = () => c.freeAgents.filter((p) => (p.arrives == null || p.arrives <= c.season) && !p.injuredDays).sort((a, b) => ovrOf(b) - ovrOf(a));
  while (team.players.length < rules.rosterMax) { const p = ready().find((x) => !signProblem(c, x)); if (!p || signInSeason(c, p.id)) break; }
  const fa = ready()[0];
  check(team.players.length === rules.rosterMax && !!fa && signProblem(c, fa) === 'roster', `로스터가 차면(${rules.rosterMax}명) 영입하지 못한다`);
  // 남은 연봉이 가장 많은 선수를 방출한다
  const out = [...team.players].sort((a, b) => deadOf(b).reduce((s, x) => s + x, 0) - deadOf(a).reduce((s, x) => s + x, 0))[0];
  const before = payroll(team), left = deadOf(out), label = `${out.name} 방출 (${out.contract.years}년 남음${out.contract.ext ? `, 연장 ${out.contract.ext.years}년` : ''}, 이번 시즌 ${fx(out.contract.salary, 3)})`;
  check(releasePlayer(c, out.id), label);
  check(Math.abs(payroll(team) - before) < 1e-9 && team.dead?.at(-1)?.pay.length === left.length && c.freeAgents.includes(out),
    `방출해도 연봉 총액은 그대로다 (${fx(before, 3)} → ${fx(payroll(team), 3)}), 남은 연봉 ${left.length}해, 선수는 자유계약으로`);
  check(signProblem(c, out) === 'released', '방출한 선수는 이번 시즌에 다시 데려오지 못한다');
  const pick = ready().find((x) => x !== out && !signProblem(c, x));
  if (pick) {
    const s = inSeasonAsk(pick);
    check(!signInSeason(c, pick.id) && team.players.includes(pick) && pick.contract.years === 1 && Math.abs(pick.contract.salary - Math.max(PAY.min, Math.round(askOf(pick) * 0.6 * 10000) / 10000)) < 1e-9 && s >= PAY.min,
      `영입: 이번 시즌 1년, 요구의 60%와 최저 연봉 가운데 큰 것 (${pick.name} ${fx(s, 4)})`);
  } else check(false, '데려올 자유계약 선수가 없다');
  // 큰 계약: 캡을 넘긴 구단은 최저 연봉의 1.5배 넘게 주지 못한다
  // 큰 계약: 다른 구단의 주전을 자유계약으로 내놓아 (트레이드 뒤 방출된 것처럼) 캡 여유와 견준다
  const other = Object.values(c.teams).find((t) => t !== team)!;
  const big = [...other.players].sort((a, b) => ovrOf(b) - ovrOf(a)).find((p) => !p.injuredDays)!;
  other.players.splice(other.players.indexOf(big), 1); big.contract = { salary: askOf(big), years: 0 }; c.freeAgents.push(big);
  if (team.players.length >= rules.rosterMax) releasePlayer(c, [...team.players].sort((a, b) => ovrOf(a) - ovrOf(b))[0].id);
  const s = inSeasonAsk(big), over = payroll(team) + s > 1;
  check(s > PAY.min * 1.5 && signProblem(c, big) === (over ? 'room' : payroll(team) + s > budgetOf(team) ? 'budget' : null),
    `큰 계약(${big.name} ${fx(s, 3)})은 캡 여유 안에서만 (연봉 총액 ${fx(payroll(team), 2)}: ${over ? '하지 못한다' : '할 수 있다'})`);
  while (team.players.length > rules.rosterMin) releasePlayer(c, team.players.at(-1)!.id);
  check(releaseProblem(c, team.players[0]) === 'roster' && !releasePlayer(c, team.players[0].id), `로스터 최소 인원(${rules.rosterMin}명) 아래로는 방출하지 못한다`);
  // 남은 연봉이 오프시즌마다 한 해씩 줄어든다
  const deadNow = team.dead!.map((d) => ({ id: d.id, n: d.pay.length }));
  const ctx = ctxOf(c), season = c.season;
  for (let i = 0; i < 3000 && c.phase === 'regular'; i++) { if (c.event) resolveEvent(c, safeChoice(c.event.key)); playDay(c, ctx); }
  const f = ready()[0];
  check(c.phase === 'playoffs' && (!f || signProblem(c, f) === 'closed') && releaseProblem(c, team.players[0]) === 'closed', '플레이오프가 되면 영입·방출이 닫힌다');
  for (let i = 0; i < 3000 && c.season === season; i++) { if (c.event) resolveEvent(c, safeChoice(c.event.key)); playDay(c, ctx); }
  const after = c.teams[team.id].dead ?? [];
  const shifted = deadNow.every((d) => (d.n > 1 ? after.find((x) => x.id === d.id)?.pay.length === d.n - 1 : !after.some((x) => x.id === d.id)));
  check(shifted, `오프시즌마다 남은 연봉이 한 해씩 줄고 끝나면 지워진다 (${deadNow.map((d) => d.n).join('·')}해 → ${deadNow.map((d) => after.find((x) => x.id === d.id)?.pay.length ?? 0).join('·')}해)`);
}

// ---------- 5) 저장과 다시 열기, 예전 저장 ----------
function saveLoad(c: NbaCareer) {
  const run = (x: NbaCareer) => {
    const team = x.teams[x.userTeamId!];
    const p = [...team.players].sort((a, b) => ovrOf(a) - ovrOf(b))[0];
    releasePlayer(x, p.id);
    const f = x.freeAgents.filter((q) => !signProblem(x, q)).sort((a, b) => ovrOf(b) - ovrOf(a))[0];
    if (f) signInSeason(x, f.id);
    for (let i = 0; i < 15; i++) { if (x.event) resolveEvent(x, safeChoice(x.event.key)); playDay(x, ctxOf(x)); }
    return hashOf(x);
  };
  const a = clone(c), b = clone(c);
  const ha = run(a);
  const hb = run(resumeNbaCareer(JSON.parse(JSON.stringify(b)) as NbaCareer));
  check(ha === hb, '영입·방출 뒤 저장했다 다시 열어도 같은 세계다 (15일 뒤 해시가 같다)');
  // 예전 저장: 재계약 계획에 둔 연장 합의
  const old = clone(c);
  const p = expiring(old).find((x) => !x.contract.ext);
  if (p) {
    old.resign = { season: old.season, plan: { [p.id]: { keep: true, years: 3, salary: 0.05, agreed: true } } };
    const back = resumeNbaCareer(JSON.parse(JSON.stringify(old)) as NbaCareer);
    const q = back.teams[back.userTeamId!].players.find((x) => x.id === p.id)!;
    check(q.contract.ext?.salary === 0.05 && q.contract.ext.years === 3 && !back.resign!.plan[p.id], '예전 저장의 연장 합의는 불러올 때 선수의 계약으로 옮긴다');
  }
}

// ---------- 6) 욕심 많은 감독 ----------
{
  const id = 'SEA', SEASONS = 5;
  const greedy = createNbaCareer({ seed: SEED + 40, userTeamId: id }, { managers: { [id]: userManager } });
  const front = createNbaCareer({ seed: SEED + 40, userTeamId: id }, { managers: { [id]: userManager } });
  const rankOf = (x: NbaCareer) => Object.values(x.teams).map((t) => ({ id: t.id, s: teamStrength(t) })).sort((a, b) => b.s - a.s).findIndex((t) => t.id === id) + 1;
  const ranks: number[] = [], wins: number[] = [], frontWins: number[] = [], frontRanks: number[] = [];
  let swaps = 0, exts = 0;
  for (let s = 0; s < SEASONS; s++) {
    for (const [x, mine] of [[greedy, true], [front, false]] as [NbaCareer, boolean][]) {
      resumeNbaCareer(x); // 두 커리어를 번갈아 돌리므로 엔진의 시대 설정을 그 커리어의 시즌으로
      const season = x.season;
      (mine ? ranks : frontRanks).push(rankOf(x));
      const team = () => x.teams[id];
      if (mine) for (const p of [...team().players]) if (canExtend(p)) { const r = talkExtension(x, p.id, NEGO.extLow, extensionMaxYears(p)); if (!('problem' in r) && r.agreed) exts++; }
      let asked = false;
      while (x.season === season && !x.finished) {
        if (x.event) resolveEvent(x, safeChoice(x.event.key));
        if (mine && x.phase === 'regular' && x.dayIndex % 10 === 5) {
          // 더 나은 자유계약 선수(종합 3 넘게)가 있으면 가장 약한 선수와 바꾼다
          const worst = [...team().players].sort((a, b) => ovrOf(a) - ovrOf(b))[0];
          const best = x.freeAgents.filter((p) => (p.arrives == null || p.arrives <= x.season) && !p.injuredDays).sort((a, b) => ovrOf(b) - ovrOf(a))[0];
          if (best && worst && ovrOf(best) > ovrOf(worst) + 3) {
            if (team().players.length >= seasonRules(x.season).rosterMax) releasePlayer(x, worst.id);
            if (!signInSeason(x, best.id)) swaps++;
          }
        }
        if (mine && !asked && x.phase === 'playoffs') { asked = true; for (const p of expiring(x)) setResign(x, p.id, true, 3, 0.9); }
        playDay(x, ctxOf(x));
      }
      const line = x.history.at(-1)!.standings.find((t) => t.teamId === id)!;
      (mine ? wins : frontWins).push(line.wins);
      for (let i = 0; i < 3000 && x.phase !== 'regular' && !x.finished; i++) playDay(x, ctxOf(x));
    }
  }
  console.log(`  욕심 많은 감독: 연장 ${exts}건, 시즌 중 바꿔 들인 선수 ${swaps}명. 개막 전력 순위 ${ranks.join('·')} (프런트 ${frontRanks.join('·')}), 승 ${wins.join('·')} (프런트 ${frontWins.join('·')})`);
  check(!ranks.every((r) => r === 1) && mean(wins) <= 60, `욕심 많은 감독도 리그를 휩쓸지 않는다 (평균 ${fx(mean(wins), 1)}승, 프런트 ${fx(mean(frontWins), 1)}승)`);
}

console.log(`\n${failed ? `FAIL ${failed}개` : '모두 통과'} (${fx((Date.now() - t0) / 1000, 0)}초)`);
process.exit(failed ? 1 : 0);
