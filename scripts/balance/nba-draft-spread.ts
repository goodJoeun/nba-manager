// 사용법: node scripts/balance/nba-draft-spread.ts [시드 수, 기본 4] [동시에 돌릴 세계 수, 기본 4]
// 실존 선수의 드래프트가 역사를 그대로 되풀이하지 않고 고루 흩어지는지 본다 (2026-12-10 사용자 요청: '드래프트도 역사처럼 안되고 다양하게 분포되는지').
// 1984-85부터 2026-27까지 무인으로 돌린 세계마다, 1985~2026 드래프트에서 뽑힌 실존 선수의 이 세계 지명과 실제 지명을 견준다.
//   순위 상관: 실제 1라운드 지명자의 실제 순위와 이 세계 순위의 상관 (1이면 역사 그대로. 0.4~0.8이면 '대체로 비슷하되 섞인다')
//   같은 순위·같은 구단: 실제와 같은 순위로, 같은 구단에 뽑힌 비율
//   실제 1순위가 이 세계에서도 1순위인 비율, 실제 1순위의 이 세계 순위 분포
//   유명한 선수들이 세계마다 어디서 몇 순위로 뽑혔는지 (늦게 뽑힌 스타는 일찍, 높게 뽑힌 실패작은 늦게 뽑히는지)
// 드래프트 풀과 순서만 보려는 것이라 감독은 모두 AI다.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { createNbaCareer, simulateSeason } from '../../src/game/nba/league.ts';
import { FRANCHISE, franchiseNick } from '../../data-real/franchises.ts';

interface Pick { id: string; name: string; year: number; pick: number; round: number; teamId: string; realPick?: number; realTeam?: string; peak?: number; best: number }
interface Result { seed: number; picks: Pick[]; secs: number }

function runWorld(seed: number): Result {
  const t0 = Date.now();
  const c = createNbaCareer({ seed });
  while (!c.finished) simulateSeason(c);
  const picks: Pick[] = [];
  const add = (x: { realId?: string; name: string; draft?: { year: number; round: number; pick: number; teamId: string }; real?: { pick?: number; teamId?: string; peak: number } }, best: number) => {
    if (!x.realId || !x.draft || x.draft.year < 1985) return;
    picks.push({ id: x.realId, name: x.name, year: x.draft.year, pick: x.draft.pick, round: x.draft.round, teamId: x.draft.teamId, realPick: x.real?.pick, realTeam: x.real?.teamId, peak: x.real?.peak, best });
  };
  for (const t of Object.values(c.teams)) for (const p of [...t.players, ...t.stash]) add(p, Math.max(0, ...p.career.map((l) => l.ovr)));
  for (const p of c.freeAgents) add(p, Math.max(0, ...p.career.map((l) => l.ovr)));
  for (const r of c.retired) add(r, r.peakOvr);
  return { seed, picks, secs: (Date.now() - t0) / 1000 };
}

if (!isMainThread) {
  parentPort!.postMessage(runWorld(workerData as number));
} else {
  const SEEDS = Number(process.argv[2] ?? 4);
  const PAR = Number(process.argv[3] ?? Math.min(SEEDS, Math.max(1, availableParallelism() - 2)));
  console.log(`세계 ${SEEDS}개, 동시에 ${PAR}개`);
  const results: Result[] = [];
  await new Promise<void>((done) => {
    let next = 1, running = 0;
    const launch = () => {
      if (next > SEEDS) { if (!running) done(); return; }
      const seed = next++;
      running++;
      const w = new Worker(new URL(import.meta.url), { workerData: seed });
      w.once('message', (r: Result) => { results.push(r); console.log(`  시드 ${r.seed}: ${r.secs.toFixed(0)}초, 실존 지명 ${r.picks.length}명`); });
      w.once('error', (e) => console.error(e));
      w.once('exit', () => { running--; launch(); });
    };
    for (let i = 0; i < PAR; i++) launch();
  });
  results.sort((a, b) => a.seed - b.seed);

  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const corr = (xs: number[], ys: number[]) => {
    const mx = mean(xs), my = mean(ys);
    const sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
    return sxy / Math.sqrt(xs.reduce((s, x) => s + (x - mx) ** 2, 0) * ys.reduce((s, y) => s + (y - my) ** 2, 0));
  };
  const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
  const nick = (id: string, year: number) => franchiseNick(FRANCHISE[id], year);

  console.log('\n세계별: 실제 1라운드 지명자 (이 세계에서 뽑힌 선수)');
  console.log('시드 | 인원 | 순위 상관 | 같은 순위 | 같은 구단 | 같은 순위·같은 구단 | 실제 1순위가 1순위 | 실제 1순위의 평균 순위 | 실제 2라운드·미지명이 이 세계 1라운드');
  for (const r of results) {
    const first = r.picks.filter((p) => p.realPick != null && p.realPick <= 30 && p.round <= 3);
    const realOnes = r.picks.filter((p) => p.realPick === 1);
    const late = r.picks.filter((p) => (p.realPick == null || p.realPick > 30) && p.round === 1).length;
    const rounds1 = r.picks.filter((p) => p.round === 1).length;
    console.log(`${r.seed} | ${first.length} | ${corr(first.map((p) => p.realPick!), first.map((p) => p.pick)).toFixed(2)} | ${pct(first.filter((p) => p.pick === p.realPick).length / first.length)}`
      + ` | ${pct(first.filter((p) => p.teamId === p.realTeam).length / first.length)} | ${pct(first.filter((p) => p.pick === p.realPick && p.teamId === p.realTeam).length / first.length)}`
      + ` | ${realOnes.filter((p) => p.pick === 1).length}/${realOnes.length} | ${mean(realOnes.map((p) => p.pick)).toFixed(1)} | ${late}/${rounds1}`);
  }

  // 같은 선수가 세계마다 같은 구단에 가는가 (세계끼리)
  const byId = new Map<string, Pick[]>();
  for (const r of results) for (const p of r.picks) (byId.get(p.id) ?? byId.set(p.id, []).get(p.id)!).push(p);
  const multi = [...byId.values()].filter((xs) => xs.length >= 2 && xs[0].realPick != null && xs[0].realPick <= 14);
  const sameAcross = mean(multi.map((xs) => { const top = Math.max(...[...new Set(xs.map((x) => x.teamId))].map((t) => xs.filter((x) => x.teamId === t).length)); return top / xs.length; }));
  console.log(`\n실제 로터리 지명자가 세계마다 같은 구단에 가는 비율 (가장 많이 간 구단의 몫, 무작위면 약 ${pct(1 / 25)}~${pct(2 / Math.max(2, results.length))}): ${pct(sameAcross)}`);

  // 실제 순위 구간별로 이 세계 순위의 분포
  const bands: [string, (p: Pick) => boolean][] = [['실제 1~3순위', (p) => p.realPick != null && p.realPick <= 3], ['4~10순위', (p) => p.realPick != null && p.realPick >= 4 && p.realPick <= 10], ['11~30순위', (p) => p.realPick != null && p.realPick >= 11 && p.realPick <= 30], ['31순위~·미지명', (p) => p.realPick == null || p.realPick > 30]];
  console.log('\n실제 순위 구간 → 이 세계 순위 (모든 세계)');
  for (const [label, f] of bands) {
    const xs = results.flatMap((r) => r.picks.filter(f));
    const share = (lo: number, hi: number) => pct(xs.filter((p) => p.pick >= lo && p.pick <= hi).length / Math.max(1, xs.length));
    console.log(`${label.padEnd(12)} ${String(xs.length).padStart(5)}명: 1~3 ${share(1, 3)} · 4~10 ${share(4, 10)} · 11~30 ${share(11, 30)} · 31~ ${share(31, 999)}`);
  }

  // 유명한 선수
  const FAMOUS = [
    'olajuha01', 'jordami01', 'stockjo01', 'malonka01', 'rodmade01', 'robinda01', 'ellispe01', 'onealsh01', 'iversal01', 'bryanko01', 'nashst01',
    'duncati01', 'nowitdi01', 'piercpa01', 'olowomi01', 'ginobma01', 'brownkw01', 'parketo01', 'jamesle01', 'milicda01', 'anthoca01', 'wadedw01',
    'paulch01', 'odengr01', 'duranke01', 'curryst01', 'hardeja01', 'thabeha01', 'leonaka01', 'greendr01', 'bennean01', 'antetgi01', 'jokicni01',
    'fultzma01', 'tatumja01', 'doncilu01', 'wembavi01',
  ];
  console.log('\n유명한 선수: 실제 → 세계마다 (순위 구단)');
  for (const id of FAMOUS) {
    const xs = results.map((r) => r.picks.find((p) => p.id === id));
    const any = xs.find((x) => x);
    if (!any) continue;
    console.log(`${any.name.padEnd(22)} 실제 ${any.year} ${any.realPick ? `${any.realPick}순위 ${any.realTeam ? nick(any.realTeam, any.year) : ''}` : '미지명'} (전성기 ${any.peak}) → ${xs.map((x) => (x ? `${x.pick} ${nick(x.teamId, x.year)}` : '-')).join(' · ')}`);
  }
}
