// 사용법: node scripts/check/save-check.ts [시즌 수, 기본 43]
// 세이브 파일 (RELEASE_PLAN.md 5.4절, src/state/savefile.ts):
//   1) 기본 세계로 무인 43시즌을 돌린 세이브를 파일로 만들고 다시 읽어 같은 커리어다. 묶은(gzip) 크기가 2MB 아래다.
//      저장소의 묶기(src/platform/gzip.ts)로 묶었다 풀어도 같은 커리어다
//   2) 팩이 생기기 전(커리어 version 1)의 세이브를 올려 읽으면 실제 팩(real-1984)으로 시작한 것이 되고, 그 세계를 열어 하루를 더 보낼 수 있다
//   3) 팩이 없는 세이브를 열면 정해진 오류가 난다. 깨진 파일·다른 파일·더 새 판의 파일이 걸린다
//   4) 무작위 세계로 시작한 세이브는 팩을 함께 담고, 담긴 팩이 검증을 통과한다
import '../lib/real-world.ts'; // 실제 팩 (2번에서 쓴다)
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { realPack } from '../../data-real/pack.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { checkPack } from '../../src/game/world/validate.ts';
import { generateWorld } from '../../src/game/gen/world.ts';
import { createNbaCareer, playDay, resumeNbaCareer, type LeagueContext } from '../../src/game/nba/league.ts';
import { resolveEvent, safeChoice } from '../../src/game/nba/people.ts';
import { makeSaveFile, missingPack, readSaveFile, CAREER_VERSION } from '../../src/state/savefile.ts';
import { packJson, unpackJson } from '../../src/platform/gzip.ts';
import type { NbaCareer } from '../../src/game/nba/types.ts';
import type { WorldPack } from '../../src/game/world/pack.ts';

const SEASONS = Number(process.argv[2] ?? 43);
let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const t0 = Date.now();
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(2)}MB`;
const ctx: LeagueContext = {};
const runSeasons = (c: NbaCareer, n: number) => {
  const end = c.season + n;
  for (let g = 0; g < 2_000_000 && c.season < end; g++) { if (c.event) resolveEvent(c, safeChoice(c.event.key)); playDay(c, ctx); }
};

// ---------- 1) 43시즌 세이브 ----------
{
  const r = checkPack(JSON.parse(readFileSync('worlds/default.pack.json', 'utf8')));
  openWorld(r.pack!);
  const c = createNbaCareer({ seed: 3, userTeamId: r.pack!.franchises[0].id, firing: false }, ctx);
  runSeasons(c, SEASONS);
  const text = JSON.stringify(makeSaveFile(c, [], { teamId: c.userTeamId!, season: c.season, team: 'x', when: 'y' }));
  const back = readSaveFile(text);
  const same = back.ok && JSON.stringify(back.file.career) === JSON.stringify(c);
  check(same && back.ok && back.file.pack.id === 'default', `${c.history.length}시즌 세이브를 파일로 만들어 다시 읽으면 같은 커리어다 (세계 ${back.ok ? back.file.pack.id : '-'})`);
  const raw = Buffer.byteLength(text), gz = gzipSync(text).length;
  check(gz < 2 * 1024 * 1024, `크기: JSON ${mb(raw)} · 묶으면 ${mb(gz)} (2MB 아래)`);
  // 저장소의 묶기 (src/platform/gzip.ts, 웹·앱의 IndexedDB가 쓴다): 묶었다 풀면 같은 커리어다
  const t1 = performance.now();
  const packed = await packJson(c);
  const t2 = performance.now();
  const unpacked = packed ? await unpackJson<NbaCareer>(packed) : null;
  const t3 = performance.now();
  check(!!packed && JSON.stringify(unpacked) === JSON.stringify(c), `저장소의 묶기: ${packed ? mb(packed.byteLength) : '묶지 못했다'} · 묶기 ${(t2 - t1).toFixed(0)}ms · 풀기 ${(t3 - t2).toFixed(0)}ms, 풀면 같은 커리어다`);
  // 읽은 세이브로 하루를 더 보낼 수 있다
  if (back.ok) { const c2 = back.file.career; resumeNbaCareer(c2); const day = c2.dayIndex; playDay(c2, ctx); check(c2.dayIndex !== day || c2.phase !== c.phase, '읽은 세이브로 하루를 더 보낸다'); }
}

// ---------- 2) 옛 세이브 (커리어 version 1) ----------
{
  const real = realPack();
  openWorld(real);
  const c = createNbaCareer({ seed: 5, userTeamId: 'BOS' }, ctx);
  for (let i = 0; i < 30; i++) playDay(c, ctx);
  const old = JSON.parse(JSON.stringify(c)) as NbaCareer;
  delete old.pack; old.version = 1;
  const r = readSaveFile(JSON.stringify({ format: 'hoop-save', version: 1, app: '0.1.0', savedAt: '2026-12-01', career: old, inbox: [] }));
  check(r.ok && r.file.career.version === CAREER_VERSION && r.file.career.pack?.id === 'real-1984', `version 1 세이브를 올려 읽으면 version ${CAREER_VERSION}, 세계 ${r.ok ? r.file.career.pack?.id : '-'}`);
  if (r.ok) {
    const c2 = r.file.career;
    resumeNbaCareer(c2);
    const before = c2.dayIndex;
    playDay(c2, ctx);
    check(c2.dayIndex === before + 1, `올려 읽은 세이브로 하루를 더 보낸다 (${before} → ${c2.dayIndex}일째)`);
  }
  // 3) 팩이 없으면: 실제 팩은 앱에 없다
  const msg = r.ok ? missingPack(r.file.career, (id) => id === 'default') : null;
  check(!!msg && msg.includes("'real-1984'") && msg.includes('팩이 없습니다'), `팩이 없는 세이브: "${msg}"`);
  check(r.ok && missingPack(r.file.career, (id) => id === 'real-1984') === null, '팩이 있으면 오류가 없다');
}

// ---------- 3) 깨진 파일 ----------
{
  const cases: [string, string, RegExp][] = [
    ['JSON이 아님', '{"format":"hoop-save", 깨짐', /JSON으로 읽지 못했습니다/],
    ['다른 파일 (세계 팩)', readFileSync('worlds/default.pack.json', 'utf8').slice(0, 2000000), /세이브 파일이 아닙니다/],
    ['더 새 판의 파일', JSON.stringify({ format: 'hoop-save', version: 99, career: {} }), /더 새 판/],
    ['게임이 없는 세이브', JSON.stringify({ format: 'hoop-save', version: 1, career: { teams: {} } }), /게임이 들어 있지 않습니다/],
    ['더 새 판의 커리어', JSON.stringify({ format: 'hoop-save', version: 1, career: { version: 9, userTeamId: 'A', teams: {}, season: 2030 } }), /더 새 판/],
  ];
  for (const [label, text, re] of cases) {
    const r = readSaveFile(text);
    check(!r.ok && re.test(r.error), `걸린다: ${label} → ${r.ok ? '통과해 버렸다' : r.error}`);
  }
}

// ---------- 4) 팩을 담은 세이브 ----------
{
  const pack: WorldPack = generateWorld({ seed: 4242 });
  openWorld(pack);
  const c = createNbaCareer({ seed: 1, userTeamId: pack.franchises[3].id }, ctx);
  for (let i = 0; i < 10; i++) playDay(c, ctx);
  const r = readSaveFile(JSON.stringify(makeSaveFile(c, [], undefined, pack)));
  const v = r.ok && r.file.packData ? checkPack(JSON.parse(JSON.stringify(r.file.packData))) : null;
  check(r.ok && r.file.pack.id === pack.id && !!v?.ok, `무작위 세계(${pack.id})의 세이브가 팩을 담고, 담긴 팩이 검증을 통과한다`);
}

console.log(`\n${failed ? `FAIL ${failed}개` : 'ALL OK'} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
process.exit(failed ? 1 : 0);
