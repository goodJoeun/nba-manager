// 생성 이름이 실제 선수의 이름과 우연히 같아지지 않게 막는다 (RELEASE_PLAN.md 4.4절 no-real-check).
// 실제 이름 자체는 앱에 싣지 않는다: 실제 팩의 선수 이름(영문·한글 전체 이름)의 해시만 blocked.json에 둔다 (scripts/release/build-blocked.ts가 만든다).
// 해시가 우연히 겹쳐 막히는 생성 이름이 있어도 다른 이름을 고르면 그만이라 32비트로 충분하다
import data from './blocked.json' with { type: 'json' };

const BLOCKED = new Set<number>(data as number[]);

// 비교에 쓰는 꼴: 영문은 소문자로, 글자(라틴·한글)만 남긴다
export const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z가-힣]/g, '');
export function nameHash(s: string): number {
  let h = 0x811c9dc5;
  for (const ch of nameKey(s)) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export const isRealName = (name: { en: string; kr: string }) => BLOCKED.has(nameHash(name.en)) || BLOCKED.has(nameHash(name.kr));
