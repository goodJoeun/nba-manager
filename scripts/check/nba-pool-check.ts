// 사용법: node scripts/check/nba-pool-check.ts [시드, 기본 1] [이어서 돌릴 마지막 시즌, 기본 2045]
// 2027년 드래프트부터의 생성 선수 풀과 '끝 없음' (pool.ts, league.ts continueCareer, 계획서 15절 5단계·16절 3번)을 본다:
//   1) 생성 풀만: 시드 다섯 × 2027~2066년. 해마다 지명 순위 1~60의 예상 순위가 하나씩 있고, id·이름이 세계 안에서 겹치지 않으며 실제 선수의 이름과도 다르다.
//      같은 시드면 같은 풀(모듈을 새로 읽어 다시 만든다), 다른 시드면 다른 풀.
//      수준의 분포가 본으로 쓴 실제 드래프트(2005~2020년)와 같다: 순위 구간별 전성기 평균 ±1.5, 해마다 전성기 85·80·75 넘는 선수 수 ±25%,
//      풀의 크기·나이·포지션·해외에 남는 선수·기대에 못 미친 선수. 실제 선수의 개성을 그대로 베낀 선수가 없다 (같은 포지션의 가장 가까운 실제 선수와 능력치 개성의 거리)
//      실제 풀은 사람이 그대로이고, 아직 다 크지 않은 선수의 전성기만 세계마다 다르다 (pool.ts settle): 이미 보여 준 수준 아래로 내려가지 않고,
//      2021~2026년 풀의 스타 수(시드 백 개 평균)가 커리어가 드러난 2005~2018년 풀의 70% 넘는다 (내다본 값 하나를 그대로 쓰면 47%였다)
//   2) 시카고를 맡은 감독(손을 놓는다)으로 2026-27 파이널까지 돌리면 결산에서 멈추고, 이어서 하면 2027년 드래프트부터 생성 선수가 뽑힌다
//      전환기(2026~2032 시즌, 실제 역사의 끝 무렵 들어온 선수들이 리그의 한가운데인 때)에 리그가 얇아지지 않는다:
//      리그 수준이 실제 역사 마지막 해의 ±0.6 안(구간 평균), 종합 85 넘는 선수가 실제 구간의 70% 넘는다
//   3) 이어서 마지막 시즌까지 돌린 세계가 실제 역사 구간만큼 건강하다 (실제 구간 2010~2025 시즌과 생성 구간 2033~마지막 시즌을 견준다):
//      리그 수준(구단별 상위 8명, 로스터 상위 184명)의 1984-85 개막에서의 변화가 실제 역사 마지막 해(real-level.ts)의 ±1 안 (구간 평균. 시즌마다는 ±1.5),
//      종합 85 넘는 선수 수 ±35%, 로스터의 평균 나이 ±1세, 최다승 55~68·최하위 15~28 (구간 평균), 득점 1위의 평균 득점 ±3,
//      우승 구단이 다섯 넘게 흩어지고 한 구단이 여섯 번 넘게 우승하지 않는다, 마지막 시즌에는 로스터의 90% 넘게 생성 선수다
//   4) 기록과 트레이드: 생성 선수에게는 실제 역사(realId·real)가 없고, 기록실의 드래프트가 2027년부터도 빈틈없으며, 실제와 견주는 큰 선수에 끼지 않는다.
//      2025-26 시즌에도 2027·2028년 지명권을 주고받을 수 있다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { continueCareer, createNbaCareer, leagueLevel, playDay, teamStrength, userManager, type LeagueContext } from '../../src/game/nba/league.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { tradableYears } from '../../src/game/nba/trade.ts';
import { DRAFT_CLASSES } from '../../data-real/draft-classes.ts';
import { ROSTERS_1984 } from '../../data-real/rosters-1984.ts';
import { draftClass, POOL, lastRealDraft } from '../../src/game/nba/pool.ts';
import { draftOf, everyone, legendsVsReal } from '../../src/game/nba/records.ts';
import { RATING_KEYS } from '../../src/game/team/generate.ts';
import { realChange, TEAM_TOP8, TOP_184 } from '../nba/real-level.ts';
import type { NbaCareer, NbaPlayer, ProspectSpec } from '../../src/game/nba/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const SEED = Number(process.argv[2] ?? 1);
const END = Number(process.argv[3] ?? 2045);
const ME = 'CHI';
const t0 = Date.now();
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const f1 = (x: number) => x.toFixed(1);
const sg = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}`;

// ---------- 1) 생성 풀 ----------
{
  check(lastRealDraft() === 2026 && draftClass(SEED, 2005) === DRAFT_CLASSES[2005] && draftClass(SEED, 2026)!.prospects.every((p, i) => p.id === DRAFT_CLASSES[2026].prospects[i].id) && !draftClass(SEED, 1984), `실제 드래프트는 ${lastRealDraft()}년까지 같은 사람들, 1984년(이미 끝난 채 시작)은 없다`);
  // 아직 다 크지 않은 선수: 세계마다 전성기가 다르다
  {
    const years = [2021, 2022, 2023, 2024, 2025, 2026], N = 100;
    const open = years.flatMap((y) => DRAFT_CLASSES[y].prospects.filter((p) => p.outlook));
    let star = 0, good = 0, bad = 0;
    for (let seed = 1; seed <= N; seed++) for (const y of years) draftClass(seed, y)!.prospects.forEach((p, i) => {
      const raw = DRAFT_CLASSES[y].prospects[i];
      if (p.peak >= 85) star++;
      if (p.peak >= 80) good++;
      if (raw.outlook ? p.peak < raw.outlook[0] || p.peak > raw.outlook.at(-1)! || p.expected !== raw.peak || p.declineAge <= p.peakAge || (p.ceiling != null && p.ceiling <= p.peak) : p !== raw) bad++;
    });
    const done = Array.from({ length: 14 }, (_, i) => DRAFT_CLASSES[2005 + i].prospects).flat();
    const per = (n: number) => n / N / years.length, was = (k: number) => done.filter((p) => p.peak >= k).length / 14;
    const one = years.flatMap((y) => DRAFT_CLASSES[y].prospects).filter((p) => p.peak >= 85).length / years.length;
    check(!bad && open.length > 250 && draftClass(1, 2025)!.prospects.some((p, i) => p.peak !== draftClass(2, 2025)!.prospects[i].peak), `2021~2026년 풀에서 아직 다 크지 않은 선수 ${open.length}명의 전성기는 세계마다 다르고, 적어 둔 분포를 벗어나지 않는다 (어긋난 것 ${bad})`);
    check(per(star) >= 0.7 * was(85) && per(good) >= 0.7 * was(80) && per(star) <= 1.2 * was(85), `2021~2026년 풀의 스타 수가 2005~2018년 풀의 70% 넘는다: 해마다 85+ ${per(star).toFixed(2)}/${was(85).toFixed(2)} · 80+ ${per(good).toFixed(2)}/${was(80).toFixed(2)} (내다본 값을 그대로 쓰면 85+ ${one.toFixed(2)})`);
    const undrafted = [2022, 2023, 2024, 2025].map((y) => DRAFT_CLASSES[y].prospects.filter((p) => !p.real).length);
    check(undrafted.every((n) => n >= 5), `요즘 풀에도 미지명으로 들어온 실제 선수가 있다 (2022~2025년 ${undrafted.join('·')}명)`);
  }
  const realNames = new Set([...ROSTERS_1984, ...Object.values(DRAFT_CLASSES).flatMap((x) => x.prospects)].map((s) => s.name.en));
  const ref: ProspectSpec[] = [];
  for (let y = POOL.ref[0]; y <= POOL.ref[1]; y++) ref.push(...DRAFT_CLASSES[y].prospects);
  const refYears = POOL.ref[1] - POOL.ref[0] + 1;
  const gen: ProspectSpec[] = [];
  const bad: string[] = [];
  const seeds = [1, 2, 3, 4, 5];
  const YEARS = 40;
  for (const seed of seeds) {
    const ids = new Set<string>(), names = new Set<string>();
    for (let y = 2027; y < 2027 + YEARS; y++) {
      const cls = draftClass(seed, y)!;
      if (cls.year !== y) bad.push(`${seed}/${y} 해`);
      const mocks = cls.prospects.map((p) => p.mock).filter((m): m is number => m != null).sort((a, b) => a - b);
      if (mocks.length !== POOL.picks || mocks.some((m, i) => m !== i + 1)) bad.push(`${seed}/${y} 예상 순위 ${mocks.length}개`);
      for (const p of cls.prospects) {
        if (!p.gen || p.real || !/^g\d{6}$/.test(p.id) || ids.has(p.id)) bad.push(`${seed}/${y} id ${p.id}`);
        if (names.has(p.name.en) || realNames.has(p.name.en)) bad.push(`${seed}/${y} 이름 ${p.name.en}`);
        if (p.name.en.split(' ').length !== 2 || p.name.kr.split(' ').length !== 2) bad.push(`${seed}/${y} 이름꼴 ${p.name.en}/${p.name.kr}`);
        if (p.arrives != null && p.arrives <= y) bad.push(`${seed}/${y} 합류 ${p.arrives}`);
        ids.add(p.id); names.add(p.name.en);
      }
      gen.push(...cls.prospects);
    }
  }
  check(!bad.length, `시드 ${seeds.length}개 × ${YEARS}년: 예상 순위 1~${POOL.picks}가 하나씩, id·이름이 세계 안에서 겹치지 않고 실제 선수의 이름과 다르다${bad.length ? `: ${bad.slice(0, 5).join(', ')}` : ''}`);

  // 같은 시드면 같은 풀: 모듈을 새로 읽어(메모 없이) 다시 만든다
  const fresh = await import(new URL('../../src/game/nba/pool.ts?again', import.meta.url).href) as typeof import('../../src/game/nba/pool.ts');
  const same = JSON.stringify(fresh.draftClass(SEED, 2031)) === JSON.stringify(draftClass(SEED, 2031));
  const differ = JSON.stringify(draftClass(SEED + 1, 2031)) !== JSON.stringify(draftClass(SEED, 2031));
  check(same && differ, `같은 시드는 같은 풀 (${same}), 다른 시드는 다른 풀 (${differ})`);

  const n = seeds.length * YEARS;
  const band = (ps: ProspectSpec[], pickOf: (p: ProspectSpec) => number | undefined, a: number, b: number) => mean(ps.filter((p) => { const k = pickOf(p); return k != null && k >= a && k <= b; }).map((p) => p.peak));
  const undr = (ps: ProspectSpec[], pickOf: (p: ProspectSpec) => number | undefined) => mean(ps.filter((p) => pickOf(p) == null).map((p) => p.peak));
  const bands: [number, number][] = [[1, 5], [6, 14], [15, 30], [31, 60]];
  const rows = [...bands.map(([a, b]) => [`${a}~${b}순위`, band(ref, (p) => p.real?.pick, a, b), band(gen, (p) => p.mock, a, b)] as const), ['미지명', undr(ref, (p) => p.real?.pick), undr(gen, (p) => p.mock)] as const];
  check(rows.every(([, r, g]) => Math.abs(r - g) <= 1.5), `순위 구간별 전성기 평균이 실제(${POOL.ref[0]}~${POOL.ref[1]})의 ±1.5 (실제/생성): ${rows.map(([l, r, g]) => `${l} ${f1(r)}/${f1(g)}`).join(' · ')}`);
  const tails = [85, 80, 75].map((t) => [t, ref.filter((p) => p.peak >= t).length / refYears, gen.filter((p) => p.peak >= t).length / n] as const);
  check(tails.every(([, r, g]) => Math.abs(g - r) <= 0.25 * r), `해마다 전성기가 높은 선수 수가 실제의 ±25% (실제/생성): ${tails.map(([t, r, g]) => `${t}+ ${r.toFixed(2)}/${g.toFixed(2)}`).join(' · ')}`);
  const shape = (ps: ProspectSpec[], k: number) => ({
    size: ps.length / k, age: mean(ps.map((p) => p.age)), arrives: ps.filter((p) => p.arrives).length / k, short: ps.filter((p) => p.ceiling).length / k,
    pos: [1, 2, 3, 4, 5].map((x) => ps.filter((p) => p.pos === x).length / ps.length),
  });
  const r = shape(ref, refYears), g = shape(gen, n);
  const shapeOk = Math.abs(r.size - g.size) <= 3 && Math.abs(r.age - g.age) <= 0.3 && Math.abs(r.arrives - g.arrives) <= 1.5 && Math.abs(r.short - g.short) <= 1 && r.pos.every((x, i) => Math.abs(x - g.pos[i]) <= 0.03);
  check(shapeOk, `풀의 모양이 실제와 같다 (실제/생성): 크기 ${f1(r.size)}/${f1(g.size)} · 나이 ${r.age.toFixed(2)}/${g.age.toFixed(2)} · 해외에 남는 선수 ${f1(r.arrives)}/${f1(g.arrives)} · 기대에 못 미친 선수 ${f1(r.short)}/${f1(g.short)} · 포지션 ${r.pos.map((x) => x.toFixed(2)).join('/')} vs ${g.pos.map((x) => x.toFixed(2)).join('/')}`);
  // 베끼지 않았다: 같은 포지션의 가장 가까운 실제 선수와의 개성 거리 (능력치 열일곱의 차이의 합)
  const all = [...ROSTERS_1984, ...Object.values(DRAFT_CLASSES).flatMap((x) => x.prospects)];
  const dist = (a: ProspectSpec, b: { tweaks: ProspectSpec['tweaks'] }) => RATING_KEYS.reduce((s, k) => s + Math.abs((a.tweaks[k] ?? 0) - (b.tweaks[k] ?? 0)), 0);
  const sample = gen.filter((_, i) => i % 7 === 0);
  const nearest = sample.map((p) => Math.min(...all.filter((x) => x.pos === p.pos).map((x) => dist(p, x))));
  const close = nearest.filter((d) => d < 10).length;
  const realNear = ref.filter((_, i) => i % 3 === 0).map((p) => Math.min(...all.filter((x) => x !== p && x.pos === p.pos).map((x) => dist(p, x))));
  check(close / sample.length < 0.01, `실제 선수를 베낀 생성 선수가 없다: 가장 가까운 실제 선수와의 개성 거리 중간값 ${[...nearest].sort((a, b) => a - b)[nearest.length >> 1]} (실제 선수끼리 ${[...realNear].sort((a, b) => a - b)[realNear.length >> 1]}), 10 아래 ${close}/${sample.length}`);
}

// ---------- 2) 결산에서 멈추고 이어서 한다 ----------
const ctx: LeagueContext = { managers: { [ME]: userManager } };
const c = createNbaCareer({ seed: SEED, userTeamId: ME }, ctx);
const team0 = mean(Object.values(c.teams).map((t) => teamStrength(t)));
const league0 = leagueLevel(c);
interface Opening { season: number; team: number; league: number; stars: number; age: number; genShare: number; teams: number }
const openings: Opening[] = [];
const isGen = (p: NbaPlayer) => !p.realId && /^g\d{6}$/.test(p.id);
const measure = (x: NbaCareer) => {
  const ps = Object.values(x.teams).flatMap((t) => t.players);
  openings.push({
    season: x.season, team: mean(Object.values(x.teams).map((t) => teamStrength(t))) - team0, league: leagueLevel(x) - league0,
    stars: ps.filter((p) => ovrOf(p) >= 85).length, age: mean(ps.map((p) => p.age)), genShare: ps.filter(isGen).length / ps.length, teams: Object.keys(x.teams).length,
  });
};
const run = (until: (x: NbaCareer) => boolean) => {
  let season = c.season;
  for (let guard = 0; guard < 400000 && !until(c); guard++) {
    if (c.event) resolveEvent(c, safeChoice(c.event.key));
    playDay(c, ctx);
    if (c.season !== season && c.phase === 'regular' && !c.finished) { season = c.season; measure(c); }
  }
};
measure(c);
let pickYears = '';
run((x) => !!x.finished || (x.season === 2025 && x.phase === 'regular'));
pickYears = tradableYears(c).join(',');
check([2026, 2027, 2028, 2029].every((y) => tradableYears(c).includes(y)), `2025-26 시즌에 주고받을 수 있는 지명권의 해: ${pickYears} (2027·2028년 생성 풀의 지명권도)`);
run((x) => !!x.finished);
check(!!c.finished && !c.ended && c.history.length === 43 && c.history.at(-1)?.season === 2026 && c.phase === 'offseason', `2026-27 파이널 뒤에 결산에서 멈춘다 (${c.history.length}시즌, ${((Date.now() - t0) / 1000).toFixed(0)}초)`);
check(continueCareer(c, ctx) && !c.finished && c.endless === true && !continueCareer(c, ctx), `이어서 하면 멈춤이 풀리고 끝이 없어진다 (두 번 이어서 할 수는 없다). 건너뛴 오프시즌이 열려 ${c.phase === 'draft' ? `${c.draft?.year} 드래프트의 우리 차례에서 멈춘다` : c.phase}`);
run((x) => x.season === 2027 && x.phase === 'regular'); // 우리 차례는 playDay가 AI의 눈으로 대신 고른다
const d2027 = c.history.at(-1)!;
const picks27 = [...(d2027.draft ?? []), ...(d2027.later ?? [])];
const cls27 = draftClass(c.seed, 2027)!;
check(picks27.length === 60 && picks27.every((x) => /^g2027\d\d$/.test(x.id) && x.realPick == null), `2027년 드래프트: ${picks27.length}명 모두 생성 선수 (1순위 ${picks27[0]?.name})`);
const rostered27 = Object.values(c.teams).flatMap((t) => [...t.players, ...t.stash]).filter((p) => p.draft?.year === 2027);
const ours27 = [...rostered27, ...c.freeAgents.filter((p) => p.draft?.year === 2027)];
check(ours27.length === 60 && ours27.every((p) => isGen(p) && !p.real && p.curve.peak > 0) && c.freeAgents.some((p) => isGen(p) && !p.draft) && ours27.some((p) => p.draft?.teamId === ME),
  `2027년에 뽑힌 선수 ${ours27.length}명 (로스터·해외 ${rostered27.length}명, 로스터 한도로 방출 ${ours27.length - rostered27.length}명) 모두 실제 역사가 없고, 못 뽑힌 생성 선수는 자유계약 시장에, 시카고도 뽑았다 (${ours27.filter((p) => p.draft?.teamId === ME).map((p) => `${p.draft!.pick}순위 ${p.name}`).join(', ')})`);
check(c.season === 2027 && c.phase === 'regular' && cls27.prospects.length >= 60, `2027-28 시즌이 열린다 (풀 ${cls27.prospects.length}명)`);

// ---------- 3) 끝까지 이어서: 실제 역사 구간만큼 건강한가 ----------
run((x) => x.history.length > 0 && x.history.at(-1)!.season >= END);
check(c.history.at(-1)!.season === END, `${END}-${String((END + 1) % 100).padStart(2, '0')} 시즌까지 ${c.history.length}시즌 (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
const REAL: [number, number] = [2010, 2025], SHIFT: [number, number] = [2026, 2032], GEN: [number, number] = [2033, END];
const inW = (s: number, w: [number, number]) => s >= w[0] && s <= w[1];
const op = (w: [number, number]) => openings.filter((o) => inW(o.season, w));
const hist = (w: [number, number]) => c.history.filter((h) => inW(h.season, w));
{
  const realTeam = realChange(TEAM_TOP8, 2025), realLeague = realChange(TOP_184, 2025);
  const s = op(SHIFT), sl = mean(s.map((o) => o.league)), ss = mean(s.map((o) => o.stars)), rs0 = mean(op(REAL).map((o) => o.stars));
  check(Math.abs(sl - realLeague) <= 0.6 && ss >= 0.7 * rs0, `전환기(${SHIFT.join('~')} 시즌): 리그 수준의 변화 ${sg(sl)} (실제 마지막 해 ${sg(realLeague)}, ±0.6), 종합 85 넘는 선수 ${f1(ss)}명 (실제 구간 ${f1(rs0)}명의 70% 넘게. 시즌마다 ${s.map((o) => o.stars).join(' ')})`);
  const g = op(GEN);
  const team = mean(g.map((o) => o.team)), league = mean(g.map((o) => o.league));
  check(Math.abs(team - realTeam) <= 1 && g.every((o) => Math.abs(o.team - realTeam) <= 1.5), `구단의 전력(상위 8명)의 1984-85에서의 변화: 생성 구간 평균 ${sg(team)} (실제 마지막 해 ${sg(realTeam)}, 시즌마다 ${g.map((o) => sg(o.team)).join(' ')})`);
  check(Math.abs(league - realLeague) <= 1 && g.every((o) => Math.abs(o.league - realLeague) <= 1.5), `리그 수준(상위 184명)의 변화: 생성 구간 평균 ${sg(league)} (실제 마지막 해 ${sg(realLeague)}, 시즌마다 ${g.map((o) => sg(o.league)).join(' ')})`);
  const rs = mean(op(REAL).map((o) => o.stars)), gs = mean(g.map((o) => o.stars));
  check(Math.abs(gs - rs) <= 0.35 * rs, `종합 85 넘는 선수: 실제 구간 ${f1(rs)}명 · 생성 구간 ${f1(gs)}명 (±35%)`);
  const ra = mean(op(REAL).map((o) => o.age)), ga = mean(g.map((o) => o.age));
  check(Math.abs(ga - ra) <= 1, `로스터의 평균 나이: 실제 구간 ${ra.toFixed(2)} · 생성 구간 ${ga.toFixed(2)} (±1)`);
  const winsOf = (w: [number, number]) => hist(w).map((h) => { const ws = h.standings.map((s) => s.wins); return { hi: Math.max(...ws), lo: Math.min(...ws) }; });
  const rw = winsOf(REAL), gw = winsOf(GEN);
  const hi = mean(gw.map((x) => x.hi)), lo = mean(gw.map((x) => x.lo));
  check(hi >= 55 && hi <= 68 && lo >= 15 && lo <= 28, `최다승·최하위 평균: 생성 구간 ${f1(hi)}승·${f1(lo)}승 (실제 구간 ${f1(mean(rw.map((x) => x.hi)))}·${f1(mean(rw.map((x) => x.lo)))}, 기준 55~68·15~28)`);
  const ppg = (w: [number, number]) => mean(hist(w).map((h) => h.awards.leaders.pts.value));
  check(Math.abs(ppg(GEN) - ppg(REAL)) <= 3, `득점 1위의 평균 득점: 실제 구간 ${f1(ppg(REAL))} · 생성 구간 ${f1(ppg(GEN))} (±3)`);
  const champs = (w: [number, number]) => { const m = new Map<string, number>(); for (const h of hist(w)) m.set(h.champion, (m.get(h.champion) ?? 0) + 1); return m; };
  const gc = champs(GEN), rc = champs(REAL);
  const gMax = Math.max(...gc.values());
  check(gc.size >= 5 && gMax <= 6, `우승 구단: 생성 구간 ${hist(GEN).length}시즌에 ${gc.size}구단, 가장 많이 ${gMax}번 (실제 구간 ${rc.size}구단·${Math.max(...rc.values())}번) — ${[...gc].sort((a, b) => b[1] - a[1]).map(([t, k]) => `${t} ${k}`).join(', ')}`);
  const last = openings.at(-1)!;
  check(last.genShare >= 0.9, `${last.season}-${String((last.season + 1) % 100).padStart(2, '0')} 개막 로스터의 생성 선수 ${(last.genShare * 100).toFixed(0)}% (시즌마다 ${openings.filter((o) => o.season >= 2027 && o.season % 3 === 0).map((o) => `${o.season} ${(o.genShare * 100).toFixed(0)}%`).join(' ')})`);
  const mvps = hist(GEN).map((h) => h.awards.mvp).filter(Boolean) as string[];
  const people = everyone(c);
  const byId = new Map(people.map((p) => [p.id, p]));
  console.log(`     생성 구간의 MVP: ${mvps.map((id) => byId.get(id)?.name ?? id).join(', ')}`);
}

// ---------- 4) 기록과 실제 역사 ----------
{
  const people = everyone(c);
  const genPeople = people.filter((p) => /^g\d{6}$/.test(p.id));
  check(genPeople.length > 500 && genPeople.every((p) => !p.realId && !p.real), `생성 선수 ${genPeople.length}명 모두 실제 역사가 없다 (realId·real)`);
  const bad: string[] = [];
  for (let y = 2027; y <= END; y++) {
    const lines = draftOf(c, y, people);
    if (lines.length !== 60 || lines.some((d, i) => d.pick !== i + 1)) bad.push(`${y}: ${lines.length}명`);
  }
  check(!bad.length, `기록실의 드래프트가 2027~${END}년에도 1~60순위 빈틈없다${bad.length ? `: ${bad.slice(0, 4).join(', ')}` : ''}`);
  const legends = legendsVsReal(c, people);
  check([...legends.legends, ...legends.risers, ...legends.fallers].every((x) => !/^g\d{6}$/.test(x.p.id)), `결산의 '실제의 큰 선수들'에 생성 선수가 끼지 않는다 (${legends.legends.length}명)`);
  const retiredGen = c.retired.filter((r) => /^g\d{6}$/.test(r.id));
  console.log(`     은퇴한 생성 선수 ${retiredGen.length}명 · 평균 은퇴 나이 ${f1(mean(retiredGen.map((r) => r.age)))} (이 세계에서 2000~2010년에 들어온 실제 선수 ${f1(mean(c.retired.filter((r) => r.draft && r.draft.year >= 2000 && r.draft.year <= 2010).map((r) => r.age)))})`);
}

console.log(`\n${failed ? `FAIL ${failed}개` : 'ALL OK'} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
process.exit(failed ? 1 : 0);
