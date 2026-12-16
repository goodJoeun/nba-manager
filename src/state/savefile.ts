// 세이브 파일 (RELEASE_PLAN.md 5.3절): 칸의 세이브를 파일 하나로 묶고, 파일을 읽어 검사하고, 옛 세이브를 올려 읽는다.
// 화면(useGame.ts)과 확인 스크립트(scripts/check/save-check.ts)가 함께 쓰므로 React와 저장소를 모른다.
// 파일은 JSON 그대로다 (사용자가 열어 볼 수 있다). 머리(format·version·app·pack·summary)가 앞에 온다.
// 기본 세계가 아닌 세계로 시작한 세이브는 그 팩을 함께 담아, 다른 기기에서 팩 없이도 열린다
import type { NbaCareer } from '../game/nba/types.ts';
import type { News } from './news.ts';
import type { WorldPack } from '../game/world/pack.ts';
import { BRAND } from '../platform/brand.ts';

export const SAVE_VERSION = 1; // 세이브 파일 형식의 판 (커리어의 판은 NbaCareer.version)
export const CAREER_VERSION = 2;

export interface SaveSummary { teamId: string; season: number; team: string; when: string; world?: string }
export interface SaveFile {
  format: string; version: number; app: string; savedAt: string;
  pack: { id: string; rev: number };
  summary?: SaveSummary;
  career: NbaCareer; inbox: News[];
  packData?: WorldPack;
}

// 팩이 생기기 전(커리어 version 1)의 세이브는 실제 팩(real-1984)으로 시작했다
export const packOfCareer = (c: NbaCareer) => c.pack ?? { id: 'real-1984', rev: 1 };

// 옛 커리어를 지금 판으로 한 단계씩 올린다 (1 → 2: 시작한 세계를 적는다). 이미 지금 판이면 그대로
const UPGRADES: Record<number, (c: NbaCareer) => void> = {
  1: (c) => { c.pack = packOfCareer(c); },
};
export function upgradeCareer(c: NbaCareer): NbaCareer {
  let v = c.version ?? 1;
  while (v < CAREER_VERSION) { UPGRADES[v]?.(c); v++; }
  c.version = CAREER_VERSION as NbaCareer['version'];
  return c;
}

export function makeSaveFile(career: NbaCareer, inbox: News[], summary?: SaveSummary, packData?: WorldPack): SaveFile {
  return { format: BRAND.saveFormat, version: SAVE_VERSION, app: BRAND.version, savedAt: new Date().toISOString(), pack: packOfCareer(career), ...(summary ? { summary } : {}), career, inbox, ...(packData ? { packData } : {}) };
}

export type SaveRead = { ok: true; file: SaveFile } | { ok: false; error: string };
// 파일의 글을 읽어 세이브인지 보고, 커리어를 지금 판으로 올린다. 팩이 있는지는 부르는 쪽이 본다
export function readSaveFile(text: string): SaveRead {
  let d: Partial<SaveFile> & { pack?: unknown };
  try { d = JSON.parse(text); } catch { return { ok: false, error: 'JSON으로 읽지 못했습니다. 파일이 깨졌거나 세이브 파일이 아닙니다' }; }
  if (!d || d.format !== BRAND.saveFormat) return { ok: false, error: '세이브 파일이 아닙니다' };
  if (typeof d.version !== 'number' || d.version > SAVE_VERSION) return { ok: false, error: `더 새 판의 게임이 만든 세이브입니다 (파일 형식 ${d.version}). 게임을 업데이트해 주세요` };
  const c = d.career;
  if (!c || typeof c !== 'object' || !c.userTeamId || !c.teams || typeof c.season !== 'number') return { ok: false, error: '세이브에 게임이 들어 있지 않습니다' };
  if ((c.version ?? 1) > CAREER_VERSION) return { ok: false, error: '더 새 판의 게임이 만든 세이브입니다. 게임을 업데이트해 주세요' };
  // 앞선 판의 파일은 팩을 'pack'에 담았다 (이 판은 머리의 pack이 {id, rev}이고 팩은 packData에 있다)
  const packData = d.packData ?? (d.pack && typeof d.pack === 'object' && 'franchises' in (d.pack as object) ? (d.pack as WorldPack) : undefined);
  upgradeCareer(c);
  return { ok: true, file: { ...(d as SaveFile), career: c, inbox: Array.isArray(d.inbox) ? d.inbox : [], pack: packOfCareer(c), ...(packData ? { packData } : {}) } };
}

// 세이브를 열기 전에: 시작한 세계의 팩이 없으면 그 까닭 (있으면 null). 화면과 save-check가 같은 문구를 쓴다
export function missingPack(c: NbaCareer, has: (id: string) => boolean): string | null {
  const ref = packOfCareer(c);
  return has(ref.id) ? null : `이 세이브는 '${ref.id}' 세계로 시작했는데, 그 팩이 없습니다. 세계 고르기에서 그 팩을 파일로 불러온 뒤 다시 열어 주세요`;
}
