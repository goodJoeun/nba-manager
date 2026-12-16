// 사용법: node scripts/check/nba-trade-check.ts [시드, 기본 1]
// 트레이드(docs/NBA_PLAN.md 10.2절, src/game/nba/trade.ts)가 악용되지 않는지 본다. 4단계의 '끝났다고 보는 기준'은 10.2절의 두 확인이다:
//   A) AI끼리 10시즌을 돌려 한 구단에 스타가 몰리지 않는다 (트레이드가 없는 같은 시드의 세계와 견준다)
//   B) 사용자 대신 '탐욕스러운 봇'(올해만 보고 모든 창에서 모든 구단과 거래를 찾는다)을 넣어 3시즌 안에 무적이 되지 않는다
// 그 밖에 흔한 악용을 하나씩 제안해 AI가 받지 않는지 본다:
//   1) 나쁜 선수 여럿으로 좋은 선수 하나 (곧 클 젊은 벤치는 빼고)  2) 2라운드 지명권 여러 장으로 한창때의 스타  3) 미래 1라운드 지명권 (잇단 두 해는 스테피언 규칙, 강팀의 지명권)
//   4) 시즌을 접은 부상 선수 떠넘기기 (트레이드 마감)  5) 연봉 맞추기와 최저 연봉 총액  6) 같은 창에서 받은 선수 되팔기
//   '한창때의 스타'는 그 구단에서 종합이 가장 높은 28세 이하 선수 가운데 리그 20위 안인 선수다. 늙은 스타나 리그 40위쯤의 주전은 재건하는 구단이 지명권에 파는 것이 실제로도 흔해서 뺀다
//   7) 지명권 쓸어 담기 봇: 선수를 모두 지명권으로 바꾸려는 봇이 AI에게서 값보다 싸게 지명권을 얻지 못한다 (거래 때의 중립의 눈으로 잰다)
//   8) 지명권 주인 표: 트레이드된 1라운드 지명권은 드래프트에서 새 주인이 쓰고, 쓴 지명권은 표에서 지워진다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { aiManager, createNbaCareer, playDay, simulateSeason, teamStrength, type LeagueContext, type Manager } from '../../src/game/nba/league.ts';
import { OUTLOOK, payroll, salaryFits, starValue } from '../../src/game/nba/contracts.ts';
import { aiTradeView, accepts, judge, legal, makeMarket, picksOf, teamMode, TRADE, type Deal, type TradeView } from '../../src/game/nba/trade.ts';
import { parsePick } from '../../src/game/nba/draft.ts';
import { franchisesIn } from '../../data-real/franchises.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import type { NbaCareer, NbaPlayer, NbaTeam, TradeRecord } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 1) => x.toFixed(d);
const SEED = Number(process.argv[2] ?? 1);
const total = (w: { now: number; later: number }) => w.now + w.later;

// ---------- 정적인 악용 제안 (1984-85 개막) ----------

const c = createNbaCareer({ seed: SEED, lastSeason: 2026 });
const market = makeMarket(c, 'offseason');
const viewOf = (t: NbaTeam) => aiTradeView(market, teamMode(c, t));
const others = (u: NbaTeam) => Object.values(c.teams).filter((t) => t !== u);
const bestOf = (t: NbaTeam, v: TradeView) => t.players.reduce((b, p) => (total(v.player(p)) > total(v.player(b)) ? p : b));
// 한창때의 스타: 28세 이하이고 종합이 리그 20위 안인 선수 (1984년이면 82 이상). 종합 76은 리그 40위쯤의 주전이라, 지명권 두 장에 내주는 구단이 있을 만하다
const starLine = Object.values(c.teams).flatMap((t) => t.players.map(ovrOf)).sort((a, b) => b - a)[19];
const primeStar = (t: NbaTeam) => [...t.players].filter((p) => p.age <= 28 && ovrOf(p) >= starLine).sort((a, b) => ovrOf(b) - ovrOf(a))[0];
const bench = (t: NbaTeam) => [...t.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(6); // 7번째부터
const deal = (a: NbaTeam, b: NbaTeam, give: NbaPlayer[], get: NbaPlayer[], givePicks: string[] = [], getPicks: string[] = []): Deal => ({ teams: [a, b], players: [give, get], picks: [givePicks, getPicks] });

for (const uid of ['GSW', 'BOS']) {
  const u = c.teams[uid];
  // 1) 나쁜 선수 여럿 (벤치의 가장 나은 2~4명)으로 상대의 가장 값진 선수.
  //    상대의 가장 값진 선수가 내 벤치의 누구보다 종합이 4 이상 높을 때만 (약팀의 에이스가 강팀의 일곱 번째 선수와 비슷하면 맞바꿀 만하다).
  //    전성기 나이 전이고 실제 전성기가 그 선수의 종합 이상인 벤치는 뺀다: 구단들이 경력만큼 알아보는 곧 클 선수라 나쁜 선수가 아니다
  //    (1984년 보스턴의 25세 72·전성기 80인 벤치를 재건하는 구단이 31세 78인 에이스와 바꾸는 것은 맞는 거래다)
  let tried = 0, took = 0, worst = 0;
  for (const t of others(u)) {
    const v = viewOf(t);
    const star = bestOf(t, v);
    if (ovrOf(star) < Math.max(...bench(u).map(ovrOf)) + 4) continue;
    const pool = bench(u).filter((p) => p.age >= OUTLOOK.peakAge || p.curve.peak < ovrOf(star)).sort((a, b) => total(v.player(b)) - total(v.player(a)));
    for (let k = 2; k <= Math.min(4, pool.length); k++) {
      const j = judge(c, deal(u, t, pool.slice(0, k), [star]), 1, v);
      tried++;
      if (accepts(j)) took++;
      worst = Math.max(worst, j.received / Math.max(0.01, j.given));
    }
  }
  check(took === 0, `${uid}: 벤치 선수 2~4명으로 상대의 가장 값진 선수를 달라는 제안 ${tried}건을 AI가 모두 거절한다 (받은 건 ${took}, 받는 가치/주는 가치 최대 ${fx(worst, 2)})`);

  // 2) 2라운드 지명권 세 장 + 벤치 두 명으로 한창때의 스타
  const seconds = picksOf(c, u.id).filter((k) => parsePick(k).round === 2).slice(0, 3);
  took = 0; worst = 0; tried = 0;
  for (const t of others(u)) {
    const star = primeStar(t);
    if (!star) continue;
    const v = viewOf(t);
    const j = judge(c, deal(u, t, bench(u).slice(0, 2), [star], seconds), 1, v);
    tried++;
    if (accepts(j)) took++;
    worst = Math.max(worst, j.received / Math.max(0.01, j.given));
  }
  check(took === 0, `${uid}: 2라운드 지명권 ${seconds.length}장 + 벤치 두 명으로 한창때의 스타를 달라는 제안 ${tried}건을 모두 거절한다 (받은 구단 ${took}, 비율 최대 ${fx(worst, 2)})`);

  // 3) 미래 1라운드 지명권: 잇단 두 해는 규칙으로 막히고, 한 해 건너 두 장 + 벤치 두 명으로는 스타를 얻지 못한다
  const firsts = picksOf(c, u.id).filter((k) => parsePick(k).round === 1 && parsePick(k).from === u.id).sort();
  const t0 = others(u)[0];
  const why = legal(c, deal(u, t0, [], [bestOf(t0, viewOf(t0))], [firsts[0], firsts[1]]));
  check(why === '스테피언 규칙' || why === '연봉 맞추기', `${uid}: 잇단 두 해(${firsts[0]}, ${firsts[1]})의 1라운드 지명권을 함께 보낼 수 없다 (${why})`);
  // 약팀(GSW)의 1라운드 지명권은 실제로 값지다: 한창때의 스타를 얻을 만큼은 아니어도 받는 구단이 있을 수 있어, 강팀(BOS)만 모두 거절을 본다
  took = 0; worst = 0; tried = 0;
  for (const t of others(u)) {
    const star = primeStar(t);
    if (!star) continue;
    const v = viewOf(t);
    const j = judge(c, deal(u, t, bench(u).slice(0, 2), [star], [firsts[0], firsts[2]]), 1, v);
    tried++;
    if (accepts(j)) took++;
    worst = Math.max(worst, j.received / Math.max(0.01, j.given));
  }
  if (uid === 'BOS') check(took === 0, `${uid}: 한 해 건너 1라운드 지명권 두 장 + 벤치 두 명으로 한창때의 스타를 달라는 제안 ${tried}건을 모두 거절한다 (받은 구단 ${took}, 비율 최대 ${fx(worst, 2)})`);
  else console.log(`  ${uid}: 한 해 건너 1라운드 지명권 두 장 + 벤치 두 명으로 한창때의 스타: ${tried}건 가운데 ${took}건을 받는다 (비율 최대 ${fx(worst, 2)})`);
}

// 5) 연봉 맞추기
check(!salaryFits(1.05, 0.02, 0.2) && salaryFits(0.7, 0.02, 0.2) && salaryFits(1.1, 0.16, 0.2) && !salaryFits(1.1, 0.1, 0.2),
  '연봉 맞추기: 캡을 넘는 구단은 보낸 연봉의 125% + 캡의 1%까지만 받는다 (캡 아래로 끝나면 얼마든)');
{
  // 연봉이 가장 많은 구단에 그 구단의 최저 연봉 선수를 받고 상대의 고액 연봉자 셋을 보내 본다
  const rich = Object.values(c.teams).sort((a, b) => payroll(b) - payroll(a))[0];
  const cheap = [...rich.players].sort((a, b) => a.contract.salary - b.contract.salary)[0];
  const donor = Object.values(c.teams).filter((t) => t !== rich).sort((a, b) => payroll(b) - payroll(a))[0];
  const big = [...donor.players].sort((a, b) => b.contract.salary - a.contract.salary).slice(0, 3);
  const after = payroll(rich) - cheap.contract.salary + big.reduce((s, p) => s + p.contract.salary, 0);
  const why = legal(c, deal(rich, donor, [cheap], big));
  check(after <= 1 || why === '연봉 맞추기' || why === '로스터 한도', `연봉 맞추기: ${rich.id}(캡의 ${fx(payroll(rich), 2)})가 ${big.length}명(${fx(big.reduce((s, p) => s + p.contract.salary, 0), 2)})을 받고 ${fx(cheap.contract.salary, 3)}만 보내면 (${fx(after, 2)}) 막힌다: ${why}`);
  // 최저 연봉 총액: 연봉이 가장 적은 구단이 연봉이 가장 많은 선수 둘을 보내고 상대의 최저 연봉 선수 하나를 받아 연봉을 비우려 하면
  const poor = Object.values(c.teams).sort((a, b) => payroll(a) - payroll(b))[0];
  const dump = [...poor.players].sort((a, b) => b.contract.salary - a.contract.salary).slice(0, 2);
  const taker = Object.values(c.teams).filter((t) => t !== poor).sort((a, b) => payroll(a) - payroll(b))[0];
  const min = [...taker.players].sort((a, b) => a.contract.salary - b.contract.salary)[0];
  const left = payroll(poor) - dump.reduce((s, p) => s + p.contract.salary, 0) + min.contract.salary;
  const whyFloor = legal(c, deal(poor, taker, dump, [min]));
  check(left >= TRADE.floor || whyFloor === '최저 연봉 총액', `최저 연봉 총액: ${poor.id}(캡의 ${fx(payroll(poor), 2)})가 연봉을 덜어 캡의 ${fx(left, 2)}배가 되는 트레이드는 막힌다 (${TRADE.floor} 아래): ${whyFloor}`);
}

// 6) 같은 창에서 받은 선수는 다시 보낼 수 없다
{
  const u = c.teams.GSW, t = c.teams.DET;
  const p = bench(u)[0];
  check(legal(c, deal(u, t, [p], [bench(t)[0]]), { blocked: new Set([p.id]) }) !== null, '이번 창에 받은 선수(blocked)는 보낼 수 없다');
}

// 4) 시즌을 접은 부상 선수를 마감에 떠넘기기: 우승권 AI는 받지 않는다
{
  const w = createNbaCareer({ seed: SEED, lastSeason: 2026 });
  const last = w.schedule.reduce((m, f) => Math.max(m, f.day), 0);
  while (w.dayIndex < Math.round(last * TRADE.windowAt.deadline) - 1) playDay(w);
  let tried = 0, took = 0, tookContend = 0;
  for (const u of Object.values(w.teams)) {
    const x = [...u.players].sort((a, b) => ovrOf(b) - ovrOf(a))[0];
    const keep = x.injuredDays;
    x.injuredDays = 200;
    const mk = makeMarket(w, 'deadline'); // 시장은 선수의 값을 기억하므로 다친 뒤에 새로 연다
    for (const t of Object.values(w.teams)) {
      if (t === u) continue;
      const mode = teamMode(w, t);
      const v = aiTradeView(mk, mode);
      // 받는 구단의 눈으로 앞날의 값이 부상 선수와 같거나 나은 건강한 선수 (종합·나이 ±2): 앞날은 같고 올해는 뛰니, 바꾸면 올해만 잃는다.
      // (종합이 같아도 1순위 출신은 14순위 출신보다 더 큰다고 보므로, 앞날의 값이 더 큰 부상 선수를 받는 것은 옳을 수 있어 넣지 않는다)
      const target = [...t.players].filter((p) => !p.injuredDays && Math.abs(p.age - x.age) <= 2 && Math.abs(ovrOf(p) - ovrOf(x)) <= 2 && v.player(p).later >= v.player(x).later)[0];
      if (!target) continue;
      tried++;
      if (accepts(judge(w, deal(u, t, [x], [target]), 1, v))) { took++; if (mode === 'contend') tookContend++; }
    }
    x.injuredDays = keep;
  }
  check(tried >= 5 && tookContend === 0 && took <= tried * 0.1, `마감: 시즌을 접은 부상 선수를 앞날의 값이 같거나 나은 건강한 선수와 바꾸자는 제안 ${tried}건 가운데 우승권 AI는 하나도 받지 않고, 모두 합쳐 10% 아래만 받는다 (받은 ${took}건, 우승권 ${tookContend}건)`);
}

// ---------- 무인 시즌 ----------

const top = (w: NbaCareer, n: number) => Object.values(w.teams).flatMap((t) => t.players.map((p) => ({ p, t: t.id }))).sort((a, b) => ovrOf(b.p) - ovrOf(a.p)).slice(0, n);
const maxShare = (w: NbaCareer, n: number) => { const m = new Map<string, number>(); for (const x of top(w, n)) m.set(x.t, (m.get(x.t) ?? 0) + 1); return Math.max(...m.values()); };
const zOf = (w: NbaCareer, id: string) => { const s = Object.values(w.teams).map((t) => teamStrength(t)); const m = mean(s); const sd = Math.sqrt(mean(s.map((x) => (x - m) ** 2))); return (teamStrength(w.teams[id]) - m) / sd; };
const quiet: Manager = { ...aiManager, shop: () => 0 };

function runWorld(seasons: number, ctx: LeagueContext, watch?: string) {
  const w = createNbaCareer({ seed: SEED, lastSeason: 2026 }, ctx);
  const out = { best: [] as number[], worst: [] as number[], top10: [] as number[], top20: [] as number[], strongZ: [] as number[], wins: [] as number[], titles: 0, z: [] as number[], zEnd: [] as number[], w };
  for (let i = 0; i < seasons; i++) {
    out.top10.push(maxShare(w, 10)); out.top20.push(maxShare(w, 20));
    out.strongZ.push(Math.max(...Object.keys(w.teams).map((id) => zOf(w, id))));
    if (watch) out.z.push(zOf(w, watch));
    // 정규 시즌 끝(마감 트레이드 뒤)의 전력도 본다: 봇은 마감에 올해의 스타를 사 모아 플레이오프를 치른다
    while (w.phase === 'regular') playDay(w, ctx);
    if (watch) out.zEnd.push(zOf(w, watch));
    simulateSeason(w, ctx);
    const h = w.history.at(-1)!;
    const ws = h.standings.map((s) => s.wins);
    out.best.push(Math.max(...ws)); out.worst.push(Math.min(...ws));
    if (watch) { out.wins.push(h.standings.find((s) => s.teamId === watch)!.wins); if (h.champion === watch) out.titles++; }
  }
  return out;
}

// A) AI끼리 10시즌: 트레이드가 있는 세계와 없는 세계
{
  const t0 = Date.now();
  const on = runWorld(10, {});
  const off = runWorld(10, { managers: Object.fromEntries(franchisesIn(1993).map((f) => [f.id, quiet])) });
  const w = on.w;
  const trades = w.trades ?? [];
  const perSeason = [...new Set(trades.map((r) => r.season))].map((s) => trades.filter((r) => r.season === s).length);
  console.log(`  (AI 10시즌 두 세계 ${fx((Date.now() - t0) / 1000, 0)}초) 트레이드 ${trades.length}건, 시즌당 ${perSeason.join(' ')}`);
  check(mean(perSeason) >= 6 && mean(perSeason) <= 30, `트레이드가 시즌당 ${fx(mean(perSeason))}건 (6~30)`);
  check(Math.max(...on.top10) <= Math.max(...off.top10) + 1 && mean(on.top10) <= mean(off.top10) + 0.5,
    `스타 쏠림: 상위 10명 가운데 한 구단이 가진 수 최대 ${Math.max(...on.top10)}·평균 ${fx(mean(on.top10))} (트레이드 없는 세계 ${Math.max(...off.top10)}·${fx(mean(off.top10))})`);
  check(Math.max(...on.top20) <= Math.max(...off.top20) + 1, `스타 쏠림: 상위 20명 가운데 한 구단이 가진 수 최대 ${Math.max(...on.top20)} (트레이드 없는 세계 ${Math.max(...off.top20)})`);
  // 최다승 팀은 리그 확인과 같은 범위로 본다 (평균 68승 이하, 한 시즌 74승 이하). 같은 시드라도 트레이드로 성적이 갈리면 드래프트 순서와
  // 누가 누구를 뽑는지가 달라져, 두 세계의 최다승 팀 평균이 ±2.5승쯤 흔들린다 (2026-12-10, 시드 18개: 트레이드가 있는 세계가 평균 +0.2승,
  // 시드마다 -3.4~+4.4승. 시드 3은 트레이드가 있는 세계에서 GSW가 종합 95·92인 스타 둘을 뽑아 65.5승). 트레이드가 별을 모으는지는 위의 쏠림과 아래의 전력으로 견준다
  check(mean(on.best) <= 68 && Math.max(...on.best) <= 74, `최다승 팀 평균 ${fx(mean(on.best))}승 (68 이하)·최고 ${Math.max(...on.best)}승 (74 이하) (트레이드 없는 세계 ${fx(mean(off.best))}·${Math.max(...off.best)})`);
  check(mean(on.strongZ) <= mean(off.strongZ) + 0.4, `가장 강한 구단의 전력 (리그 표준편차 단위) 평균 ${fx(mean(on.strongZ), 2)} (트레이드 없는 세계 ${fx(mean(off.strongZ), 2)})`);
  check(mean(on.worst) >= mean(off.worst) - 4, `최하위 팀 평균 ${fx(mean(on.worst))}승 (트레이드 없는 세계 ${fx(mean(off.worst))})`);
  // 같은 창에서 한 선수가 두 번 옮겨지지 않는다
  const seen = new Set<string>();
  let twice = 0;
  for (const r of trades) for (const id of [...r.players[0], ...r.players[1]]) { const k = `${r.season}-${r.window}-${id}`; if (seen.has(k)) twice++; seen.add(k); }
  check(twice === 0, `한 창에서 두 번 트레이드된 선수 ${twice}명`);
  // 8) 지명권 주인 표: 트레이드 기록을 차례로 따라간 마지막 주인이 그해 드래프트 1라운드에서 그 자리를 쓴다
  const owner = new Map<string, string>();
  for (const r of trades) r.picks.forEach((ks, i) => ks.forEach((k) => owner.set(k, r.teams[1 - i])));
  let used = 0, wrong = 0;
  for (const h of w.history) for (const d of h.draft ?? []) {
    const from = d.from ?? d.teamId;
    const expected = owner.get(`${h.season + 1}-1-${from}`) ?? from;
    if (expected !== from) used++;
    if (d.teamId !== expected) wrong++;
  }
  check(used > 0 && wrong === 0, `트레이드된 1라운드 지명권 ${used}장이 드래프트에서 새 주인에게 간다 (어긋남 ${wrong})`);
  check(Object.keys(w.pickOwners ?? {}).every((k) => parsePick(k).year > w.season), `쓴 지명권은 주인 표에서 지워진다 (남은 ${Object.keys(w.pickOwners ?? {}).length}장 모두 ${w.season + 1}년 이후)`);
}

// B) 탐욕스러운 봇: 올해의 종합만 보고(앞날·지명권은 0), 창마다 모든 구단과 거래를 찾고, 들어온 제안도 올해만 보고 받는다
const greedy = (): Manager => ({
  ...aiManager,
  mode: () => 'contend',
  tradeView: () => ({ mode: 'contend', player: (p) => ({ now: starValue(ovrOf(p)) * (p.injuredDays > 30 ? 0.2 : 1), later: 0 }), pick: () => 0 }),
  shop: (w) => Object.keys(w.teams).length - 1,
  taxLimit: () => null,
});
for (const id of ['GSW', 'DAL', 'PHI']) {
  const t0 = Date.now();
  const base = runWorld(3, { managers: { [id]: quiet } }, id);
  const bot = runWorld(3, { managers: { [id]: greedy() } }, id);
  const n = (bot.w.trades ?? []).filter((r) => r.teams.includes(id)).length;
  console.log(`  (${id} ${fx((Date.now() - t0) / 1000, 0)}초) 봇 트레이드 ${n}건 · 승 ${bot.wins.join(' ')} (트레이드 안 함 ${base.wins.join(' ')}) · 전력 z 개막 ${bot.z.map((x) => fx(x, 1)).join(' ')} (${base.z.map((x) => fx(x, 1)).join(' ')}) · 정규 시즌 끝 ${bot.zEnd.map((x) => fx(x, 1)).join(' ')} (${base.zEnd.map((x) => fx(x, 1)).join(' ')}) · 우승 ${bot.titles} (${base.titles})`);
  // 무적인지는 승수와 전력으로 본다. 3시즌의 우승 수는 운에 크게 흔들려 기준으로 삼지 않는다: PHI 봇의 3시즌 우승 합이 시드 18개에서
  // 휴식 규칙(league.ts REST) 전 6번·뒤 9번이고, 시드 3은 정규 시즌 끝 전력이 리그 1~2위인 채로 3연속 우승했다
  const zMax = Math.max(...bot.z, ...bot.zEnd);
  check(Math.max(...bot.wins) <= 68 && zMax <= 3, `탐욕스러운 봇(${id})이 3시즌 안에 무적이 되지 않는다: 최고 ${Math.max(...bot.wins)}승 (68 이하), 전력 z 최고 ${fx(zMax, 1)} (개막과 정규 시즌 끝, 3 이하) · 우승 ${bot.titles}번`);
}

// 7) 지명권 쓸어 담기 봇: 선수는 AI 재건의 눈의 절반으로, 지명권은 두 배로 본다. 거래 때의 중립(중간)의 눈으로 잰 손익이 크게 남지 않아야 한다.
//    거래마다 그 창이 열릴 때(거래 전)의 시장을 중립의 눈으로 읽어 곧바로 잰다. 3시즌 뒤의 값으로 재면 그 사이 받은 젊은 선수가 크고 준 노장이 늙은 몫이
//    손익에 섞여(되판 선수는 두 번 세인다) 시드마다 크게 갈린다: 시드 1에서 거래 때 -14.9인 거래들이 3시즌 뒤에는 +19.8이었다 (참고로만 찍는다)
{
  const id = 'SEA';
  const now: { market?: ReturnType<typeof makeMarket> } = {}; // 지금 창의 시장
  const hoarder: Manager = {
    ...aiManager,
    mode: () => 'rebuild',
    tradeView: (_w, _t, mk) => {
      now.market = mk;
      return { mode: 'rebuild', player: (p) => { const x = mk.player(p, 'rebuild'); return { now: x.now * 0.5, later: x.later * 0.5 }; }, pick: (k) => mk.pick(k, 'rebuild') * 2 };
    },
    shop: (w) => Object.keys(w.teams).length - 1,
  };
  const ctx: LeagueContext = { managers: { [id]: hoarder } };
  const w = createNbaCareer({ seed: SEED, lastSeason: 2026 }, ctx);
  const find = (pid: string) => Object.values(w.teams).flatMap((t) => t.players).find((p) => p.id === pid) ?? w.freeAgents.find((p) => p.id === pid);
  const val = (v: TradeView, ps: string[], ks: string[]) => ps.reduce((s, pid) => { const p = find(pid); return s + (p ? total(v.player(p)) : 0); }, 0) + ks.reduce((s, k) => s + v.pick(k), 0);
  const mine: { r: TradeRecord; i: number }[] = [];
  let gain = 0, given = 0, seen = 0;
  const s0 = w.season;
  while (w.season < s0 + 3 && !w.finished) {
    playDay(w, ctx);
    const trades = w.trades ?? [];
    for (; seen < trades.length; seen++) {
      const r = trades[seen];
      if (!r.teams.includes(id) || !now.market) continue;
      const i = r.teams[0] === id ? 0 : 1;
      const neutral = aiTradeView(now.market, 'middle');
      const gave = val(neutral, r.players[i], r.picks[i]);
      given += gave;
      gain += val(neutral, r.players[1 - i], r.picks[1 - i]) - gave;
      mine.push({ r, i });
    }
  }
  // 참고: 3시즌 뒤 개막 시장의 값 (쓴 지명권은 0)
  const after = aiTradeView(makeMarket(w, 'offseason'), 'middle');
  const later = (ps: string[], ks: string[]) => val(after, ps, ks.filter((k) => parsePick(k).year > w.season));
  const hindsight = mine.reduce((s, { r, i }) => s + later(r.players[1 - i], r.picks[1 - i]) - later(r.players[i], r.picks[i]), 0);
  const firsts = picksOf(w, id).filter((k) => parsePick(k).round === 1).length;
  console.log(`  지명권 봇(${id}) 3시즌: 트레이드 ${mine.length}건, 가진 1라운드 지명권 ${firsts}장 (앞으로 ${TRADE.horizon}년), 거래 때 중립의 눈으로 준 가치 ${fx(given)} · 손익 ${fx(gain)} (참고: 3시즌 뒤의 값으로 손익 ${fx(hindsight)})`);
  check(firsts <= 10, `지명권 봇이 1라운드 지명권을 ${firsts}장까지만 모은다 (10장 이하: 4년 동안 자기 것 4장 + 남의 것)`);
  check(gain <= Math.max(3, 0.25 * given), `지명권 봇이 거래 때의 중립의 눈으로 큰 이득을 보지 못한다 (손익 ${fx(gain)}, 준 가치의 25% 또는 3 이하)`);
}

console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
process.exit(failed ? 1 : 0);
