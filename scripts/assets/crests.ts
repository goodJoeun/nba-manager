// 구단 문장 그림의 목록 만들기:  npm run crests
// public/crests/ 에 구단 약칭 이름의 그림(ABC.svg, XYZ.webp …)을 넣고 이 스크립트를 돌리면
// src/components/shared/crest-files.json 에 파일 이름 목록을 적는다. 화면(src/components/shared/crest.tsx)은 목록에 있는 약칭만 그림 파일로 요청하고,
// 없는 구단은 구단 색과 약칭으로 문장을 그린다. 그림이 없는 구단마다 요청이 실패하지 않게 목록을 따로 둔다.
// 약칭은 세계 팩의 구단 명세(look)에 있고 시즌마다 바뀔 수 있다. 바뀐 약칭마다 그림을 따로 넣을 수 있다.
// 앱에 싣는 그림은 가상 세계의 것만 둔다 (RELEASE_PLAN 9.2절: 실제 구단을 떠올리게 하는 그림은 피한다).
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..', '..');
const dir = join(root, 'public', 'crests');
const out = join(root, 'src', 'components', 'shared', 'crest-files.json');
const KINDS = new Set(['.svg', '.webp', '.png', '.jpg', '.jpeg']);

const files = existsSync(dir) ? readdirSync(dir).filter((f) => KINDS.has(extname(f).toLowerCase())).sort() : [];
writeFileSync(out, `${JSON.stringify(files, null, 1)}\n`);
console.log(`문장 그림 ${files.length}개 -> src/components/shared/crest-files.json`);
