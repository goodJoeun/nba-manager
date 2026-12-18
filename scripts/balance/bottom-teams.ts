// 사용법: node scripts/balance/bottom-teams.ts [시즌 수, 기본 20] [게임 시드, 기본 7] [--pack 파일]
// 최하위 구단의 모습을 잰다 (RELEASE_PLAN.md 4.4절 '최하위 팀 평균'이 기준 15승 밑으로 가는 까닭 찾기).
// 시즌마다 개막(정규 시즌 첫날)의 구단 전력(상위 8명 종합)과 운영 상태, 정규 시즌 끝(트레이드 마감 뒤)의 전력, 승수를 적고
//   - 최하위·하위 셋의 승수, 개막 전력의 표준 점수, 시즌 중 전력 변화(마감 전후), 운영 상태
//   - 바닥에 머무는 정도: 지난 시즌 하위 다섯이 이번에도 하위 다섯인 비율, 하위 다섯에 잇달아 머문 시즌 수
//   - 전력과 승수의 관계: 전력 1점당 승수, 개막 전력의 퍼짐(표준편차)과 최하위의 전력 차
// 를 찍는다. 기본은 기본 세계(worlds/default.pack.json)이고 구단은 모두 프런트가 맡는다 (world-gen-check와 같다).
import { readFileSync } from 'node:fs';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { closeMarket, createNbaCareer, playDay, teamStrength, type LeagueContext } from '../../src/game/nba/league.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { ovrOf } from '../../src/game/nba/player.ts';
import type { NbaCareer } from '../../src/game/nba/types.ts';
import type { WorldPack } from '../../src/game/world/pack.ts';

const args = process.argv.slice(2);
const packAt = args.indexOf('--pack');
const packFile = packAt >= 0 ? args[packAt + 1] : 'worlds/default.pack.json';
const rest = packAt >= 0 ? args.filter((_, i) => i !== packAt && i !== packAt + 1) : args;
const SEASONS = Number(rest[0] ?? 20);
const SEED = Number(rest[1] ?? 7);

const r = checkPack(JSON.parse(readFileSync(packFile, 'utf8')) as WorldPack);
if (!r.ok) throw new Error(r.errors.join('\n'));
openWorld(r.pack!);
const ctx: LeagueContext = {};
const c: NbaCareer = createNbaCareer({ seed: SEED, userTeamId: r.pack!.franchises[0].id, firing: false }, ctx);

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const f1 = (x: number) => x.toFixed(1);

interface Snap { strength: Record<string, number>; mode: Record<string, string>; age: Record<string, number>; best: Record<string, number>; roster: Record<string, Map<string, number>> }
const snap = (): Snap => {
  const s: Snap = { strength: {}, mode: {}, age: {}, best: {}, roster: {} };
  for (const t of Object.values(c.teams)) {
    s.strength[t.id] = teamStrength(t);
    s.mode[t.id] = t.mode ?? '-';
    const top = [...t.players].sort((a, b) => ovrOf(b) - ovrOf(a));
    s.age[t.id] = mean(top.slice(0, 8).map((p) => p.age));
    s.best[t.id] = top[0] ? ovrOf(top[0]) : 0;
    s.roster[t.id] = new Map(t.players.map((p) => [p.id, ovrOf(p)]));
  }
  return s;
};

interface Row { season: number; open: Snap; late?: Snap; wins: Record<string, number> }
const rows: Row[] = [];
// 결산(history)은 다음 시즌 개막 무렵에 들어간다: 개막·마감 뒤의 모습은 시즌 번호로 짝짓는다
const opens = new Map<number, Snap>(), lates = new Map<number, Snap>();
let lastPhase = c.phase;
for (let guard = 0; guard < 5_000_000 && c.history.length < SEASONS; guard++) {
  if (c.event) resolveEvent(c, safeChoice(c.event.key));
  if (c.phase === 'market') { closeMarket(c, ctx, true); continue; } // 맡은 구단의 FA 시장은 프런트에 맡긴다
  const before = c.history.length;
  playDay(c, ctx);
  if (c.phase === 'regular' && lastPhase !== 'regular') opens.set(c.season, snap());
  if (c.phase === 'playoffs' && lastPhase === 'regular') lates.set(c.season, snap());
  lastPhase = c.phase;
  if (c.history.length > before) {
    const h = c.history[c.history.length - 1];
    const open = opens.get(h.season);
    if (open) rows.push({ season: h.season, open, late: lates.get(h.season), wins: Object.fromEntries(h.standings.map((s) => [s.teamId, s.wins])) });
  }
}

// ---------- 잰 것 ----------
const ids = Object.keys(c.teams);
const lows: { id: string; trad: number; w: number; z: number; zl: number; mode: string; streak: number; age: number; best: number; drop: number }[] = [];
const top1: number[] = [], bottom3: number[] = [], winsSd: number[] = [], strSd: number[] = [], slope: number[] = [], gapZ: number[] = [];
let stay = 0, stayOf = 0;
const streakOf = new Map<string, number>();
for (const [i, row] of rows.entries()) {
  const order = ids.slice().sort((a, b) => row.wins[a] - row.wins[b]);
  const low5 = new Set(order.slice(0, 5));
  if (i > 0) {
    const prev = rows[i - 1];
    const prev5 = ids.slice().sort((a, b) => prev.wins[a] - prev.wins[b]).slice(0, 5);
    for (const id of prev5) { stayOf++; if (low5.has(id)) stay++; }
  }
  for (const id of ids) streakOf.set(id, low5.has(id) ? (streakOf.get(id) ?? 0) + 1 : 0);
  const st = ids.map((id) => row.open.strength[id]);
  const m = mean(st), s = sd(st) || 1;
  const lt = row.late ? ids.map((id) => row.late!.strength[id]) : st;
  const ml = mean(lt), sl = sd(lt) || 1;
  strSd.push(s);
  winsSd.push(sd(ids.map((id) => row.wins[id])));
  // 전력 1점당 승수 (개막 전력으로 본 회귀의 기울기)
  const ws = ids.map((id) => row.wins[id]);
  const cov = mean(ids.map((id, k) => (st[k] - m) * (ws[k] - mean(ws))));
  slope.push(cov / (s * s));
  const w0 = order[0];
  gapZ.push((Math.min(...st) - m) / s);
  bottom3.push(mean(order.slice(0, 3).map((id) => row.wins[id])));
  top1.push(row.wins[order[order.length - 1]]);
  lows.push({
    id: w0, trad: c.teams[w0].tradition, w: row.wins[w0], z: (row.open.strength[w0] - m) / s, zl: row.late ? (row.late.strength[w0] - ml) / sl : NaN, mode: row.open.mode[w0],
    streak: streakOf.get(w0) ?? 0, age: row.open.age[w0], best: row.open.best[w0], drop: row.late ? row.late.strength[w0] - row.open.strength[w0] : NaN,
  });
}

console.log(`세계 ${packFile} · 게임 시드 ${SEED} · ${rows.length}시즌`);
console.log('\n시즌별 최하위: 승 · 개막 전력 z · 정규 시즌 끝 z · 시즌 중 전력 변화 · 개막 운영 · 하위 다섯 연속 · 상위 8명 나이 · 최고 종합');
for (const [i, l] of lows.entries()) console.log(`  ${rows[i].season}  ${l.id} (수준 ${l.trad.toFixed(0)})  ${String(l.w).padStart(2)}승  z ${f1(l.z)} → ${f1(l.zl)}  ${l.drop >= 0 ? '+' : ''}${f1(l.drop)}  ${l.mode.padEnd(7)}  ${l.streak}  ${f1(l.age)}세  ${f1(l.best)}`);
// 최하위 구단이 시즌 중에 잃고 얻은 선수 (종합 70 넘는 선수만), 남은 선수의 종합 변화
console.log('\n최하위 구단의 시즌 중 변화: 떠난 선수(종합) / 온 선수 / 남은 선수의 종합 변화 합');
for (const [i, row] of rows.entries()) {
  if (!row.late) continue;
  const w0 = ids.slice().sort((a, b) => row.wins[a] - row.wins[b])[0];
  const a = row.open.roster[w0], b = row.late.roster[w0];
  const out = [...a].filter(([id]) => !b.has(id)).map(([, o]) => o).filter((o) => o >= 70);
  const inn = [...b].filter(([id]) => !a.has(id)).map(([, o]) => o).filter((o) => o >= 70);
  const kept = [...a].filter(([id]) => b.has(id)).reduce((s2, [id, o]) => s2 + (b.get(id)! - o), 0);
  console.log(`  ${row.season}  떠남 ${out.map(f1).join(',') || '-'}  /  옴 ${inn.map(f1).join(',') || '-'}  /  남은 선수 ${kept >= 0 ? '+' : ''}${f1(kept)}`);
}
console.log('\n요약');
console.log(`  최하위 평균 ${f1(mean(lows.map((l) => l.w)))}승 · 하위 셋 평균 ${f1(mean(bottom3))}승 · 구단 승수 표준편차 ${f1(mean(winsSd))} · 최다 평균 ${f1(mean(top1))}승`);
console.log(`  최하위의 개막 전력 z ${f1(mean(lows.map((l) => l.z)))} · 마감 뒤 z ${f1(mean(lows.filter((l) => !isNaN(l.zl)).map((l) => l.zl)))} · 시즌 중 전력 변화 ${f1(mean(lows.filter((l) => !isNaN(l.drop)).map((l) => l.drop)))}`);
console.log(`  개막 전력 표준편차 ${f1(mean(strSd))} · 가장 약한 구단의 z ${f1(mean(gapZ))} · 전력 1점당 승수 ${f1(mean(slope))}`);
console.log(`  지난 시즌 하위 다섯이 이번에도 하위 다섯 ${(100 * stay / Math.max(1, stayOf)).toFixed(0)}% · 최하위가 하위 다섯에 머문 시즌 평균 ${f1(mean(lows.map((l) => l.streak)))}`);
// 운영 상태별 시즌 중 전력 변화 (개막 → 트레이드 마감 뒤). 재건 구단이 시즌 중에 얼마나 내다 파는가
const byMode = new Map<string, number[]>();
for (const row of rows) if (row.late) for (const id of ids) {
  const k = row.open.mode[id];
  if (!byMode.has(k)) byMode.set(k, []);
  byMode.get(k)!.push(row.late.strength[id] - row.open.strength[id]);
}
console.log(`  운영 상태별 시즌 중 전력 변화 ${[...byMode].map(([k, v]) => `${k} ${v.length ? (mean(v) >= 0 ? '+' : '') + f1(mean(v)) : '-'} (${v.length})`).join(' · ')}`);
// 구단 수준(tradition)과 하위 다섯에 든 횟수: 수준이 낮은 구단이 바닥에 붙박이는가
const low5Count = new Map<string, number>();
for (const row of rows) for (const id of ids.slice().sort((a, b) => row.wins[a] - row.wins[b]).slice(0, 5)) low5Count.set(id, (low5Count.get(id) ?? 0) + 1);
const tradOrder = ids.slice().sort((a, b) => c.teams[a].tradition - c.teams[b].tradition);
const third = Math.floor(ids.length / 3);
const share = (g: string[]) => g.reduce((s2, id) => s2 + (low5Count.get(id) ?? 0), 0) / Math.max(1, rows.length * 5);
console.log(`  하위 다섯에 든 몫: 구단 수준 아래 셋째 ${(100 * share(tradOrder.slice(0, third))).toFixed(0)}% · 가운데 ${(100 * share(tradOrder.slice(third, 2 * third))).toFixed(0)}% · 위 ${(100 * share(tradOrder.slice(2 * third))).toFixed(0)}%`);
const modes = new Map<string, number>();
for (const l of lows) modes.set(l.mode, (modes.get(l.mode) ?? 0) + 1);
console.log(`  최하위의 개막 운영 ${[...modes].map(([k, v]) => `${k} ${v}`).join(' · ')}`);
