// 사용법: node scripts/check/nba-trade-screen-check.ts [시드, 기본 1]
// 트레이드 화면(src/components/screens/TradeView.tsx)이 쓰는 리그 쪽(league.ts tradeOpen·tradeDesk·answerTrade·makeTrade)을 본다:
//   1) 열리는 때: 새 시즌 개막 전(0일)부터 마감 날까지. 마감 날 밤(AI의 마감 창) 뒤, 플레이오프, 드래프트에는 닫히고 다음 시즌 개막 전에 다시 열린다
//   2) 답을 보는 것은 커리어를 바꾸지 않고, 같은 제안의 답은 늘 같다
//   3) 무작위 제안 수백 건: 역제안은 언제나 상대가 받고 규칙에 맞는다. 묶인 선수(내놓지 않는 스타, 새로 계약한 자유계약 선수, 같은 창에 트레이드로 받은 선수)가
//      든 제안은 규칙에 걸린다
//   4) 받은 제안을 실행하면 선수와 지명권이 옮겨 가고, 두 구단의 로스터가 한도 안이며, 트레이드 기록에 그날이 남고, 받은 선수는 묶인다.
//      받지 않은 제안과 이미 떠난 선수가 든 제안은 실행되지 않는다
//   5) 역제안을 그대로 받는 욕심 많은 감독: 일주일마다 모든 구단에 그 구단의 가장 좋은 선수를 달라고 하고, 상대가 받거나 역제안이 올해 전력을 올리면 받는다.
//      3시즌 안에 무적이 되지 않는다 (nba-trade-check의 탐욕스러운 봇과 같은 기준: 최고 68승 이하, 전력 z 3 이하)
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createHash } from 'node:crypto';
import { answerTrade, createNbaCareer, makeTrade, playDay, simulateSeason, teamStrength, tradeDay, tradeDesk, tradeOpen, userManager, type LeagueContext, type TradeOffer } from '../../src/game/nba/league.ts';
import { pickOwner, picksOf } from '../../src/game/nba/trade.ts';
import { seasonRules } from '../../src/game/nba/rules.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { makeRng, type Rng } from '../../src/game/rng.ts';
import type { NbaCareer, NbaTeam } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 1) => x.toFixed(d);
const SEED = Number(process.argv[2] ?? 1);
const hash = (c: NbaCareer) => createHash('md5').update(JSON.stringify(c)).digest('hex');
const t0 = Date.now();

// ---------- 1) 열리는 때 ----------
{
  const id = 'CHI';
  const ctx: LeagueContext = { managers: { [id]: userManager } };
  const c = createNbaCareer({ seed: SEED, userTeamId: id }, ctx);
  const dl = tradeDay(c, 'deadline');
  const open0 = tradeOpen(c) && c.dayIndex === 0;
  while (c.dayIndex < dl - 1) playDay(c, ctx);
  const openLast = tradeOpen(c);
  playDay(c, ctx);
  const closedAfter = !tradeOpen(c);
  const someOffer: TradeOffer = { partner: 'BOS', give: [c.teams[id].players.at(-1)!.id], get: [], givePicks: [], getPicks: [] };
  const h = hash(c);
  const refused = makeTrade(c, ctx, someOffer) === null && hash(c) === h;
  while (c.phase === 'regular') playDay(c, ctx);
  const closedPlayoffs = !tradeOpen(c);
  while (c.phase === 'playoffs') playDay(c, ctx);
  const closedDraft = c.phase === 'draft' && !tradeOpen(c);
  while ((c.phase as string) !== 'regular') playDay(c, ctx); // 위의 while이 phase를 좁혀 둔 것을 푼다
  const reopened = tradeOpen(c) && c.dayIndex === 0;
  check(open0 && openLast && closedAfter && refused, `개막 전(0일)부터 마감 날(${dl - 1}일)까지 열리고, 마감 날 밤 뒤에는 닫혀 제안이 실행되지 않는다`);
  check(closedPlayoffs && closedDraft && reopened, '플레이오프와 드래프트에는 닫히고, 다음 시즌 개막 전에 다시 열린다');
}

// ---------- 2)~4) 무작위 제안과 실행 ----------
const sample = <T,>(rng: Rng, xs: T[], n: number) => { const a = [...xs]; const out: T[] = []; while (out.length < n && a.length) out.push(a.splice(rng.int(0, a.length - 1), 1)[0]); return out; };
function randomOffer(c: NbaCareer, rng: Rng, me: string): TradeOffer {
  const others = Object.keys(c.teams).filter((x) => x !== me);
  const partner = others[rng.int(0, others.length - 1)];
  return {
    partner,
    give: sample(rng, c.teams[me].players.map((p) => p.id), rng.int(0, 3)), get: sample(rng, c.teams[partner].players.map((p) => p.id), rng.int(0, 2)),
    givePicks: sample(rng, picksOf(c, me), rng.int(0, 1)), getPicks: sample(rng, picksOf(c, partner), rng.int(0, 1)),
  };
}
const where = (c: NbaCareer, pid: string) => Object.values(c.teams).find((t) => t.players.some((p) => p.id === pid))?.id ?? (c.freeAgents.some((p) => p.id === pid) ? 'FA' : '?');
{
  const stats = { offers: 0, accepted: 0, legalAccepted: 0, counters: 0, counterBad: 0, heldOffers: 0, heldLegal: 0, unstable: 0, mutated: 0, made: 0, madeBad: [] as string[], refusedBad: 0, checkpoints: 0 };
  for (const id of ['CHI', 'SAS']) {
    const ctx: LeagueContext = { managers: { [id]: userManager } };
    const c = createNbaCareer({ seed: SEED + 1, userTeamId: id }, ctx);
    const rng = makeRng(SEED * 7 + (id === 'CHI' ? 1 : 2));
    for (let season = 0; season < 2; season++) {
      const dl = tradeDay(c, 'deadline');
      for (const day of [0, Math.round(dl / 2), dl - 1]) {
        while (c.dayIndex < day) playDay(c, ctx);
        stats.checkpoints++;
        const before = hash(c);
        const desk = tradeDesk(c, ctx);
        const good: TradeOffer[] = [];
        for (let n = 0; n < 150; n++) {
          const o = randomOffer(c, rng, id);
          const a = answerTrade(c, desk, o)!;
          stats.offers++;
          if (a.accept) { stats.accepted++; if (!a.rule) { stats.legalAccepted++; good.push(o); } }
          const again = answerTrade(c, desk, o)!;
          if (again.accept !== a.accept || again.lean !== a.lean || again.rule?.why !== a.rule?.why) stats.unstable++;
          if ([...o.give, ...o.get].some((pid) => desk.held.has(pid))) { stats.heldOffers++; if (!a.rule) stats.heldLegal++; }
          if (a.counter) {
            stats.counters++;
            const k = answerTrade(c, desk, a.counter)!;
            if (!k.accept || k.rule) stats.counterBad++;
            else good.push(a.counter);
          }
        }
        if (hash(c) !== before) stats.mutated++;
        // 받지 않는 제안은 실행되지 않는다
        const bad = randomOffer(c, rng, id);
        const ba = answerTrade(c, desk, bad)!;
        if (!ba.accept || ba.rule) { const h = hash(c); if (makeTrade(c, ctx, bad) !== null || hash(c) !== h) stats.refusedBad++; }
        // 받은 제안 두 건을 실행해 본다 (한 건 실행하면 시장이 바뀌므로 다시 답을 받는다)
        for (const o of good.slice(0, 2)) {
          const a = answerTrade(c, tradeDesk(c, ctx), o);
          if (!a?.accept || a.rule) continue;
          const sizes = a.deal.teams.map((t) => t.players.length);
          const rec = makeTrade(c, ctx, o);
          if (!rec) { stats.madeBad.push(`${c.season} ${c.dayIndex}: 받은 제안이 실행되지 않았다`); continue; }
          stats.made++;
          const rules = seasonRules(c.season);
          const me = c.teams[id], them = c.teams[o.partner];
          const moved = o.give.every((pid) => [o.partner, 'FA'].includes(where(c, pid))) && o.get.every((pid) => [id, 'FA'].includes(where(c, pid)));
          const picks = o.givePicks.every((k) => pickOwner(c, k) === o.partner) && o.getPicks.every((k) => pickOwner(c, k) === id);
          const roster = [me, them].every((t: NbaTeam, i) => t.players.length >= rules.rosterMin && t.players.length <= Math.max(rules.rosterMax, sizes[i]));
          const logged = c.trades?.at(-1) === rec && rec.day === c.dayIndex && rec.window === (c.dayIndex === 0 ? 'offseason' : 'midseason');
          const after = tradeDesk(c, ctx);
          const bound = o.get.filter((pid) => where(c, pid) === id).every((pid) => after.held.has(pid));
          const stale = makeTrade(c, ctx, o) === null; // 같은 제안을 다시 내면 보낸 선수가 이미 떠나 성립하지 않는다
          if (!moved || !picks || !roster || !logged || !bound || !stale) stats.madeBad.push(`${c.season} ${c.dayIndex}일 ${id}↔${o.partner}: 선수 ${moved} (보냄 ${o.give.map((p) => `${p}@${where(c, p)}`).join(',')} 받음 ${o.get.map((p) => `${p}@${where(c, p)}`).join(',')}) 지명권 ${picks} 로스터 ${roster} 기록 ${logged} 묶임 ${bound} 다시 냄 ${!stale}`);
        }
      }
      simulateSeason(c, ctx);
    }
  }
  console.log(`  제안 ${stats.offers}건 (확인한 날 ${stats.checkpoints}번): 상대가 받음 ${stats.accepted} (규칙에도 맞음 ${stats.legalAccepted}) · 역제안 ${stats.counters} · 묶인 선수가 든 제안 ${stats.heldOffers} · 실행 ${stats.made}건`);
  check(stats.mutated === 0 && stats.unstable === 0, `답을 보는 것은 커리어를 바꾸지 않고(바뀐 날 ${stats.mutated}), 같은 제안의 답은 같다 (다른 답 ${stats.unstable})`);
  check(stats.counters > 0 && stats.counterBad === 0, `역제안 ${stats.counters}건은 모두 상대가 받고 규칙에 맞는다 (어긋남 ${stats.counterBad})`);
  check(stats.heldOffers > 0 && stats.heldLegal === 0, `묶인 선수가 든 제안 ${stats.heldOffers}건은 모두 규칙에 걸린다 (통과 ${stats.heldLegal})`);
  check(stats.made >= 6 && stats.madeBad.length === 0, `받은 제안 ${stats.made}건을 실행하면 선수·지명권이 옮겨 가고 로스터가 한도 안이며 그날이 기록되고 받은 선수는 묶인다 (같은 제안을 다시 내면 실행되지 않는다)${stats.madeBad.length ? `: ${stats.madeBad.slice(0, 3).join(' / ')}` : ''}`);
  check(stats.refusedBad === 0, `받지 않은 제안은 실행되지 않는다 (어긋남 ${stats.refusedBad})`);
}

// ---------- 5) 역제안을 그대로 받는 욕심 많은 감독 ----------
const zOf = (w: NbaCareer, id: string) => { const s = Object.values(w.teams).map((t) => teamStrength(t)); const m = mean(s); const sd = Math.sqrt(mean(s.map((x) => (x - m) ** 2))); return (teamStrength(w.teams[id]) - m) / sd; };
function greedyWorld(id: string, shop: boolean) {
  const ctx: LeagueContext = { managers: { [id]: userManager } };
  const w = createNbaCareer({ seed: SEED, userTeamId: id }, ctx);
  const out = { wins: [] as number[], z: [] as number[], zEnd: [] as number[], titles: 0, trades: 0 };
  for (let s = 0; s < 3; s++) {
    out.z.push(zOf(w, id));
    while (w.phase === 'regular') {
      if (shop && tradeOpen(w) && w.dayIndex % 7 === 0) out.trades += greedyShop(w, ctx, id);
      playDay(w, ctx);
    }
    out.zEnd.push(zOf(w, id));
    simulateSeason(w, ctx);
    const h = w.history.at(-1)!;
    out.wins.push(h.standings.find((x) => x.teamId === id)!.wins);
    if (h.champion === id) out.titles++;
  }
  return out;
}
function greedyShop(w: NbaCareer, ctx: LeagueContext, id: string) {
  let made = 0;
  for (const partner of Object.keys(w.teams).filter((x) => x !== id)) {
    const desk = tradeDesk(w, ctx);
    const target = [...w.teams[partner].players].filter((p) => !desk.held.has(p.id) && !p.injuredDays).sort((a, b) => ovrOf(b) - ovrOf(a))[0];
    if (!target) continue;
    const ask: TradeOffer = { partner, give: [], get: [target.id], givePicks: [], getPicks: [] };
    const a = answerTrade(w, desk, ask)!;
    const offer = a.accept && !a.rule ? ask : a.counter;
    if (!offer) continue;
    const me = w.teams[id];
    const after = [...me.players.filter((p) => !offer.give.includes(p.id)), ...w.teams[partner].players.filter((p) => offer.get.includes(p.id))];
    if (teamStrength({ ...me, players: after }) <= teamStrength(me) + 0.1) continue; // 올해 전력이 오르는 것만
    if (makeTrade(w, ctx, offer)) made++;
  }
  return made;
}
for (const id of ['GSW', 'DAL', 'PHI']) {
  const t1 = Date.now();
  const base = greedyWorld(id, false);
  const bot = greedyWorld(id, true);
  console.log(`  (${id} ${fx((Date.now() - t1) / 1000, 0)}초) 트레이드 ${bot.trades}건 · 승 ${bot.wins.join(' ')} (트레이드 안 함 ${base.wins.join(' ')}) · 전력 z 개막 ${bot.z.map((x) => fx(x)).join(' ')} (${base.z.map((x) => fx(x)).join(' ')}) · 정규 시즌 끝 ${bot.zEnd.map((x) => fx(x)).join(' ')} (${base.zEnd.map((x) => fx(x)).join(' ')}) · 우승 ${bot.titles} (${base.titles})`);
  const zMax = Math.max(...bot.z, ...bot.zEnd);
  check(Math.max(...bot.wins) <= 68 && zMax <= 3, `역제안을 받는 욕심 많은 감독(${id})이 3시즌 안에 무적이 되지 않는다: 최고 ${Math.max(...bot.wins)}승 (68 이하), 전력 z 최고 ${fx(zMax)} (3 이하) · 우승 ${bot.titles}번`);
}

console.log(`${fx((Date.now() - t0) / 1000)}초`);
console.log(failed ? `FAIL ${failed}건` : '모두 통과');
process.exit(failed ? 1 : 0);
