// 사용법: node scripts/check/nba-people-check.ts [시드, 기본 1]
// 사기와 사건(src/game/nba/people.ts, 계획서 9절)을 본다:
//   1) AI만 도는 리그에는 사기·사건·결정의 몫이 생기지 않는다 (리그의 결과는 바꾸기 전과 같다: 해시는 PROGRESS.md에 적었다)
//   2) 사람 감독 구단 넷을 두 시즌씩, 결정은 무작위로: 사건은 한 시즌에 5~16번, 아홉 가지가 모두 나오고, 주인공은 그날 우리 구단의 다치지 않은 선수다.
//      선택지마다 무난한 쪽(safe)이 하나다. 사기는 구단 평균이 45~78 안이고 0·100 근처에 붙지 않는다. AI 구단 선수에게는 사기가 없다.
//      쉬게 하거나 출전 정지한 선수는 다음 우리 경기에 뛰지 않고, 그 뒤 결장 사유가 지워진다. 결정의 몫은 한도 안이고 시즌이 끝나면 지워진다.
//   3) 같은 시드와 같은 결정이면 같은 세계다. 고르지 않고 하루를 넘기면 무난한 쪽을 고른 것과 같다
//   4) 훈련 강도: 가볍게 한 시즌의 팀 사기가 세게 한 시즌보다 높다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createHash } from 'node:crypto';
import { createNbaCareer, playDay, userManager, type LeagueContext } from '../../src/game/nba/league.ts';
import { describeEvent, EVENT_KEYS, MORALE, moraleOf, resolveEvent, safeChoice, teamMorale } from '../../src/game/nba/people.ts';
import { makeRng } from '../../src/game/rng.ts';
import type { NbaCareer, TrainingIntensity } from '../../src/game/nba/types.ts';
import type { BoxTeam } from '../../src/game/types.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const fx = (x: number, d = 1) => x.toFixed(d);
const SEED = Number(process.argv[2] ?? 1);
const hash = (c: NbaCareer) => createHash('md5').update(JSON.stringify(c)).digest('hex');
const players = (c: NbaCareer) => [...Object.values(c.teams).flatMap((t) => t.players), ...c.freeAgents];
const t0 = Date.now();

// ---------- 1) AI만 도는 리그 ----------
{
  const c = createNbaCareer({ seed: SEED, userTeamId: null }, {});
  let marks = 0;
  for (let s = 0; s < 2; s++) {
    const season = c.season;
    while (c.season === season) {
      playDay(c, {});
      if (c.event || players(c).some((p) => p.morale !== undefined || p.extraDev !== undefined || p.absence !== undefined)) marks++;
    }
  }
  check(marks === 0, `AI만 도는 리그(2시즌)에는 사기·사건·결정의 몫이 생기지 않는다 (생긴 날 ${marks})`);
}

// ---------- 2) 사람 감독, 무작위 결정 ----------
interface Run { events: number[]; kinds: Record<string, number>; teamAvg: number[]; extreme: number; samples: number; bad: string[]; sat: number; aiMorale: number; leftover: number; hash: string }

function run(seed: number, id: string, seasons: number, choose: (c: NbaCareer, n: number) => number | null, training?: TrainingIntensity): Run {
  const boxes: BoxTeam[][] = [];
  const ctx: LeagueContext = { managers: { [id]: userManager }, onGame: (_k, home, away, g) => { if (home === id || away === id) boxes.push(g.box); } };
  const c = createNbaCareer({ seed, userTeamId: id }, ctx);
  const r: Run = { events: [], kinds: {}, teamAvg: [], extreme: 0, samples: 0, bad: [], sat: 0, aiMorale: 0, leftover: 0, hash: '' };
  const watch: { pid: string; games: number; why: string }[] = []; // 쉬게 하거나 정지한 선수: 다음 우리 경기 수가 games가 되기 전에는 뛰지 않는다
  let n = 0;
  for (let s = 0; s < seasons; s++) {
    if (training) c.teams[id].training = training;
    const season = c.season;
    let count = 0;
    const tm: number[] = [];
    while (c.season === season) {
      if (c.event) {
        count++; n++;
        const ev = c.event, team = c.teams[id];
        r.kinds[ev.key] = (r.kinds[ev.key] ?? 0) + 1;
        const a = team.players.find((p) => p.id === ev.a), b = ev.b ? team.players.find((p) => p.id === ev.b) : null;
        const view = describeEvent(c, ev);
        if (!a || a.injuredDays || (ev.b && (!b || b.injuredDays)) || ev.day !== c.dayIndex) r.bad.push(`${c.season} ${c.dayIndex}일 ${ev.key}: 주인공이 없거나 다쳤다`);
        if (!view || view.options.length < 2 || view.options.filter((o) => o.safe).length !== 1) r.bad.push(`${ev.key}: 선택지 ${view?.options.length} (무난한 쪽 ${view?.options.filter((o) => o.safe).length})`);
        const pick = choose(c, n);
        if (pick !== null) {
          const before = new Map(team.players.map((p) => [p.id, p.absence]));
          const out = resolveEvent(c, pick);
          if (!out || c.event) r.bad.push(`${ev.key}: 결정이 적용되지 않았다`);
          for (const p of team.players) if (p.absence && !before.get(p.id)) { watch.push({ pid: p.id, games: boxes.length + 1, why: p.absence }); r.sat++; }
          for (const p of team.players) if ((p.extraDev ?? 0) > MORALE.extraDevMax + 1e-9) r.bad.push(`${p.name}: 결정의 몫 ${p.extraDev} (한도 ${MORALE.extraDevMax})`);
        }
      }
      const gamesBefore = boxes.length;
      playDay(c, ctx);
      // 쉬게 한·정지한 선수는 그다음 우리 경기에 뛰지 않는다
      for (let i = gamesBefore; i < boxes.length; i++) {
        for (const w of watch.filter((x) => x.games === i + 1)) {
          const line = boxes[i].flatMap((t) => t.players).find((l) => l.id === w.pid);
          if (line && line.sec > 0) r.bad.push(`${w.pid}: ${w.why}인데 다음 경기에 ${Math.round(line.sec / 60)}분 뛰었다`);
        }
      }
      for (const p of c.teams[id]?.players ?? []) if (p.absence && !p.injuredDays) r.bad.push(`${p.name}: 결장이 끝났는데 사유가 남았다`);
      if (c.phase === 'regular' || c.phase === 'playoffs') {
        const t = c.teams[id];
        tm.push(teamMorale(t));
        for (const p of t.players) { r.samples++; if (moraleOf(p) <= 10 || moraleOf(p) >= 95) r.extreme++; }
      }
      if (c.phase === 'draft') while (c.phase === 'draft') playDay(c, ctx);
    }
    r.events.push(count);
    r.teamAvg.push(mean(tm));
    // 새 시즌 개막 전: 지난 시즌의 사기·몫·결장 사유가 남지 않았다
    r.leftover += players(c).filter((p) => p.morale !== undefined || p.extraDev !== undefined || p.absence !== undefined).length + (c.event ? 1 : 0);
  }
  // 우리 구단에 온 적이 없는 AI 구단 선수에게는 사기가 없다 (지금 시즌 중이 아니므로 모두 지워져 있어야 하고, 시즌 중의 표본은 따로 본다)
  r.aiMorale = Object.values(c.teams).filter((t) => t.id !== id).flatMap((t) => t.players).filter((p) => p.morale !== undefined).length;
  r.hash = hash(c);
  return r;
}

const random = (seed: number) => { const rng = makeRng(seed * 7919 + 13); return (c: NbaCareer) => rng.int(0, (describeEvent(c, c.event!)?.options.length ?? 1) - 1); };
const runs: Record<string, Run> = {};
for (const [k, id] of [[0, 'CHI'], [1, 'BOS'], [2, 'GSW'], [3, 'HOU']] as const) {
  const t1 = Date.now();
  const r = run(SEED + k, id, 2, random(SEED + k));
  runs[id] = r;
  console.log(`  (${id} ${fx((Date.now() - t1) / 1000, 0)}초) 사건 ${r.events.join(' · ')} · 팀 사기 ${r.teamAvg.map((x) => fx(x, 0)).join(' · ')} · 쉬게 함·정지 ${r.sat} · 0·100 근처 ${fx((r.extreme / r.samples) * 100, 2)}% · 종류 ${JSON.stringify(r.kinds)}`);
}
const all = Object.values(runs);
const counts = all.flatMap((r) => r.events), avgs = all.flatMap((r) => r.teamAvg);
const kinds = new Set(all.flatMap((r) => Object.keys(r.kinds)));
check(counts.every((x) => x >= 5 && x <= 16), `사건은 한 시즌에 5~16번 생긴다 (${counts.join(', ')})`);
check(EVENT_KEYS.every((k) => kinds.has(k)), `사건 ${EVENT_KEYS.length}가지가 모두 나온다 (안 나온 것: ${EVENT_KEYS.filter((k) => !kinds.has(k)).join(', ') || '없음'})`);
const bad = all.flatMap((r) => r.bad);
check(bad.length === 0, `주인공은 그날 우리 구단의 다치지 않은 선수이고, 선택지마다 무난한 쪽이 하나, 결정의 몫은 한도 안, 쉬게 한·정지한 선수는 다음 경기에 뛰지 않는다 (어긋남 ${bad.length}${bad.length ? `: ${bad.slice(0, 3).join(' / ')}` : ''})`);
check(all.reduce((s, r) => s + r.sat, 0) > 0, `쉬게 하거나 출전 정지한 일이 있었다 (${all.reduce((s, r) => s + r.sat, 0)}번)`);
check(avgs.every((x) => x >= 45 && x <= 78), `팀 사기의 시즌 평균이 45~78 안이다 (${avgs.map((x) => fx(x, 0)).join(', ')})`);
const extreme = all.reduce((s, r) => s + r.extreme, 0) / all.reduce((s, r) => s + r.samples, 0);
check(extreme < 0.03, `선수의 사기가 0·100 근처(10 이하, 95 이상)에 붙지 않는다 (${fx(extreme * 100, 2)}%)`);
check(all.every((r) => r.leftover === 0 && r.aiMorale === 0), `새 시즌에는 사기·결정의 몫·결장 사유·사건이 남지 않는다 (남은 것 ${all.map((r) => r.leftover + r.aiMorale).join(', ')})`);

// ---------- 3) 같은 결정이면 같은 세계, 고르지 않으면 무난한 쪽 ----------
{
  const a = run(SEED, 'CHI', 1, random(SEED)), b = run(SEED, 'CHI', 1, random(SEED));
  const skip = run(SEED, 'CHI', 1, () => null), safe = run(SEED, 'CHI', 1, (c) => safeChoice(c.event!.key));
  check(a.hash === b.hash, `같은 시드와 같은 결정이면 한 시즌 뒤의 커리어가 같다`);
  check(skip.hash === safe.hash, `고르지 않고 하루를 넘기면 무난한 쪽을 고른 것과 같다 (사건 ${skip.events[0]}번)`);
}

// ---------- 4) 훈련 강도 ----------
{
  const light = run(SEED + 5, 'NYK', 1, random(SEED + 5), 'light'), hard = run(SEED + 5, 'NYK', 1, random(SEED + 5), 'hard');
  check(light.teamAvg[0] - hard.teamAvg[0] >= 4, `가볍게 훈련한 시즌의 팀 사기가 세게 한 시즌보다 높다 (${fx(light.teamAvg[0], 0)} > ${fx(hard.teamAvg[0], 0)})`);
}

console.log(`${fx((Date.now() - t0) / 1000)}초`);
console.log(failed ? `FAIL ${failed}건` : '모두 통과');
process.exit(failed ? 1 : 0);
