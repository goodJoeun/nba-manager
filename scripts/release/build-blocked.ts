// 사용법: node scripts/release/build-blocked.ts
// 실제 팩의 모든 선수 이름(영문·한글)의 해시를 src/game/gen/blocked.json에 쓴다. 생성기가 실제 이름을 고르지 않게 한다 (src/game/gen/blocked.ts)
import { writeFileSync } from 'node:fs';
import { realPack } from '../../data-real/pack.ts';
import { nameHash } from '../../src/game/gen/blocked.ts';

const p = realPack();
const people = [...p.rosters, ...Object.values(p.draftClasses ?? {}).flatMap((c) => c.prospects)];
const set = new Set<number>();
for (const x of people) for (const n of [x.name.en, x.name.kr]) if (n) set.add(nameHash(n));
writeFileSync('src/game/gen/blocked.json', JSON.stringify([...set].sort((a, b) => a - b)));
console.log(`실제 선수 ${people.length}명의 이름 해시 ${set.size}개 → src/game/gen/blocked.json`);
