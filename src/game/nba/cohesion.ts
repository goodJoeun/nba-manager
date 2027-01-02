import type { BoxTeam } from '../types.ts';
import type { NbaTeam } from './types.ts';

// 구단별 동반 선발 기록. 순서가 바뀌어도 같은 두 선수로 본다.
export function recordStarts(team: NbaTeam, box: BoxTeam) {
  const ids = box.players.filter(p => p.starter && p.sec > 0).map(p => p.id).sort();
  const starts = team.starts ??= {};
  for (let i = 0; i < ids.length - 1; i++) {
    const a = ids[i];
    if (!Object.hasOwn(starts, a)) Object.defineProperty(starts, a, { value: {}, enumerable: true, configurable: true });
    const row = starts[a];
    for (const b of ids.slice(i + 1)) {
      if (Object.hasOwn(row, b)) row[b]++;
      else Object.defineProperty(row, b, { value: 1, enumerable: true, writable: true, configurable: true });
    }
  }
}

export function retainPairs(team: NbaTeam) {
  if (!team.starts) return;
  const ids = new Set(team.players.map(p => p.id));
  for (const [a, row] of Object.entries(team.starts)) {
    for (const b of Object.keys(row)) if (!ids.has(b)) delete row[b];
    if (!ids.has(a) || !Object.keys(row).length) delete team.starts[a];
  }
}

export type Starts = Record<string, Record<string, number>>;
export function shared(starts: Starts | undefined, a: string, b: string) {
  return (a < b ? starts?.[a]?.[b] : starts?.[b]?.[a]) ?? 0;
}

// 다섯 명의 열 조합을 똑같이 반영한다. 한 조합당 82회까지만 효과를 준다.
export function cohesion(starts: Starts | undefined, five: { id: string }[]) {
  if (!starts || five.length < 5) return 0;
  let sum = 0;
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 5; j++)
    sum += Math.min(82, shared(starts, five[i].id, five[j].id));
  return sum / 820;
}
