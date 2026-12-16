// 사용법: node scripts/check/engine-check.ts
// NBA 1984-85 개막 로스터로 경기 내용이 그럴듯한지 본다: 전술에 따른 점수와 3점 비중, 파울·퇴장, 전력 차에 따른 점수 차,
// 주전들의 출전 시간과 슛 수, 포지션별 3점 비중. 엔진(src/game/match/)을 고친 뒤 이 결과가 크게 바뀌지 않았는지 본다.
// 고교 판의 원작 데이터로 보던 확인을 3단계에서 NBA 판 구단으로 옮겼다.
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { createNbaCareer, rotationOf } from '../../src/game/nba/league.ts';
import { nbaOverall } from '../../src/game/nba/player.ts';
import { simulateGame } from '../../src/game/match/engine.ts';
import type { NbaTeam } from '../../src/game/nba/types.ts';
import type { EngineTeam, Tactics } from '../../src/game/types.ts';

const N = 400;
const c = createNbaCareer({ seed: 11 });
const fmt = (x: number, d = 1) => x.toFixed(d);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

const engine = (t: NbaTeam): EngineTeam => ({ id: t.id, name: t.id, players: rotationOf(c, t, {}), tactics: t.tactics });
const teams = Object.values(c.teams).map(engine);
// 구단 전력: 주전 다섯의 종합 75% + 벤치 넷 25%
const power = (t: EngineTeam) => Math.round(mean(t.players.slice(0, 5).map(nbaOverall)) * 0.75 + mean(t.players.slice(5, 9).map(nbaOverall)) * 0.25);
const ranked = [...teams].sort((a, b) => power(b) - power(a));
const [best, second] = ranked;
const middle = ranked[Math.floor(ranked.length / 2)];
const weakest = ranked.at(-1)!;

function series(a: EngineTeam, b: EngineTeam, tactics: Partial<Tactics> | null, n = N) {
  const A = tactics ? { ...a, tactics: { ...a.tactics, ...tactics } } : a;
  const per: Record<string, { sec: number; fga: number; tpa: number; pts: number; pf: number }> = {};
  const tot = { win: 0, margin: 0, big: 0, ptsA: 0, ptsB: 0, fga: 0, tpa: 0, pf: 0, out: 0, max: 0 };
  for (let i = 0; i < n; i++) {
    const g = simulateGame(A, b, { seed: 1000 + i });
    const [x, y] = g.box;
    const m = x.score - y.score;
    tot.win += m > 0 ? 1 : 0; tot.margin += m; tot.big += Math.abs(m) >= 30 ? 1 : 0; tot.max = Math.max(tot.max, Math.abs(m));
    tot.ptsA += x.score; tot.ptsB += y.score;
    for (const p of x.players) {
      tot.fga += p.fga; tot.tpa += p.tpa; tot.pf += p.pf; tot.out += p.pf >= 6 ? 1 : 0;
      const s = (per[p.name] ??= { sec: 0, fga: 0, tpa: 0, pts: 0, pf: 0 });
      s.sec += p.sec; s.fga += p.fga; s.tpa += p.tpa; s.pts += p.pts; s.pf += p.pf;
    }
  }
  return { tot, per, n };
}

function show(label: string, a: EngineTeam, b: EngineTeam, tactics: Partial<Tactics> | null, names: string[] = []) {
  const { tot, per, n } = series(a, b, tactics);
  console.log(`\n[${label}] ${a.id}(${power(a)}) vs ${b.id}(${power(b)})`);
  console.log(`  승률 ${fmt((100 * tot.win) / n)}% · 평균 ${fmt(tot.ptsA / n)}-${fmt(tot.ptsB / n)} (차 ${fmt(tot.margin / n)}) · 30점 차 이상 ${fmt((100 * tot.big) / n)}% · 최대 ${tot.max}`);
  console.log(`  3점 비중 ${fmt((100 * tot.tpa) / tot.fga)}% · 파울 ${fmt(tot.pf / n)} · 퇴장 ${fmt(tot.out / n, 2)}명`);
  for (const name of names) {
    const s = per[name];
    if (!s) continue;
    const per36 = (v: number) => fmt((v / Math.max(1, s.sec)) * 2160);
    console.log(`    ${name}: ${fmt(s.sec / n / 60)}분 · 36분당 슛 ${per36(s.fga)} (3점 ${per36(s.tpa)}) · 득점 ${fmt(s.pts / n)} · 파울 ${fmt(s.pf / n)}`);
  }
}

const stars = best.players.slice(0, 6).map((p) => p.name);
console.log(`1984-85 개막 · ${best.id}: ` + best.players.slice(0, 8).map((p) => `${p.name} ${nbaOverall(p)}`).join(', '));
show('기본 전술', best, middle, { focus: 'balanced', defense: 'man', pace: 0 }, stars);
show('외곽 중심·프레스·빠르게', best, middle, { focus: 'outside', defense: 'press', pace: 1 }, stars);
show('골밑 중심', best, middle, { focus: 'inside', defense: 'man', pace: 0 }, stars.slice(0, 3));
show('약체 상대(빠르게·프레스)', best, weakest, { focus: 'outside', defense: 'press', pace: 1 });
show('약체 상대(기본)', best, weakest, { focus: 'balanced', defense: 'man', pace: 0 });
show('강호 상대', best, second, { focus: 'balanced', defense: 'man', pace: 0 });
show('중위 대 최약', middle, weakest, null);

// 포지션별 3점 비중 (리그 전체, 각 구단의 기본 전술)
const pos = [0, 0, 0, 0, 0].map(() => ({ fga: 0, tpa: 0 }));
let games = 0; let pts = 0; let tpa = 0; let fga = 0;
for (let i = 0; i < 600; i++) {
  const a = teams[i % teams.length];
  const b = teams[(i * 7 + 3) % teams.length];
  if (a === b) continue;
  const g = simulateGame(a, b, { seed: 5000 + i });
  games++;
  for (const t of g.box) {
    pts += t.score;
    for (const p of t.players) { pos[p.pos - 1].fga += p.fga; pos[p.pos - 1].tpa += p.tpa; fga += p.fga; tpa += p.tpa; }
  }
}
console.log(`\n[리그 전체 ${games}경기] 팀당 ${fmt(pts / games / 2)}점 · 3점 비중 ${fmt((100 * tpa) / fga)}%`);
console.log('  포지션별 3점 비중: ' + ['PG', 'SG', 'SF', 'PF', 'C'].map((n, i) => `${n} ${fmt((100 * pos[i].tpa) / pos[i].fga)}%`).join(' · '));
