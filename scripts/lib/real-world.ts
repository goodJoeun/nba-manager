// 확인·시뮬레이션·밸런스 스크립트의 공통 머리 (RELEASE_PLAN.md 3.2절): 실제 팩의 세계를 연다.
// 지금까지의 기준(보스턴 60승, 조던 28점 …)이 모두 실제 데이터의 것이라 기본은 실제 팩이다.
// 다른 팩으로 돌리려면 환경 변수 HOOP_PACK에 팩 파일 경로를 준다 (worlds/default.pack.json 등).
// 스크립트의 맨 앞에서 가져온다: import '../lib/real-world.ts';
import { readFileSync } from 'node:fs';
import { realPack } from '../../data-real/pack.ts';
import { openWorld } from '../../src/game/world/world.ts';
import { checkPack } from '../../src/game/world/validate.ts';
import type { WorldPack } from '../../src/game/world/pack.ts';

export function loadPackFile(path: string): WorldPack {
  const r = checkPack(JSON.parse(readFileSync(path, 'utf8')));
  if (!r.ok) throw new Error(`팩 ${path}이 검증을 통과하지 못했다:\n${r.errors.join('\n')}`);
  return r.pack!;
}

const file = process.env.HOOP_PACK;
openWorld(file ? loadPackFile(file) : realPack());
