// 사용법: node scripts/trial/make-world.ts [시드, 기본 1]
// 시험판 단계(RELEASE_PLAN.md 10절)의 세계를 만든다: 실제 팩의 세계를 2026-27 개막 직전까지 무인으로 돌린 뒤 '아는 선수'를 지운다.
//   - 모든 선수의 이름을 생성 이름으로 바꾸고, 실제 역사와 잇는 필드(real, realId)를 지운다
//   - 지난 시즌의 역사·상·우승·은퇴 선수·트레이드 기록을 지운다. 선수마다의 지난 시즌 기록(career)은 남긴다: 이 세계에서 뛴 기록이라 실제 기록이 아니다
//   - 결산에서 멈추지 않게 마지막 시즌을 없앤다
// 결과는 public/trial/world-2026.json (git에 넣지 않는다). 브라우저에서 주소에 ?trial을 붙여 새 게임을 시작하면 이 세계로 시작한다 (src/state/trial.ts).
// 이 세계의 선수는 실제 선수의 능력치를 이어받았으므로(이름만 바꿨다) 출시에는 쓰지 않는다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createNbaCareer, simulateSeason, teamStrength } from '../../src/game/nba/league.ts';
import { nameFor } from '../../src/game/nba/pool.ts';
import { makeRng } from '../../src/game/rng.ts';
import type { NbaCareer } from '../../src/game/nba/types.ts';

const SEED = Number(process.argv[2] ?? 1);
const START = 2026;
const OUT = 'public/trial/world-2026.json';

const t0 = Date.now();
const c = createNbaCareer({ seed: SEED, lastSeason: START });
while (c.season < START && !c.finished) {
  simulateSeason(c);
  process.stdout.write(`\r${c.season}-${String((c.season + 1) % 100).padStart(2, '0')} 개막 (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
}
console.log();
if (c.season !== START || c.phase !== 'regular' || c.dayIndex !== 0) throw new Error(`2026-27 개막에서 멈추지 않았다: ${c.season} ${c.phase} ${c.dayIndex}`);

// ---- 이름 바꾸기 ----
// 사람은 id·name·en을 모두 가진 객체다 (로스터, FA, 지명 대기 선수, 죽은 연봉 …). 같은 id는 같은 새 이름을 받는다
const rng = makeRng(SEED * 7_919 + 2026);
const used = new Set<string>();
const byId = new Map<string, { kr: string; en: string }>();
const oldToNew = new Map<string, string>(); // 옛 이름(한글·영문) -> 새 이름 (이름만 적힌 자리를 고친다)
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null;

function rename(o: Obj) {
  const id = o.id as string;
  let fresh = byId.get(id);
  if (!fresh) { fresh = nameFor(rng, used); byId.set(id, fresh); }
  oldToNew.set(o.name as string, fresh.kr);
  oldToNew.set(o.en as string, fresh.en);
  o.name = fresh.kr;
  o.en = fresh.en;
}
function walkPeople(x: unknown) {
  if (Array.isArray(x)) { x.forEach(walkPeople); return; }
  if (!isObj(x)) return;
  if (typeof x.id === 'string' && typeof x.name === 'string' && typeof x.en === 'string') rename(x);
  delete x.real; delete x.realId;
  for (const v of Object.values(x)) walkPeople(v);
}
// 이름만 적힌 자리 (트레이드 기록의 names, 약속의 name …)
function walkStrings(x: unknown): unknown {
  if (typeof x === 'string') return oldToNew.get(x) ?? x;
  if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) x[i] = walkStrings(x[i]); return x; }
  if (isObj(x)) for (const k of Object.keys(x)) x[k] = walkStrings(x[k]);
  return x;
}

// ---- 지난 역사 지우기 ----
const w = c as NbaCareer & Obj;
w.history = [];
w.titles = {};
w.retired = [];
w.trades = [];
for (const k of ['offseason', 'reviews', 'market', 'offers', 'lastEvent', 'promise', 'ownerCall', 'talks', 'resign', 'event', 'goal']) delete w[k];
w.lastSeason = 9999;
w.userTeamId = null;

walkPeople(w);
walkStrings(w);

// 남은 옛 이름이 없는지: 바꾼 이름 말고 옛 이름이 문자열로 남아 있으면 멈춘다
const text = JSON.stringify(w);
const fresh = new Set([...byId.values()].flatMap((f) => [f.kr, f.en]));
const left = [...oldToNew.keys()].filter((n) => n && !fresh.has(n) && text.includes(`"${n}"`));
if (left.length) throw new Error(`옛 이름이 남았다: ${left.slice(0, 10).join(', ')}`);

mkdirSync('public/trial', { recursive: true });
writeFileSync(OUT, text);
const teams = Object.values(c.teams);
const powers = teams.map((t) => teamStrength(t)).sort((a, b) => b - a);
console.log(`${OUT}: ${(text.length / 1e6).toFixed(2)}MB · 구단 ${teams.length} · 로스터 ${teams.reduce((s, t) => s + t.players.length, 0)}명 · FA ${c.freeAgents.length}명 · 이름 바꾼 사람 ${byId.size}명`);
console.log(`구단 전력(상위 8명 평균): 1위 ${powers[0].toFixed(1)} · 중간 ${powers[Math.floor(powers.length / 2)].toFixed(1)} · 꼴찌 ${powers.at(-1)!.toFixed(1)} · ${((Date.now() - t0) / 1000).toFixed(0)}초`);
