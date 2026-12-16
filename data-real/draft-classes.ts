// 자동 생성 파일: node scripts/nba/build-data.ts
// 연도별 드래프트 풀 (1985~2026)을 한데 모은다. 풀은 구간별 파일(draft-YYYY-YYYY.ts)에 있다.
import type { DraftClass } from '../src/game/nba/types.ts';
import { DRAFT_1985_1990 } from './draft-1985-1990.ts';
import { DRAFT_1991_2000 } from './draft-1991-2000.ts';
import { DRAFT_2001_2010 } from './draft-2001-2010.ts';
import { DRAFT_2011_2020 } from './draft-2011-2020.ts';
import { DRAFT_2021_2026 } from './draft-2021-2026.ts';

export const DRAFT_CLASSES: Record<number, DraftClass> = { ...DRAFT_1985_1990, ...DRAFT_1991_2000, ...DRAFT_2001_2010, ...DRAFT_2011_2020, ...DRAFT_2021_2026 };
