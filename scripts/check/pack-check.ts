// 사용법: node scripts/check/pack-check.ts [--update]
// 세계 팩의 기준 (RELEASE_PLAN.md 3.5절):
//   1) 실제 데이터를 팩으로 연 세계가 팩으로 옮기기 전의 코드와 같은 시드에서 같은 결과를 낸다
//      (시드 1~3, 1984 → 1994 무인 10시즌의 우승 구단·MVP·전 구단 승수. 기준값은 baseline/pack-1984-1994.json, 옮기기 전의 코드에서 받았다)
//      리그 규칙이나 AI를 일부러 바꿔 결과가 달라지면 --update로 기준값을 지금 코드의 결과로 다시 쓴다
//      (2026-12-18: 재건 구단이 노장을 내보내는 나이 33세·올해 가중치 0.5로 다시 썼다)
//   2) 실제 팩을 JSON으로 내보내 다시 읽어도 검증을 통과하고 같은 결과를 낸다
//   3) 일부러 망가뜨린 팩이 모두 걸리고, 걸린 위치가 맞다
//   4) 판을 올려 읽는 틀(upgradePack)을 지나간다
//   5) 기본 세계(worlds/default.pack.json)가 검증을 통과한다
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { realPack } from '../../data-real/pack.ts';
import { createNbaCareer, simulateSeason } from '../../src/game/nba/league.ts';
import { checkPack } from '../../src/game/world/validate.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { upgradePack, type WorldPack } from '../../src/game/world/pack.ts';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? '통과' : '실패'}  ${label}`); if (!ok) failed++; };

type Line = { season: number; champion: string; mvp: string | null; wins: Record<string, number> };
function tenSeasons(seed: number): Line[] {
  const c = createNbaCareer({ seed, lastSeason: 2026 });
  while (c.season < 1994) simulateSeason(c);
  return c.history.map((h) => ({ season: h.season, champion: h.champion, mvp: h.names[h.awards.mvp ?? ''] ?? null, wins: Object.fromEntries(h.standings.map((s) => [s.teamId, s.wins])) }));
}

// ---- 1) 옮기기 전과 같은 결과 ----
const baseFile = join(import.meta.dirname, 'baseline', 'pack-1984-1994.json');
const now: Record<string, Line[]> = {};
for (const seed of [1, 2, 3]) now[seed] = tenSeasons(seed);
if (process.argv.includes('--update')) { writeFileSync(baseFile, JSON.stringify(now)); console.log(`기준값을 다시 썼다: ${baseFile}`); }
const base = JSON.parse(readFileSync(baseFile, 'utf8')) as Record<string, Line[]>;
for (const seed of [1, 2, 3]) {
  check(JSON.stringify(now[seed]) === JSON.stringify(base[seed]), `시드 ${seed}: 1984 → 1994 우승·MVP·전 구단 승수가 팩으로 옮기기 전과 같다 (우승 ${now[seed].map((x) => x.champion).join(' ')})`);
}

// ---- 2) JSON으로 내보내 다시 읽기 ----
const json = JSON.stringify(realPack());
const back = checkPack(JSON.parse(json));
check(back.ok, `실제 팩을 JSON(${(json.length / 1e6).toFixed(2)}MB)으로 내보내 다시 읽으면 검증을 통과한다${back.ok ? '' : `: ${back.errors.slice(0, 3).join(' / ')}`}`);
if (back.ok) {
  openWorld(back.pack!);
  check(JSON.stringify(tenSeasons(1)) === JSON.stringify(now[1]), '다시 읽은 팩의 세계가 시드 1에서 같은 결과를 낸다');
  openWorld(realPack());
}

// ---- 3) 망가뜨린 팩 ----
const small = (): WorldPack => {
  const p = structuredClone(realPack());
  delete p.draftClasses; delete p.history;
  return p;
};
const broken: [string, (p: WorldPack) => void, RegExp][] = [
  ['모르는 형식', (p) => { (p as { format: string }).format = 'other'; }, /^format/],
  ['모르는 판', (p) => { p.version = 99; }, /^version.*모르는 판/],
  ['로스터 11명 미만', (p) => { p.rosters = p.rosters.filter((x, i) => x.teamId !== 'BOS' || i % 2 === 0); }, /franchises BOS: 개막 로스터가 \d명/],
  ['능력치 범위 밖', (p) => { p.rosters[3].peak = 103; }, /^rosters\[3\] .*전성기\(103\)는 1~99/],
  ['없는 구단 id', (p) => { p.rosters[5].teamId = 'XXX'; }, /^rosters\[5\] .*없는 구단\(XXX\)/],
  ['겹치는 선수 id', (p) => { p.rosters[7].id = p.rosters[6].id; }, /^rosters\[7\] .*선수 id .*겹친다/],
  ['겹치는 구단 id', (p) => { p.franchises[2].id = p.franchises[1].id; }, /^franchises\[2\] .*id .*겹친다/],
  ['이름 빠짐', (p) => { delete (p.rosters[9] as { name?: unknown }).name; }, /^rosters\[9\]: 이름은/],
  ['나이 범위 밖', (p) => { p.rosters[10].age = 12; }, /^rosters\[10\] .*나이\(12\)는 17~45/],
  ['포지션 범위 밖', (p) => { p.rosters[11].pos = 7; }, /^rosters\[11\] .*포지션\(7\)/],
  ['색 형식', (p) => { p.franchises[0].look!.colors = ['red', '#000000']; }, /^franchises\[0\] .*색\(look.colors\)/],
  ['콘퍼런스 짝', (p) => { let n = 0; for (const f of p.franchises) if (n < 2 && f.from <= p.startSeason && f.conference === 'west') { f.conference = 'east'; n++; } }, /^franchises: 두 콘퍼런스/],
  ['시작 시즌 빠짐', (p) => { delete (p as { startSeason?: number }).startSeason; }, /^startSeason/],
];
for (const [label, spoil, where] of broken) {
  const p = small();
  spoil(p);
  const r = checkPack(JSON.parse(JSON.stringify(p)));
  check(!r.ok && r.errors.some((e) => where.test(e)), `망가뜨린 팩이 걸린다: ${label}${r.ok ? ' (걸리지 않았다)' : ` → ${r.errors.find((e) => where.test(e)) ?? r.errors[0]}`}`);
}
const fine = checkPack(JSON.parse(JSON.stringify(small())));
check(fine.ok, '망가뜨리지 않은 팩은 통과한다');

// ---- 4) 판 올려 읽기 ----
const up = upgradePack({ ...small(), version: 1 });
check(up.version === 1, `판 1의 팩을 올려 읽는 길을 지나간다 (지금 판 ${up.version})`);

// ---- 5) 기본 세계 ----
try {
  const def = checkPack(JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'worlds', 'default.pack.json'), 'utf8')));
  check(def.ok, `기본 세계 팩이 검증을 통과한다${def.ok ? (def.warnings.length ? ` (경고: ${def.warnings.join(' / ')})` : '') : `: ${def.errors.slice(0, 3).join(' / ')}`}`);
} catch (e) {
  check(false, `기본 세계 팩을 읽지 못했다: ${(e as Error).message}`);
}

console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
process.exit(failed ? 1 : 0);
