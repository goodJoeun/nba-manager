// 사용법: node scripts/check/nba-offer-check.ts [시드, 기본 1]
// AI 구단이 감독에게 먼저 내는 트레이드 제안 (league.ts rollOffers·tendOffers, 화면의 '받은 제안')을 본다:
//   1) AI만 도는 리그에는 제안이 생기지 않는다
//   2) 사람 감독 다섯 구단, 두 시즌, 제안을 받지 않는다: 한 시즌 평균 4~10건(한 구단 0~16건). 제안은 그날 아침 상대가 그대로 받고(standing)
//      규칙에 맞으며, 묶인 선수(스타·새 계약·갓 옴)가 없고, 답할 날은 OFFER.life일 안이고 마감 날을 넘지 않는다. 같은 구단이 같은 선수끼리의
//      제안을 되풀이하지 않고, 한꺼번에 기다리는 제안은 OFFER.maxOpen건 이하다. 마감이 지나면 기다리는 제안이 없고, 시즌이 끝나면 지운다
//   3) 제안을 받지 않으면 리그는 제안이 없을 때와 같다 (제안은 리그의 난수 흐름과 따로 뽑는다). 같은 시드와 같은 결정이면 같은 세계다
//   4) 받아들이면 선수·지명권이 옮겨 가고 제안은 '받아들임'이다. 기한이 지난 제안은 더는 상대가 낸 제안이 아니다.
//      거절하면 그 구단은 OFFER.cooldown일 안에 다시 제안하지 않는다. 보낼 선수가 시즌을 접는 부상을 당하면 상대는 다시 잰 손익을 따라
//      거둬들이거나 그대로 둔다 (부상은 올해의 값만 깎는다: 재건 구단에게 젊은 선수의 부상은 작고, 우승권 구단에게는 크다)
//   5) 모든 제안을 그 자리에서 받는 감독을 세 구단에 두고 3시즌: 무적이 되지 않는다 (nba-trade-check와 같은 기준: 최고 68승 이하, 전력 z 3 이하)
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createHash } from 'node:crypto';
import { answerTrade, createNbaCareer, makeTrade, OFFER, offerTerms, playDay, teamStrength, tradeDay, tradeDesk, userManager, declineOffer, type LeagueContext } from '../../src/game/nba/league.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { pickOwner } from '../../src/game/nba/trade.ts';
import type { IncomingOffer, NbaCareer } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const fx = (x: number, d = 1) => x.toFixed(d);
const SEED = Number(process.argv[2] ?? 1);
const hashOf = (c: NbaCareer, skipOffers = false) => createHash('md5').update(JSON.stringify(c, (k, v) => (skipOffers && k === 'offers' ? undefined : v))).digest('hex');
const t0 = Date.now();
const human = (id: string): LeagueContext => ({ managers: { [id]: userManager } });
const open = (c: NbaCareer) => (c.offers ?? []).filter((o) => o.status === 'open');

// 하루를 보낸다. 사건은 무난한 쪽으로, 드래프트는 AI의 눈으로 (playDay가 대신한다)
function day(c: NbaCareer, ctx: LeagueContext) {
  if (c.event) resolveEvent(c, safeChoice(c.event.key));
  playDay(c, ctx);
}

// ---------- 1) AI만 도는 리그 ----------
{
  const c = createNbaCareer({ seed: SEED, userTeamId: null }, {});
  let marks = 0;
  for (let s = 0; s < 2; s++) { const season = c.season; while (c.season === season) { playDay(c, {}); if (c.offers) marks++; } }
  check(marks === 0, `AI만 도는 리그(2시즌)에는 제안이 생기지 않는다 (생긴 날 ${marks})`);
}

// ---------- 2) 사람 감독, 제안을 받지 않는다 ----------
const counts: number[] = [];
const bad: string[] = [];
let leftOpen = 0, leftover = 0, repeats = 0, maxOpen = 0, total = 0;
const kinds = { players: 0, picks: 0, many: 0 };
for (const [k, id] of [[0, 'CHI'], [1, 'BOS'], [2, 'GSW'], [3, 'HOU'], [4, 'NYK']] as const) {
  const ctx = human(id);
  const c = createNbaCareer({ seed: SEED + k, userTeamId: id }, ctx);
  const per: number[] = [];
  for (let s = 0; s < 2; s++) {
    const season = c.season;
    const deadline = tradeDay(c, 'deadline');
    let seen = c.offers?.length ?? 0; // 개막 전(0일)의 제안은 새 시즌이 열릴 때 생긴다
    const look = () => {
      for (const o of (c.offers ?? []).slice(seen)) {
        total++;
        const desk = tradeDesk(c, ctx);
        const a = answerTrade(c, desk, offerTerms(o));
        const where = `${c.season} ${o.day}일 ${o.partner}→${id}`;
        if (!a || a.rule || !a.accept || a.standing !== o) bad.push(`${where}: 상대가 그대로 받지 않는다 (${a?.rule?.why ?? (a ? `기울기 ${fx(a.lean, 2)}` : '성립 안 함')})`);
        if ([...o.give, ...o.get].some((x) => desk.held.has(x))) bad.push(`${where}: 묶인 선수가 들었다`);
        if (o.day !== c.dayIndex || o.until < o.day || o.until - o.day >= OFFER.life || o.until > deadline - 1) bad.push(`${where}: 날짜 ${o.day}~${o.until} (오늘 ${c.dayIndex}, 마감 날 ${deadline - 1})`);
        if ([...o.givePicks].some((x) => pickOwner(c, x) !== id) || o.getPicks.some((x) => pickOwner(c, x) !== o.partner)) bad.push(`${where}: 지명권 주인이 다르다`);
        if ((c.offers ?? []).some((p) => p !== o && p.id < o.id && p.partner === o.partner && p.give.join() === o.give.join() && p.get.join() === o.get.join())) repeats++;
        if (o.givePicks.length || o.getPicks.length) kinds.picks++;
        if (o.give.length + o.get.length >= 3) kinds.many++; else kinds.players++;
      }
      seen = c.offers?.length ?? 0;
      maxOpen = Math.max(maxOpen, open(c).length);
    };
    look();
    while (c.season === season && c.phase === 'regular') { day(c, ctx); if (c.season === season) look(); }
    leftOpen += open(c).length; // 마감이 지났다
    per.push(c.offers?.length ?? 0);
    while (c.season === season) day(c, ctx);
    // 새 시즌: 지난 시즌의 제안이 남지 않았다 (개막 전 제안은 새 시즌의 것이다)
    leftover += (c.offers ?? []).filter((o) => o.day !== 0).length;
  }
  counts.push(...per);
  console.log(`  (${id}) 제안 ${per.join(' · ')}건`);
}
check(mean(counts) >= 4 && mean(counts) <= 10 && counts.every((x) => x <= 16), `제안은 한 시즌 평균 4~10건, 한 구단 16건 이하다 (평균 ${fx(mean(counts))}: ${counts.join(', ')})`);
check(bad.length === 0, `제안 ${total}건은 그날 아침 상대가 그대로 받고 규칙에 맞으며, 묶인 선수가 없고, 답할 날이 ${OFFER.life}일 안이고 마감 날을 넘지 않는다 (어긋남 ${bad.length}${bad.length ? `: ${bad.slice(0, 3).join(' / ')}` : ''})`);
check(repeats === 0, `같은 구단이 같은 선수끼리의 제안을 되풀이하지 않는다 (${repeats}건)`);
check(maxOpen <= OFFER.maxOpen, `한꺼번에 기다리는 제안은 ${OFFER.maxOpen}건 이하다 (최대 ${maxOpen})`);
check(leftOpen === 0 && leftover === 0, `마감이 지나면 기다리는 제안이 없고(${leftOpen}), 시즌이 끝나면 지난 제안이 남지 않는다(${leftover})`);
console.log(`  제안의 꼴: 선수 둘까지 ${kinds.players}건, 셋 이상 ${kinds.many}건, 지명권이 든 것 ${kinds.picks}건`);

// ---------- 3) 받지 않으면 제안이 없을 때와 같다, 같은 결정이면 같은 세계 ----------
function season1(id: string, seed: number, offers: boolean, policy?: (c: NbaCareer, ctx: LeagueContext) => void) {
  const keep = { chance: OFFER.chance, preseason: OFFER.preseason };
  if (!offers) { OFFER.chance = 0; OFFER.preseason = 0; }
  const ctx = human(id);
  const c = createNbaCareer({ seed, userTeamId: id }, ctx);
  const season = c.season;
  while (c.season === season) { policy?.(c, ctx); day(c, ctx); }
  Object.assign(OFFER, keep);
  return c;
}
{
  const withOffers = season1('CHI', SEED, true), without = season1('CHI', SEED, false);
  check(hashOf(withOffers, true) === hashOf(without, true), `제안을 받지 않으면 한 시즌 뒤의 리그는 제안이 없을 때와 같다`);
  const takeAll = (c: NbaCareer, ctx: LeagueContext) => { for (const o of open(c)) makeTrade(c, ctx, offerTerms(o)); };
  const a = season1('DAL', SEED, true, takeAll), b = season1('DAL', SEED, true, takeAll);
  check(hashOf(a) === hashOf(b), `같은 시드에서 모든 제안을 받으면 두 번 돌려도 같은 세계다 (트레이드 ${(a.trades ?? []).filter((t) => t.teams.includes('DAL')).length}건)`);
}

// ---------- 4) 받아들이기, 기한, 거절, 거둬들이기 ----------
{
  let accepted = 0, moved = 0, statusOk = 0, expiredStanding = 0, expiredTried = 0, cooled = 0, declined = 0, hurtTried = 0, hurtOk = 0, withdrawn = 0;
  const byMode: Record<string, [number, number]> = {};
  for (const [k, id] of [[10, 'CHI'], [11, 'SEA'], [12, 'DEN'], [13, 'ATL']] as const) {
    const ctx = human(id);
    const c = createNbaCareer({ seed: SEED + k, userTeamId: id }, ctx);
    const plan = new Map<number, 'take' | 'wait' | 'decline' | 'hurt'>();
    const ways = ['take', 'wait', 'decline', 'hurt'] as const;
    const watched = new Map<number, IncomingOffer>();
    while (c.phase === 'regular' && c.season === 1984) {
      for (const o of open(c)) {
        if (!plan.has(o.id)) plan.set(o.id, ways[o.id % 4]);
        const how = plan.get(o.id)!;
        if (how === 'take') {
          const before = new Set(c.teams[id].players.map((p) => p.id));
          const rec = makeTrade(c, ctx, offerTerms(o));
          if (rec) {
            accepted++;
            const mine = new Set(c.teams[id].players.map((p) => p.id));
            if (o.get.every((x) => mine.has(x) || !before.has(x)) && o.give.every((x) => !mine.has(x)) && o.getPicks.every((x) => pickOwner(c, x) === id) && rec.day === c.dayIndex) moved++;
            if (o.status === 'accepted') statusOk++;
          }
        } else if (how === 'decline') {
          if (declineOffer(c, o.id)) { declined++; watched.set(o.id, o); }
        } else if (how === 'hurt' && o.give.length) {
          // 보낼 선수가 시즌을 접는 부상: 다시 잰 상대의 손익이 OFFER.honor 아래면 거둬들이고, 아니면 그대로 이루어진다
          const p = c.teams[id].players.find((x) => x.id === o.give[0])!;
          const keep = p.injuredDays;
          p.injuredDays = 150;
          hurtTried++;
          const a = answerTrade(c, tradeDesk(c, ctx), offerTerms(o));
          const rec = makeTrade(c, ctx, offerTerms(o));
          if (a && !a.rule && (a.accept ? rec && o.status === 'accepted' : !rec && o.status === 'withdrawn')) hurtOk++;
          const m = (byMode[o.mode] ??= [0, 0]);
          m[0]++;
          if (o.status === 'withdrawn') { withdrawn++; m[1]++; }
          p.injuredDays = keep;
          plan.set(o.id, 'wait');
        } else if (how === 'wait' && c.dayIndex === o.until) watched.set(-o.id, o); // 기한이 지난 뒤에 본다
      }
      day(c, ctx);
      for (const [key, o] of [...watched]) {
        if (key < 0 && c.phase === 'regular' && c.dayIndex > o.until) {
          expiredTried++;
          const a = answerTrade(c, tradeDesk(c, ctx), offerTerms(o));
          if (o.status !== 'open' && (!a || a.standing === null)) expiredStanding++;
          watched.delete(key);
        }
        if (key > 0 && c.dayIndex - o.day < OFFER.cooldown && (c.offers ?? []).some((x) => x.partner === o.partner && x.id > o.id)) cooled++;
      }
    }
  }
  check(accepted > 0 && moved === accepted && statusOk === accepted, `받아들인 제안 ${accepted}건은 선수·지명권이 옮겨 가고, 그날로 기록되며, '받아들임'이 된다 (맞음 ${moved}, 상태 ${statusOk})`);
  check(expiredTried > 0 && expiredStanding === expiredTried, `기한이 지난 제안 ${expiredTried}건은 끝나 있고 더는 상대가 낸 제안으로 보지 않는다 (${expiredStanding})`);
  check(declined > 0 && cooled === 0, `거절한 제안 ${declined}건: 그 구단은 ${OFFER.cooldown}일 안에 다시 제안하지 않는다 (어긴 것 ${cooled})`);
  check(hurtTried > 0 && hurtOk === hurtTried && withdrawn > 0, `받기 전에 보낼 선수가 시즌을 접는 부상을 당하면 상대는 다시 잰 손익을 따라 거둬들이거나 그대로 둔다 (맞음 ${hurtOk}/${hurtTried}, 거둬들임 ${withdrawn}: ${Object.entries(byMode).map(([k, [n, w]]) => `${k} ${w}/${n}`).join(', ')})`);
}

// ---------- 5) 모든 제안을 받는 감독 ----------
function greedyWorld(id: string, take: boolean) {
  const ctx = human(id);
  const c = createNbaCareer({ seed: SEED, userTeamId: id }, ctx);
  const wins: number[] = [], z: number[] = [];
  let trades = 0, titles = 0;
  const zOf = () => { const xs = Object.values(c.teams).map((t) => teamStrength(t)); return (teamStrength(c.teams[id]) - mean(xs)) / sd(xs); };
  for (let s = 0; s < 3; s++) {
    const season = c.season;
    z.push(zOf());
    while (c.season === season) {
      if (take) for (const o of open(c)) if (makeTrade(c, ctx, offerTerms(o))) trades++;
      const regular = c.phase === 'regular';
      day(c, ctx);
      if (regular && c.phase === 'playoffs') { wins.push(c.standings[id].w); z.push(zOf()); }
    }
    if (c.history.at(-1)?.champion === id) titles++;
  }
  return { wins, z, trades, titles };
}
for (const id of ['GSW', 'DAL', 'PHI']) {
  const t1 = Date.now();
  const base = greedyWorld(id, false), bot = greedyWorld(id, true);
  const zMax = Math.max(...bot.z);
  console.log(`  (${id} ${fx((Date.now() - t1) / 1000, 0)}초) 받은 제안 ${bot.trades}건 · 승 ${bot.wins.join(' ')} (받지 않음 ${base.wins.join(' ')}) · 전력 z ${bot.z.map((x) => fx(x)).join(' ')} (${base.z.map((x) => fx(x)).join(' ')}) · 우승 ${bot.titles} (${base.titles})`);
  check(Math.max(...bot.wins) <= 68 && zMax <= 3, `모든 제안을 받는 감독(${id})이 3시즌 안에 무적이 되지 않는다: 최고 ${Math.max(...bot.wins)}승 (68 이하), 전력 z 최고 ${fx(zMax)} (3 이하)`);
}

console.log(`${fx((Date.now() - t0) / 1000)}초`);
console.log(failed ? `FAIL ${failed}건` : '모두 통과');
process.exit(failed ? 1 : 0);
