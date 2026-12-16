// 사용법: node scripts/check/nba-contract-check.ts [시드, 기본 1]
// 화면의 감독이 정하는 재계약과 FA 시장 (league.ts setResign·marketOffer·closeMarket, 계약 화면, 계획서 10.2절)을 본다:
//   1) AI끼리만 도는 리그는 FA 시장에서 멈추지 않는다 (c.market·c.resign이 생기지 않는다)
//   2) 손을 놓은 감독: 드래프트가 끝나면 FA 시장에서 멈추고(phase 'market'), 그냥 하루를 넘기면 프런트에 맡겨 새 시즌이 열린다
//   3) 재계약: 시즌 중에 정해 둔 대로 한다. 놓아준 선수는 '구단이 붙잡지 않았다'로 떠나고, 붙잡은 선수는 정한 연수(나이 상한까지)로 남거나
//      제한적 FA가 아니면 남을 마음만큼만 남는다 (붙잡은 선수 가운데 남은 비율이 정할 때 보인 어림의 평균과 ±0.15). 정하지 않은 선수는 프런트가 정한다
//   4) FA 시장의 규칙: 요구의 60% 아래, 빈자리 넘게, 캡 여유 + 중간 규모 예외를 넘는 큰 제안은 받지 않는다. 낸 제안은 거둘 수 있고, 시장이 끝나면 닫힌다
//   5) 시장에서 낸 제안: 영입한 선수는 제안한 그대로의 연봉·연수로 계약하고, 놓친 선수는 우리 구단에 없다.
//      요구의 1.2배로 부르면 요구 연봉보다, 요구 연봉이면 0.8배보다 잘 온다. 화면이 보이는 데려올 가능성의 어림(marketOdds)은 실제로 온 비율과 평균 ±0.15
//   6) 시장에서 저장했다 다시 열어도(JSON) 같은 결정이면 같은 세계다 (멈춘 때의 난수 상태를 커리어에 둔다)
//   7) 욕심 많은 감독(계약이 끝나는 선수를 모두 붙잡고, 시장에서 낼 수 있는 가장 좋은 선수들에게 요구의 1.1배)도 리그를 휩쓸지 않는다:
//      프런트에 맡긴 같은 구단과 다섯 시즌을 견주어, 개막 로스터 전력이 해마다 1위이거나 평균 60승을 넘지 않는다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createHash } from 'node:crypto';
import {
  budgetOf, closeMarket, createNbaCareer, expiring, leaveChance, marketOdds, marketOffer, marketReady, marketRoom, playDay, restrictedFa, setResign, teamStrength, userManager,
  type LeagueContext,
} from '../../src/game/nba/league.ts';
import { askOf, marketValue, maxYears, PAY, payroll } from '../../src/game/nba/contracts.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import type { NbaCareer } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 2) => x.toFixed(d);
const SEED = Number(process.argv[2] ?? 1);
const t0 = Date.now();
const hashOf = (c: NbaCareer) => createHash('md5').update(JSON.stringify({ history: c.history, teams: c.teams, fa: c.freeAgents, retired: c.retired })).digest('hex');
const ctxOf = (c: NbaCareer): LeagueContext => ({ managers: { [c.userTeamId!]: userManager } });
function day(c: NbaCareer) {
  if (c.event) resolveEvent(c, safeChoice(c.event.key));
  return playDay(c, ctxOf(c));
}
// FA 시장에서 멈출 때까지. 플레이오프의 첫날에 onPlayoffs (재계약을 정한다)
function toMarket(c: NbaCareer, onPlayoffs?: () => void) {
  const year = c.season;
  let asked = false;
  while (c.phase !== 'market' && c.season === year && !c.finished) {
    if (!asked && c.phase === 'playoffs') { asked = true; onPlayoffs?.(); }
    day(c);
  }
  return c.phase === 'market';
}
const where = (c: NbaCareer, id: string) => Object.values(c.teams).find((t) => t.players.some((p) => p.id === id) || t.stash.some((p) => p.id === id))?.id ?? null;
const rankOf = (c: NbaCareer, id: string) => Object.values(c.teams).map((t) => ({ id: t.id, s: teamStrength(t) })).sort((a, b) => b.s - a.s).findIndex((x) => x.id === id) + 1;

// ---------- 1) AI끼리만 도는 리그 ----------
{
  const c = createNbaCareer({ seed: SEED, userTeamId: null }, {});
  let market = false;
  for (let i = 0; i < 2000 && c.season < 1986; i++) { playDay(c, {}); if (c.phase === 'market') market = true; }
  check(!market && !c.market && !c.resign, `AI끼리의 리그는 FA 시장에서 멈추지 않는다 (${c.season}년까지)`);
}

// ---------- 2) 손을 놓은 감독 ----------
{
  const c = createNbaCareer({ seed: SEED, userTeamId: 'BOS' }, { managers: { BOS: userManager } });
  const reached = toMarket(c);
  const season = c.season;
  check(reached && c.market?.season === season + 1 && !c.market.done && c.history.at(-1)?.draft != null, `드래프트가 끝나면 FA 시장에서 멈춘다 (${season + 1} 시장, 시즌은 아직 ${season})`);
  day(c);
  check(c.phase === 'regular' && c.season === season + 1 && !!c.market?.done && !!c.market.delegate, '그냥 넘기면 프런트에 맡기고 새 시즌이 열린다');
  check(marketOffer(c, c.freeAgents[0]?.id ?? '', PAY.min, 1) === 'closed', '시장이 끝나면 제안을 받지 않는다');
}

// ---------- 3)·4)·5) 재계약과 시장 ----------
interface Plan { id: string; kind: 'keep' | 'go' | 'front'; stay: number | null }
interface Made { id: string; mult: number; salary: number; years: number; chance: number }
const MULTS = [1, 1.2, 0.8];
const stats = { goN: 0, goOk: 0, keepN: 0, keepOk: 0, yearsN: 0, yearsOk: 0, frontN: 0, frontOk: 0, budget: 0, exactN: 0, exactOk: 0, missN: 0, missOk: 0, payOk: 0, payN: 0 };
const kept: { stay: number; stayed: boolean }[] = [];
const tried = new Map<number, { n: number; got: number }>(MULTS.map((m) => [m, { n: 0, got: 0 }]));
const odds: { guess: number; got: number }[] = [];

// 플레이오프 첫날: 계약이 끝나는 선수를 차례로 붙잡는다(5년)/놓아준다/붙잡는다/프런트에 맡긴다
function decide(c: NbaCareer): Plan[] {
  const team = c.teams[c.userTeamId!];
  const next = c.season + 1;
  return expiring(c).map((p, i) => {
    const kind = (['keep', 'go', 'keep', 'front'] as const)[i % 4];
    if (kind !== 'front' && !setResign(c, p.id, kind === 'keep', 5)) check(false, `재계약을 정해 두지 못했다: ${p.name}`);
    return { id: p.id, kind, stay: restrictedFa(p, next) ? null : 1 - leaveChance(team, c.standings[team.id], p, next) };
  });
}
function judgeResign(c: NbaCareer, plans: Plan[]) {
  const moves = c.offseason?.moves ?? [];
  for (const pl of plans) {
    const m = moves.find((x) => x.id === pl.id && (x.kind === 'resign' || x.kind === 'leave' || x.kind === 'retire'));
    if (!m || m.kind === 'retire') continue; // 계약을 정하기 전에 은퇴했다
    if (pl.kind === 'go') { stats.goN++; if (m.kind === 'leave' && m.reason === 'team') stats.goOk++; continue; }
    if (pl.kind === 'front') { stats.frontN++; if (m.kind === 'resign' || (m.kind === 'leave' && m.reason !== 'budget')) stats.frontOk++; continue; }
    stats.keepN++;
    if (m.kind === 'leave' && m.reason === 'budget') { stats.budget++; stats.keepOk++; continue; }
    if (m.kind === 'resign') { stats.keepOk++; stats.yearsN++; if (m.contract?.years === Math.min(5, maxYears(m.age))) stats.yearsOk++; }
    else if (m.kind === 'leave' && m.reason === 'player' && pl.stay != null) stats.keepOk++;
    if (pl.stay != null) kept.push({ stay: pl.stay, stayed: m.kind === 'resign' });
  }
}
// 낼 수 있는 가장 좋은 선수 셋에게, 시즌마다 돌아가며 요구의 1배, 1.2배, 0.8배로
function shop(c: NbaCareer, turn: number, count = 3) {
  const made: Made[] = [];
  let k = turn;
  for (const p of marketReady(c).sort((a, b) => marketValue(b) - marketValue(a))) {
    if (made.length >= count) break;
    const mult = MULTS[k % MULTS.length];
    if (marketOffer(c, p.id, Math.max(PAY.min, askOf(p) * mult), Math.min(3, maxYears(p.age))) != null) continue;
    const o = c.market!.offers.find((x) => x.id === p.id)!;
    made.push({ id: p.id, mult, salary: o.salary, years: o.years, chance: marketOdds(c, p, o.salary).chance });
    k++;
  }
  return made;
}
function judgeMarket(c: NbaCareer, made: Made[]) {
  const me = c.userTeamId!;
  const moves = c.offseason?.moves ?? [];
  for (const o of made) {
    const sign = moves.find((x) => x.kind === 'sign' && x.id === o.id);
    const t = tried.get(o.mult)!;
    t.n++;
    odds.push({ guess: o.chance, got: sign?.to === me ? 1 : 0 });
    if (sign?.to === me) {
      t.got++; stats.exactN++;
      if (sign.contract && Math.abs(sign.contract.salary - o.salary) < 1e-9 && sign.contract.years === o.years) stats.exactOk++;
    } else { stats.missN++; if (where(c, o.id) !== me) stats.missOk++; }
  }
}
// 시장의 규칙을 하나씩 시험하고 낸 제안을 모두 거둔다
function rules(c: NbaCareer) {
  const pool = marketReady(c).sort((a, b) => marketValue(b) - marketValue(a));
  const r = marketRoom(c);
  // 제안은 최저 연봉 아래로 내려가지 않으므로(올려 받는다) 요구의 절반이 최저 연봉보다 큰 선수로 시험한다
  const dear = pool.find((p) => askOf(p) * 0.5 > PAY.min) ?? pool[0];
  check(marketOffer(c, dear.id, askOf(dear) * 0.5, 1) === 'low', `요구의 60% 아래는 받지 않는다 (${dear.name}: 요구 ${askOf(dear).toFixed(3)}의 절반)`);
  const big = r.room + 0.01;
  const target = pool.find((p) => askOf(p) * 0.6 <= big);
  if (big <= PAY.max && target) {
    const why = marketOffer(c, target.id, big, 1);
    check(why === 'room' || why === 'budget', `캡 여유 + 예외(${fx(r.room, 3)})를 넘는 큰 제안은 받지 않는다 (${why})`);
  }
  let n = 0, last: string | null = null;
  for (const p of pool.filter((x) => askOf(x) * 0.6 <= PAY.min)) { last = marketOffer(c, p.id, PAY.min, 1); if (last) break; n++; }
  check(n === r.spots && last === 'spots', `최저 연봉 제안은 빈자리(${r.spots})만큼 낸다 (${n}건, 그다음 ${last})`);
  for (const o of [...c.market!.offers]) marketOffer(c, o.id, null);
  check(c.market!.offers.length === 0, '낸 제안을 거둘 수 있다');
}

for (const [seed, team] of [[SEED, 'LAL'], [SEED + 1, 'IND']] as [number, string][]) {
  const c = createNbaCareer({ seed, userTeamId: team }, { managers: { [team]: userManager } });
  for (let s = 0; s < 8 && !c.finished; s++) {
    let plans: Plan[] = [];
    if (!toMarket(c, () => { plans = decide(c); })) { check(false, `${team} ${c.season}: FA 시장에서 멈추지 않았다`); break; }
    judgeResign(c, plans);
    if (s === 0) rules(c);
    const made = shop(c, s);
    closeMarket(c, ctxOf(c), false);
    judgeMarket(c, made);
    const t = c.teams[team];
    stats.payN++;
    if (payroll(t) <= budgetOf(t) + 0.05) stats.payOk++;
  }
}
check(stats.goN > 0 && stats.goOk === stats.goN, `놓아준 선수는 '구단이 붙잡지 않았다'로 떠난다 (${stats.goOk}/${stats.goN})`);
check(stats.keepN > 0 && stats.keepOk === stats.keepN, `붙잡은 선수는 남거나, 떠나면 선수가 고른 것(제한적 FA가 아닐 때)이거나 구단주의 총액 때문이다 (${stats.keepOk}/${stats.keepN}, 총액 ${stats.budget})`);
check(stats.yearsN > 0 && stats.yearsOk === stats.yearsN, `붙잡은 선수의 연수는 정한 대로(나이 상한까지) (${stats.yearsOk}/${stats.yearsN})`);
check(stats.frontN > 0 && stats.frontOk === stats.frontN, `정하지 않은 선수는 프런트가 정한다 (${stats.frontOk}/${stats.frontN})`);
const stayGuess = mean(kept.map((x) => x.stay)), stayed = mean(kept.map((x) => (x.stayed ? 1 : 0)));
check(kept.length < 8 || Math.abs(stayGuess - stayed) <= 0.15, `제한적 FA가 아닌 붙잡은 선수 ${kept.length}명: 남은 비율 ${fx(stayed)}, 정할 때 보인 남을 마음 ${fx(stayGuess)}`);
check(stats.exactN > 0 && stats.exactOk === stats.exactN, `영입한 선수는 제안한 연봉·연수 그대로 계약한다 (${stats.exactOk}/${stats.exactN})`);
check(stats.missOk === stats.missN, `놓친 선수는 우리 구단에 없다 (${stats.missOk}/${stats.missN})`);
check(stats.payOk === stats.payN, `시장이 끝난 뒤 연봉 총액이 구단주가 허락하는 선 근처다 (${stats.payOk}/${stats.payN})`);
const rate = (m: number) => { const t = tried.get(m)!; return t.n ? t.got / t.n : 0; };
console.log(`     제안의 결과: ${MULTS.map((m) => `요구의 ${m}배 ${tried.get(m)!.got}/${tried.get(m)!.n} (${fx(rate(m))})`).join(' · ')}`);
check(rate(1.2) >= rate(1) && rate(1) >= rate(0.8), '더 넉넉히 부르면 더 잘 온다');
const guess = mean(odds.map((x) => x.guess)), got = mean(odds.map((x) => x.got));
check(Math.abs(guess - got) <= 0.15, `데려올 가능성의 어림 평균 ${fx(guess)}, 실제로 온 비율 ${fx(got)} (제안 ${odds.length}건)`);

// ---------- 6) 시장에서 저장했다 다시 열기 ----------
{
  const c = createNbaCareer({ seed: SEED + 2, userTeamId: 'DAL' }, { managers: { DAL: userManager } });
  toMarket(c);
  const copy = JSON.parse(JSON.stringify(c)) as NbaCareer;
  shop(c, 0); shop(copy, 0);
  closeMarket(c, ctxOf(c), false); closeMarket(copy, ctxOf(copy), false);
  check(hashOf(c) === hashOf(copy), '시장을 마친 세계가 같다');
  toMarket(c); toMarket(copy);
  check(hashOf(c) === hashOf(copy) && c.season === copy.season, `다음 시장까지도 같다 (${c.season})`);
}

// ---------- 7) 욕심 많은 감독과 프런트 ----------
{
  const team = 'GSW';
  const greedy = createNbaCareer({ seed: SEED + 3, userTeamId: team }, { managers: { [team]: userManager } });
  const front = createNbaCareer({ seed: SEED + 3, userTeamId: team }, { managers: { [team]: userManager } });
  const rows: { season: number; g: [number, number]; f: [number, number] }[] = [];
  for (let s = 0; s < 5; s++) {
    const season = greedy.season;
    toMarket(greedy, () => { for (const p of expiring(greedy)) setResign(greedy, p.id, true, 5); });
    let got = 0;
    for (const p of marketReady(greedy).sort((a, b) => marketValue(b) - marketValue(a))) {
      if (marketOffer(greedy, p.id, Math.max(PAY.min, askOf(p) * 1.1), maxYears(p.age)) == null) got++;
      if (got >= marketRoom(greedy).spots) break;
    }
    closeMarket(greedy, ctxOf(greedy), false);
    toMarket(front); day(front);
    const wins = (c: NbaCareer) => c.history.find((h) => h.season === season)!.standings.find((x) => x.teamId === team)!.wins;
    rows.push({ season: greedy.season, g: [wins(greedy), rankOf(greedy, team)], f: [wins(front), rankOf(front, team)] });
  }
  for (const r of rows) console.log(`     ${r.season - 1}: 승 욕심 ${r.g[0]} / 프런트 ${r.f[0]} · ${r.season} 개막 전력 순위 욕심 ${r.g[1]} / 프런트 ${r.f[1]}`);
  const later = rows.slice(1);
  check(later.some((r) => r.g[1] > 1) && mean(later.map((r) => r.g[0])) <= 60, `욕심 많은 감독도 리그를 휩쓸지 않는다 (둘째 해부터 평균 ${fx(mean(later.map((r) => r.g[0])), 1)}승, 프런트 ${fx(mean(later.map((r) => r.f[0])), 1)}승)`);
}

console.log(`${failed ? `FAIL ${failed}` : 'all ok'} · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exit(failed ? 1 : 0);
