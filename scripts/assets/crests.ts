// 구단 문장 그림의 목록 만들기:  npm run crests
// public/crests/ 에 구단 약칭 이름의 그림(BOS.svg, OKC.webp …)을 넣고 이 스크립트를 돌리면
// src/game/nba/data/crest-files.json 에 파일 이름 목록을 적는다. 화면(src/components/shared/crest.tsx)은 목록에 있는 약칭만 그림 파일로 요청하고,
// 없는 구단은 구단 색과 약칭으로 문장을 그린다 (계획서 16절 9번의 기본안). 그림이 없는 구단마다 요청이 실패하지 않게 목록을 따로 둔다.
// 약칭은 시즌마다 바뀐다 (src/game/nba/data/colors.ts: NJN → BKN, SEA → OKC …). 바뀐 약칭마다 그림을 따로 넣을 수 있다.
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOOKS } from '../../src/game/nba/data/colors.ts';

const root = join(fileURLToPath(import.meta.url), '..', '..', '..');
const dir = join(root, 'public', 'crests');
const out = join(root, 'src', 'game', 'nba', 'data', 'crest-files.json');
const KINDS = new Set(['.svg', '.webp', '.png', '.jpg', '.jpeg']);

const known = new Set(Object.values(LOOKS).flatMap((x) => [x.abbr, ...(x.changes ?? []).flatMap((ch) => (ch.abbr ? [ch.abbr] : []))]));
const files = existsSync(dir) ? readdirSync(dir).filter((f) => KINDS.has(extname(f).toLowerCase())).sort() : [];
const used = files.filter((f) => known.has(f.slice(0, -extname(f).length)));
const unknown = files.filter((f) => !used.includes(f));

writeFileSync(out, `${JSON.stringify(used, null, 1)}\n`);
console.log(`문장 그림 ${used.length}개 -> src/game/nba/data/crest-files.json (약칭 ${known.size}개 가운데)`);
if (unknown.length) console.log(`약칭이 아니라 쓰지 않는 파일: ${unknown.join(', ')}`);
