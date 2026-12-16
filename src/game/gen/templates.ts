// 생성 선수의 본 표 (RELEASE_PLAN.md 4.2절). scripts/release/build-templates.ts가 실제 드래프트에서 이름 없이 뽑아 templates.json으로 쓴다.
// 지명 순위(pick, 미지명이면 없다)마다의 수준·전성기·나이·곡선·개성의 묶음이다. 실제 선수를 되짚을 수 없게 이웃과 섞고 흔들었다.
import type { AgeTendency } from '../nba/types.ts';
import type { Ratings, TraitKey } from '../types.ts';
import data from './templates.json' with { type: 'json' };

export interface Template {
  year: number; // 본이 나온 해 (그해 미지명 수와 '아직 다 크지 않은' 선수의 나이를 셈한다)
  pick?: number; // 지명 순위 (미지명이면 없다)
  pos: number; age: number; level: number; peak: number; peakAge: number; declineAge: number; consistency: number;
  tweaks: Partial<Ratings>;
  ceiling?: number; shortfall?: 'injury' | 'other';
  late?: number; // 지명되고도 이만큼 늦게 리그에 왔다
  blk?: number; grow?: number[]; ball?: [number, number];
  shots?: number; steals?: number; threes?: number; fouls?: number; byAge?: AgeTendency;
  outlook?: number[]; hope?: number; // 아직 다 크지 않았던 본: 그 뒤 닿을 전성기의 분포 (pool.ts settle)
  trait?: TraitKey;
}
export interface TemplateTable {
  ref: [number, number];
  rows: Template[];
  undrafted: number[]; // 해마다 미지명으로 리그에 온 수
  curves: [number, number, number, number][]; // [드래프트 나이, 전성기, 전성기 나이, 하락 나이]
}

export const TEMPLATES = data as unknown as TemplateTable;
