// 실제 팩: 이 폴더의 실제 데이터(구단·색·1984-85 개막 로스터·드래프트 풀·역사)를 세계 팩 하나로 묶는다 (RELEASE_PLAN.md 3절).
// 앱에는 싣지 않는다. 확인·시뮬레이션·밸런스 스크립트가 이 팩을 열고(scripts/lib/real-world.ts),
// `node scripts/release/export-real-pack.ts`가 JSON 파일로 내보내 본인 기기에서만 불러와 쓴다.
import type { WorldPack } from '../src/game/world/pack.ts';
import { LOOKS } from './colors.ts';
import { DRAFT_CLASSES } from './draft-classes.ts';
import { FRANCHISES } from './franchises.ts';
import { REAL_SEASONS } from './history.ts';
import { ROSTERS_1984 } from './rosters-1984.ts';

// 1984년의 구단 수준(전통): 그때까지의 우승과 인기. 나머지는 50
export const TRADITION: Record<string, number> = { BOS: 95, LAL: 92, PHI: 82, NYK: 75, MIL: 70, POR: 62, SEA: 60, WSB: 60, GSW: 58, DET: 55, CHI: 55, HOU: 55, PHX: 55, ATL: 52, SAS: 52, DEN: 50 };

let cache: WorldPack | null = null;
export function realPack(): WorldPack {
  return (cache ??= {
    format: 'hoop-world', version: 1, id: 'real-1984', rev: 1,
    title: { kr: '실제 리그 1984', en: 'Real League 1984' },
    league: { name: { kr: 'NBA', en: 'NBA' }, short: 'NBA' },
    startSeason: 1984, realUntil: Math.max(...Object.keys(DRAFT_CLASSES).map(Number)), lastSeason: 2026,
    franchises: FRANCHISES.map((f) => ({ ...f, ...(TRADITION[f.id] != null ? { tradition: TRADITION[f.id] } : {}), ...(LOOKS[f.id] ? { look: LOOKS[f.id] } : {}) })),
    rosters: ROSTERS_1984,
    draftClasses: DRAFT_CLASSES,
    history: REAL_SEASONS,
  });
}
