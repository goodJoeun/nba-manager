// 지금 열린 세계 (RELEASE_PLAN.md 3.2절). 엔진 설정(applyNbaRules가 TUNING을 덮어쓰는 방식)과 같은 꼴의 모듈 전역이다:
// 게임을 시작하거나 세이브를 열기 전에 openWorld로 팩을 연다. 구단·문장·역사·드래프트 풀은 모두 여기서 읽는다.
import type { Conference, Division, FranchiseSpec, NbaName } from '../nba/types.ts';
import type { ClubLook, WorldFranchise, WorldPack } from './pack.ts';

interface OpenWorld {
  pack: WorldPack;
  byId: Record<string, WorldFranchise>;
}

let current: OpenWorld | null = null;

// 검증을 통과한 팩을 연다 (validate.ts). 같은 팩을 다시 열면 그대로 둔다
export function openWorld(pack: WorldPack) {
  if (current?.pack === pack) return;
  current = { pack, byId: Object.fromEntries(pack.franchises.map((f) => [f.id, f])) };
}

export function world(): WorldPack {
  if (!current) throw new Error('세계가 열리지 않았다: openWorld를 먼저 부른다');
  return current.pack;
}
export const worldOpen = () => current != null;
export const worldRef = () => ({ id: world().id, rev: world().rev });

// ---------- 구단 ----------

export function franchise(id: string): WorldFranchise {
  const f = current?.byId[id];
  if (!f) throw new Error(`이 세계에 없는 구단: ${id}`);
  return f;
}
export const hasFranchise = (id: string) => !!current?.byId[id];
export const franchises = () => world().franchises;
export const franchisesIn = (season: number) => world().franchises.filter((x) => x.from <= season);

// 그 시즌의 콘퍼런스·디비전
export function alignmentOf(x: FranchiseSpec, season: number): { conference: Conference; division: Division } {
  const moved = [...(x.align ?? [])].reverse().find((a) => a.season <= season);
  return moved ?? { conference: x.conference, division: x.division };
}

export const franchiseName = (x: FranchiseSpec, season: number, style: keyof NbaName = 'kr') => {
  const moved = [...(x.moves ?? [])].reverse().find((m) => m.season <= season);
  return `${(moved?.city ?? x.city)[style]} ${(moved?.name ?? x.name)[style]}`.trim();
};
// 짧은 이름 (구단 별칭만)
export const franchiseNick = (x: FranchiseSpec, season: number, style: keyof NbaName = 'kr') => {
  const moved = [...(x.moves ?? [])].reverse().find((m) => m.season <= season && m.name);
  return (moved?.name ?? x.name)[style];
};

// 그 시즌의 색과 약칭
export function lookOf(id: string, season: number): ClubLook {
  const x = current?.byId[id]?.look;
  if (!x) return { abbr: id, colors: ['#334155', '#94a3b8'] };
  let look: ClubLook = { abbr: x.abbr, colors: x.colors };
  for (const ch of x.changes ?? []) if (ch.season <= season) look = { abbr: ch.abbr ?? look.abbr, colors: ch.colors ?? look.colors };
  return look;
}

// ---------- 리그 ----------

// 화면의 리그 이름 (올 리그 팀, 리그 경력 …)
export const leagueShort = () => (current ? current.pack.league.short : '리그');
export const leagueName = (style: keyof NbaName = 'kr') => (current ? current.pack.league.name[style] : '리그');
export const startSeasonOf = () => world().startSeason;
export const realHistory = () => current?.pack.history ?? {};
export const hasHistory = () => !!current?.pack.history && Object.keys(current.pack.history).length > 0;
// 명세가 있는 마지막 드래프트 해 (그 뒤는 생성 선수). 처음부터 생성이면 시작 시즌
export const realUntil = () => world().realUntil ?? world().startSeason;
