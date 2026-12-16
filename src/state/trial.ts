// 시험판 (RELEASE_PLAN.md 10절 시험판 단계). 주소에 ?trial이 있으면 새 게임이 1984-85 대신 2026-27 개막의 세계에서 시작한다.
// 세계는 scripts/trial/make-world.ts가 만든 public/trial/world-2026.json이다: 실제 팩의 세계를 2026년까지 돌리고 이름을 바꿨다. 출시에는 쓰지 않는다.
import { resumeNbaCareer } from '@/game/nba/league';
import { goalFor } from '@/game/nba/owner';
import type { NbaCareer } from '@/game/nba/types';

export const trialMode = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('trial');

let cache: Promise<NbaCareer | null> | null = null;
// 시험판 세계 (부를 때마다 새 사본). 파일이 없으면 null
export function trialWorld(): Promise<NbaCareer | null> {
  cache ??= fetch('/trial/world-2026.json').then((r) => (r.ok ? (r.json() as Promise<NbaCareer>) : null)).catch(() => null);
  return cache.then((c) => (c ? structuredClone(c) : null));
}

// 시험판 세계에서 구단 하나를 맡는다 (league.ts createNbaCareer가 시작할 때 하는 일 가운데 감독에 묶인 것)
export function adoptTrial(c: NbaCareer, teamId: string, firing: boolean): NbaCareer {
  resumeNbaCareer(c); // 엔진 설정(시대 양상, 리그 평균)을 이 세계의 것으로
  c.userTeamId = teamId;
  if (firing) c.firing = true;
  c.goal = goalFor(c, teamId);
  return c;
}
