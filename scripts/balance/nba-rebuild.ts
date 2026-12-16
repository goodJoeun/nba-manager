// 사용법: node scripts/balance/nba-rebuild.ts [시드 수, 기본 3] [구단들, 기본 GSW,IND,SEA] [마지막 시즌, 기본 2026] [동시에 돌릴 세계 수, 기본 10] [감독들, 기본 smart,fan,quiet]
// 약체 구단을 맡은 감독의 역량으로 명문이 될 수 있는지 본다 (2026-12-10 사용자 요청: '감독의 역량으로 약체 팀도 명문으로 거듭날 수 있는지').
// 같은 시드의 세계를 세 가지 감독으로 1984-85부터 끝까지 돌려 그 구단의 성적을 견준다. 다른 구단은 모두 AI 감독이다.
//   AI     다른 구단과 같은 AI 감독 (기준. 사용자 구단이 없는 세계)
//   유능   역사를 모르는 유능한 감독:
//            드래프트: 공개된 평판(draft.ts publicView)에서 자기 지명 순위 언저리의 후보 15명을 골라 사흘씩 스카우팅한다
//                      (평판에 휩쓸리지 않고, 오차 9 → 3). 스카우팅한 선수는 자기가 본 값, 나머지는 평판으로 견준다
//            재건기(전력이 리그 평균 + 0.5 아래)에는 젊은 유망주에게 출전 시간을 더 주고 훈련을 세게 한다
//            재계약·FA는 AI 구단과 같이 하되, 우승을 노릴 때는 사치세 선을 조금 넘겨서라도 상위 다섯 명을 붙잡는다
//            좋은 코치진을 쓴다 (육성 배율 +0.04: 그 구단 수준에서 올 수 있는 가장 좋은 코치들)
//            콘퍼런스 1번 시드를 확정하면 AI 구단과 같이 주축을 쉬게 한다 (league.ts REST)
//            트레이드: 창마다 모든 구단과 맞는 거래를 찾는다 (trade.ts findDeal). 우승을 노릴 때는 우승권, 아니면 재건의 눈으로 보고,
//                      자기가 뽑은 선수는 드래프트 때 스카우팅한 전성기로 본다. 받는 쪽 AI는 늘 자기 눈으로 1.05배를 따진다
//   역사를 아는 감독  유능에 더해 실제 역사를 안다: 드래프트에서 실제 전성기로 뽑고, 자기 선수와 남의 선수의 실제 전성기를 안다 (트레이드에서도). 이 세계의 전성기는 실제와 ±2쯤 다르다
//   조용함 유능과 같되 트레이드를 하지 않는다 (트레이드가 성적을 얼마나 바꾸는지 견준다. AI 구단끼리는 트레이드한다)
// 감독이 쓸 수 있는 수단은 드래프트, 출전 시간, 훈련, 코치, 재계약, FA, 트레이드다.
// 결과: 시드 평균으로 평균 승수, 플레이오프 진출, 50승 시즌, 파이널, 우승, 처음 50승·우승한 시즌, 마지막 구단 수준.
// 끝에 AI 세계에서 명문의 눈금(구단별 우승 수 분포)을 함께 보여 준다.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { aiManager, createNbaCareer, simulateSeason, teamStrength, type Manager } from '../../src/game/nba/league.ts';
import { marketValue, PAY, payroll } from '../../src/game/nba/contracts.ts';
import { AI_PICK, publicView } from '../../src/game/nba/draft.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import type { NbaCareer, NbaPlayer, NbaTeam } from '../../src/game/nba/types.ts';

type Policy = 'ai' | 'smart' | 'fan' | 'quiet';
interface Job { seed: number; teamId: string | null; policy: Policy; last: number }
interface Line { season: number; wins: number; round: number; prestige: number; trades?: number }
interface Result { job: Job; lines: Record<string, Line[]>; secs: number }

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

// ---------- 유능한 감독 ----------

export const SMART = {
  contendMargin: 0.5, // 전력(상위 8명 평균)이 리그 평균보다 이만큼 높으면 우승을 노린다
  scoutTop: 15, scoutDays: 3,
  draftPeak: 0.7, // 드래프트: 전성기 예상의 비중 (AI 0.65)
  scoutBefore: 4, // 내 지명 순위보다 이만큼 앞 순위부터 스카우팅한다
  youngAge: 24, youngMinutes: 0.3, // 재건기: 이 나이 이하 유망주의 출전 순서 점수에 성장 여지의 이만큼을 더한다
  staffBonus: 0.04,
  taxContend: 1.28, keepTop: 5, // 우승을 노릴 때 상위 keepTop명은 연봉 총액이 이만큼(캡의 배수)일 때까지 붙잡는다
};
const GROW_AHEAD: Record<number, number> = { 19: 9, 20: 8, 21: 6.5, 22: 5, 23: 3.5, 24: 2.2, 25: 1.2, 26: 0.5 };

function smartManager(history: boolean, trades = true): Manager {
  const modeOf = new Map<string, { season: number; contend: boolean }>();
  const contend = (c: NbaCareer, team: NbaTeam) => {
    const m = modeOf.get(team.id);
    if (m && m.season === c.season) return m.contend;
    const league = mean(Object.values(c.teams).map((t) => teamStrength(t)));
    const v = teamStrength(team) >= league + SMART.contendMargin;
    modeOf.set(team.id, { season: c.season, contend: v });
    return v;
  };
  // 감독이 보는 전성기: 역사를 아는 감독은 실제 전성기, 유능한 감독은 드래프트 때 스카우팅한 값 또는 나이로 어림한 값
  const peakView = (p: NbaPlayer) => {
    const ovr = ovrOf(p);
    if (history && p.real) return Math.max(ovr, p.real.peak);
    return Math.max(ovr, p.scouted ?? ovr + (GROW_AHEAD[p.age] ?? 0));
  };
  const upside = (p: NbaPlayer) => (p.age <= 27 ? Math.max(0, peakView(p) - ovrOf(p)) : 0);
  // 트레이드에서 보는 전성기: 역사를 아는 감독은 모든 실존 선수의 실제 전성기, 유능한 감독은 자기가 뽑은 선수의 스카우팅 값 (나머지는 AI와 같은 어림)
  const tradePeak = (team: NbaTeam, p: NbaPlayer) => {
    if (history && p.real) { const ceiling = Math.max(p.real.peak, p.real.ceiling ?? p.real.peak); return p.real.peak + (ceiling - p.real.peak) * 0.5; }
    return p.draft?.teamId === team.id && p.scouted != null ? p.scouted : undefined;
  };
  const worth = (p: NbaPlayer) => marketValue(p) + 0.5 * upside(p);
  const rank = (team: NbaTeam, p: NbaPlayer) => team.players.filter((x) => x !== p && worth(x) > worth(p)).length;
  let classSize = 0, scouted: Record<string, number> = {};
  return {
    scout(c, team, specs) {
      const board = c.board?.offsets ?? {};
      classSize = specs.length;
      const ranked = [...specs].sort((a, b) => publicView(b, classSize, board) - publicView(a, classSize, board));
      const wins = (id: string) => c.standings[id]?.w ?? 41;
      const pick = Object.keys(c.teams).filter((id) => wins(id) < wins(team.id)).length; // 대략의 내 첫 지명 순위 (0부터)
      const from = Math.max(0, pick - SMART.scoutBefore);
      scouted = Object.fromEntries(ranked.slice(from, from + SMART.scoutTop).map((s) => [s.id, SMART.scoutDays]));
      return scouted;
    },
    draft(c, team, pool) {
      const depth = [0, 0, 0, 0, 0, 0];
      for (const p of team.players) depth[p.pos]++;
      const view = (x: (typeof pool)[number]) => {
        if (!history) return (scouted[x.spec.id] ?? 0) >= 2 ? x.seenPeak[team.id] : publicView(x.spec, classSize, c.board?.offsets ?? {});
        const s = x.spec;
        if (s.expected != null) return s.expected; // 아직 역사가 끝나지 않은 선수는 이 세계에서 얼마나 클지 모른다
        const ceiling = Math.max(s.peak, s.ceiling ?? s.peak);
        return s.peak + (ceiling - s.peak) * (s.shortfall === 'injury' ? 0.8 : 0.5);
      };
      const value = (x: (typeof pool)[number]) => SMART.draftPeak * view(x) + (1 - SMART.draftPeak) * x.ovr + (depth[x.spec.pos] < 2 ? AI_PICK.need * 0.5 : 0);
      return pool.reduce((best, x) => (value(x) > value(best) ? x : best));
    },
    rotation: (c, team, p) => ovrOf(p) + (!contend(c, team) && p.age <= SMART.youngAge ? SMART.youngMinutes * upside(p) : 0),
    keep: (c, team, p, ask) => aiManager.keep(c, team, p, ask) || (contend(c, team) && rank(team, p) < SMART.keepTop && payroll(team) - p.contract.salary + ask <= SMART.taxContend),
    offer: (c, team, p, ask) => aiManager.offer(c, team, p, ask),
    value: (c, team, p) => aiManager.value(c, team, p) + 0.5 * upside(p),
    training: (c, team) => (contend(c, team) ? 'normal' : 'hard'),
    staff: (c, team) => aiManager.staff(c, team) + SMART.staffBonus,
    mode: (c, team) => (contend(c, team) ? 'contend' : 'rebuild'),
    tradeView(c, team, market) {
      const mode = contend(c, team) ? 'contend' : 'rebuild';
      return { mode, player: (p) => market.player(p, mode, tradePeak(team, p)), pick: (k) => market.pick(k, mode) };
    },
    shop: (c) => (trades ? Object.keys(c.teams).length - 1 : 0),
    accept: () => trades,
    taxLimit: (c, team) => (contend(c, team) ? SMART.taxContend : PAY.taxLine),
    rest: aiManager.rest,
  };
}

// ---------- 한 세계 ----------

function runJob(job: Job): Result {
  const t0 = Date.now();
  const managers = job.teamId && job.policy !== 'ai' ? { [job.teamId]: smartManager(job.policy === 'fan', job.policy !== 'quiet') } : undefined;
  const ctx = { managers };
  const c = createNbaCareer({ seed: job.seed, userTeamId: job.teamId, lastSeason: job.last }, ctx);
  const lines: Record<string, Line[]> = {};
  while (!c.finished) {
    simulateSeason(c, ctx);
    const h = c.history.at(-1)!;
    const traded = (id: string) => (c.trades ?? []).filter((r) => r.teams.includes(id) && (r.season === h.season || (r.season === h.season + 1 && r.window === 'offseason'))).length;
    for (const s of h.standings) {
      if (job.teamId && job.policy !== 'ai' && s.teamId !== job.teamId) continue;
      (lines[s.teamId] ??= []).push({ season: h.season, wins: s.wins, round: s.round ?? 0, prestige: Math.round(c.teams[s.teamId].prestige), trades: traded(s.teamId) });
    }
  }
  return { job, lines, secs: (Date.now() - t0) / 1000 };
}

if (!isMainThread) {
  parentPort!.postMessage(runJob(workerData as Job));
} else {
  const args = process.argv.slice(2);
  const SEEDS = Number(args[0] ?? 3);
  const TEAMS = (args[1] ?? 'GSW,IND,SEA').split(',');
  const LAST = Number(args[2] ?? 2026);
  const PAR = Number(args[3] ?? Math.max(1, availableParallelism() - 2));
  const POLICIES = (args[4] ?? 'smart,fan,quiet').split(',') as Policy[];
  const jobs: Job[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    jobs.push({ seed, teamId: null, policy: 'ai', last: LAST });
    for (const teamId of TEAMS) for (const policy of POLICIES) jobs.push({ seed, teamId, policy, last: LAST });
  }
  console.log(`세계 ${jobs.length}개 (시드 ${SEEDS} × [AI 1 + 구단 ${TEAMS.length} × 감독 ${POLICIES.length}]), 동시에 ${PAR}개, 1984-85 ~ ${LAST}-${String((LAST + 1) % 100).padStart(2, '0')}`);
  const results: Result[] = [];
  const t0 = Date.now();
  await new Promise<void>((done) => {
    let next = 0, running = 0;
    const launch = () => {
      if (next >= jobs.length) { if (!running) done(); return; }
      const job = jobs[next++];
      running++;
      const w = new Worker(new URL(import.meta.url), { workerData: job });
      w.once('message', (r: Result) => { results.push(r); process.stdout.write(`  ${r.job.policy} ${r.job.teamId ?? '-'} 시드 ${r.job.seed}: ${r.secs.toFixed(0)}초\n`); });
      w.once('error', (e) => { console.error(e); });
      w.once('exit', () => { running--; launch(); });
    };
    for (let i = 0; i < PAR; i++) launch();
  });
  console.log(`모두 ${((Date.now() - t0) / 1000).toFixed(0)}초\n`);

  const stat = (ls: Line[]) => {
    const first = (f: (l: Line) => boolean) => ls.find(f)?.season;
    let best10 = 0;
    for (let i = 0; i < ls.length; i++) best10 = Math.max(best10, ls.slice(i, i + 10).filter((l) => l.round === 5).length);
    return {
      wins: mean(ls.map((l) => l.wins)), playoffs: ls.filter((l) => l.round > 0).length, w50: ls.filter((l) => l.wins >= 50).length,
      finals: ls.filter((l) => l.round >= 4).length, titles: ls.filter((l) => l.round === 5).length, best10,
      firstW50: first((l) => l.wins >= 50), firstTitle: first((l) => l.round === 5), prestige: ls.at(-1)!.prestige, trades: ls.reduce((s, l) => s + (l.trades ?? 0), 0),
      first10: mean(ls.slice(0, 10).map((l) => l.wins)), last10: mean(ls.slice(-10).map((l) => l.wins)),
    };
  };
  const fx = (x: number, d = 1) => x.toFixed(d);
  const firstOf = (xs: (number | undefined)[]) => { const ys = xs.filter((x): x is number => x != null); return ys.length ? `${fx(mean(ys), 0)} (${ys.length}/${xs.length})` : '-'; };
  const LABEL: Record<Policy, string> = { ai: 'AI', smart: '유능', fan: '역사를 아는 감독', quiet: '조용함' };
  console.log('구단 감독         | 평균승 (첫10년→마지막10년) | PO 진출 | 50승 | 파이널 | 우승 | 10년 최다 우승 | 첫 50승 | 첫 우승 | 마지막 구단 수준 | 트레이드');
  for (const teamId of TEAMS) {
    for (const policy of ['ai', ...POLICIES] as Policy[]) {
      const runs = results.filter((r) => r.job.policy === policy && (policy === 'ai' || r.job.teamId === teamId)).map((r) => stat(r.lines[teamId]));
      const avg = (k: keyof ReturnType<typeof stat>) => fx(mean(runs.map((x) => x[k] as number)));
      console.log(`${teamId} ${LABEL[policy].padEnd(9)} | ${avg('wins')} (${avg('first10')}→${avg('last10')}) | ${avg('playoffs')} | ${avg('w50')} | ${avg('finals')} | ${avg('titles')} | ${avg('best10')} | ${firstOf(runs.map((x) => x.firstW50))} | ${firstOf(runs.map((x) => x.firstTitle))} | ${avg('prestige')} | ${avg('trades')}`);
    }
  }
  // 명문의 눈금: AI 세계에서 구단별 우승 수와 마지막 구단 수준
  const ai = results.filter((r) => r.job.policy === 'ai');
  const titles = ai.flatMap((r) => Object.values(r.lines).map((ls) => ls.filter((l) => l.round === 5).length)).sort((a, b) => b - a);
  const prestige = ai.flatMap((r) => Object.values(r.lines).map((ls) => ls.at(-1)!.prestige)).sort((a, b) => b - a);
  const q = (xs: number[], f: number) => xs[Math.min(xs.length - 1, Math.floor(xs.length * f))];
  console.log(`\nAI 세계의 눈금 (구단 ${titles.length / SEEDS}개 × 시드 ${SEEDS}): 우승 수 상위 10% ${q(titles, 0.1)} · 상위 25% ${q(titles, 0.25)} · 중간 ${q(titles, 0.5)} · 최다 ${titles[0]} | 마지막 구단 수준 상위 10% ${q(prestige, 0.1)} · 중간 ${q(prestige, 0.5)}`);
}
