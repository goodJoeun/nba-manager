// 사용법: node scripts/release/make-default-world.ts [시드, 기본 2]
// 앱에 싣는 기본 세계(worlds/default.pack.json)를 만든다 (RELEASE_PLAN.md 4.2절 끝).
// 모든 사용자가 같은 스타를 이야기할 수 있게 고정된 파일로 싣는다. 다시 만들면 세계가 바뀌므로(세이브의 rev가 달라진다) rev를 올린다.
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeWorld } from '../../src/game/gen/warm.ts';
import { checkPack } from '../../src/game/world/validate.ts';

const seed = Number(process.argv[2] ?? 2);
const out = join(import.meta.dirname, '../../worlds/default.pack.json');
const prev = existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as { rev?: number }) : null;
const pack = makeWorld({ seed, id: 'default', title: { kr: '기본 세계', en: 'Default World' } });
pack.rev = (prev?.rev ?? 0) + 1;
pack.league = { name: { kr: '프로 농구 리그', en: 'Pro Basketball League' }, short: '리그' };
pack.note = '2026-27 시즌, 가상의 30개 구단으로 시작하는 기본 세계입니다.';
const r = checkPack(JSON.parse(JSON.stringify(pack)));
if (!r.ok) throw new Error(r.errors.join('\n'));
writeFileSync(out, JSON.stringify(pack));
console.log(`기본 세계 (시드 ${seed}, rev ${pack.rev}): 구단 ${pack.franchises.length} · 로스터 ${pack.rosters.length}명 · 자유계약 ${pack.freeAgents?.length ?? 0}명 · ${(JSON.stringify(pack).length / 1024).toFixed(0)}KB${r.warnings.length ? `\n경고: ${r.warnings.join(' / ')}` : ''}`);
