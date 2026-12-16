// 세계 팩의 모양 (RELEASE_PLAN.md 3.1절). 구단과 선수는 팩에서 오고, 게임 로직은 이름이 진짜인지 모른다.
// 팩은 JSON 파일 하나다. 앱에는 가상 세계(worlds/default.pack.json)만 싣고, 사용자는 팩을 불러오고 내보내고 고칠 수 있다.
import type { Contract, DraftClass, FranchiseSpec, NbaCareer, NbaName, RosterSpec } from '../nba/types.ts';

export const PACK_FORMAT = 'hoop-world';
export const PACK_VERSION = 1;

// 구단 문장을 그리는 색 두 가지와 약칭. season부터 바뀐다 (연고지 이전·개명)
export interface ClubLook { abbr: string; colors: [string, string] }
export interface LookSpec extends ClubLook { changes?: ({ season: number } & Partial<ClubLook>)[] }

// 팩의 구단: 구단 명세(types.ts FranchiseSpec)에 구단 수준(tradition, 0~100, 없으면 50)과 겉모습(look)이 함께 있다
export type WorldFranchise = FranchiseSpec;

// 팩의 개막 로스터 선수: 계약을 적을 수 있다. 없으면 시작할 때 나이·수준으로 정한다 (league.ts createNbaCareer)
export interface PackRoster extends RosterSpec { contract?: Contract }

// 실제 역사의 한 시즌 (있으면 기록실의 '실제와 견주기'가 켜진다)
export interface RealSeason { champion: string; mvp?: string; allNba: string[][]; titles: string[] }

export type EraAdjust = NbaCareer['era'];

export interface WorldPack {
  format: typeof PACK_FORMAT;
  version: number; // 형식의 판. 옛 판은 불러올 때 올려 읽는다 (upgradePack)
  id: string; // 세이브가 이 값으로 팩을 찾는다
  rev: number; // 같은 팩을 고친 횟수
  title: NbaName;
  league: { name: NbaName; short: string }; // 화면의 '올 리그 팀' 같은 문구가 쓴다 (short: 약칭)
  startSeason: number; // 시작 시즌 (2026 = 2026-27)
  realUntil?: number; // 명세가 있는 마지막 드래프트 해. 그 뒤는 생성 선수. 없으면 처음부터 생성
  lastSeason?: number; // 결산에서 멈추는 시즌. 없으면 멈추지 않는다
  era?: EraAdjust; // 시작할 때의 시대 보정. 없으면 기본값
  franchises: WorldFranchise[];
  rosters: PackRoster[];
  freeAgents?: PackRoster[]; // 개막 때 소속 구단이 없는 선수 (teamId는 보지 않는다). 계약은 1년, 연봉은 요구 연봉
  draftClasses?: Record<number, DraftClass>;
  history?: Record<number, RealSeason>;
  note?: string; // 만든 사람이 남기는 말 (세계 고르기에 보인다)
  seed?: number; // 생성기로 만든 세계: 만들 때의 시드
}

// 옛 판의 팩을 지금 판으로. 판이 오를 때마다 한 단계씩 더한다 (1 → 2 → …)
const UPGRADES: Record<number, (p: WorldPack) => WorldPack> = {};
export function upgradePack(pack: WorldPack): WorldPack {
  let p = pack;
  while (p.version < PACK_VERSION) {
    const up = UPGRADES[p.version];
    if (!up) break;
    p = { ...up(p), version: p.version + 1 };
  }
  return p;
}
