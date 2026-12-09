// 시즌 기록 한 줄에서 능력치 환산에 쓰는 지표를 뽑는다. extract.ts(리그 기준값)와 build-data.ts(선수별 값)가 같은 식을 쓴다.
import { num, type Row } from './csv.ts';

// 원본 포지션 -> 게임 포지션 (1 PG ~ 5 C). 'SG-SF'처럼 둘이면 앞의 것
const POS: Record<string, number> = { PG: 1, SG: 2, SF: 3, PF: 4, C: 5, G: 2, F: 3 };
export const posOf = (s: string) => POS[(s ?? '').split('-')[0]] ?? 3;

// seasons.csv 한 줄의 숫자 칸
export const SEASON_NUMS = [
  'age', 'pos', 'g', 'gs', 'mp', 'fg2m', 'fg2a', 'fg3m', 'fg3a', 'ftm', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pts',
  'orbp', 'drbp', 'trbp', 'astp', 'stlp', 'blkp', 'tovp', 'usgp', 'obpm', 'dbpm', 'ws', 'dws',
] as const;
export type SeasonLine = { id: string; season: number; team: string; teams: string } & Record<(typeof SEASON_NUMS)[number], number | null>;

export const toLine = (r: Row): SeasonLine => {
  const line = { id: r.id, season: Number(r.season), team: r.team, teams: r.teams } as SeasonLine;
  for (const k of SEASON_NUMS) line[k] = num(r[k]);
  return line;
};

const per36 = (v: number | null, mp: number) => (v == null || mp <= 0 ? null : (36 * v) / mp);
const ratio = (a: number | null, b: number | null) => (a == null || b == null || b <= 0 ? null : a / b);

// 지표 이름 -> 값. 기록이 없던 시대(1970년대의 스틸·블록·턴오버 등)는 null
export function derive(s: SeasonLine) {
  const mp = s.mp ?? 0;
  const fga = (s.fg2a ?? 0) + (s.fg3a ?? 0);
  const ts = s.pts != null && fga + (s.fta ?? 0) > 0 ? s.pts / (2 * (fga + 0.44 * (s.fta ?? 0))) : null;
  return {
    pts36: per36(s.pts, mp), orb36: per36(s.orb, mp), drb36: per36(s.drb, mp), ast36: per36(s.ast, mp),
    stl36: per36(s.stl, mp), blk36: per36(s.blk, mp), tov36: per36(s.tov, mp), pf36: per36(s.pf, mp),
    fga36: per36(fga, mp), fta36: per36(s.fta, mp), fg3a36: per36(s.fg3a, mp),
    fg2p: ratio(s.fg2m, s.fg2a), ftp: ratio(s.ftm, s.fta), fg3p: ratio(s.fg3m, s.fg3a), ts,
    ftr: ratio(s.fta, fga), par3: ratio(s.fg3a, fga), astTov: s.ast != null && s.tov != null ? s.ast / (s.tov + 1) : null,
    orbp: s.orbp, drbp: s.drbp, trbp: s.trbp, astp: s.astp, stlp: s.stlp, blkp: s.blkp, tovp: s.tovp, usgp: s.usgp,
    obpm: s.obpm, dbpm: s.dbpm, bpm: s.obpm != null && s.dbpm != null ? s.obpm + s.dbpm : null,
    ws48: s.ws != null && mp > 0 ? (48 * s.ws) / mp : null, dws48: s.dws != null && mp > 0 ? (48 * s.dws) / mp : null,
    mpg: s.g ? mp / s.g : null, g: s.g,
  };
}
export type Derived = ReturnType<typeof derive>;
export type StatKey = keyof Derived;
export const STAT_KEYS = Object.keys(derive({ id: '', season: 0, team: '', teams: '' } as SeasonLine)) as StatKey[];

// 리그 기준값을 잴 때 넣는 선수: 한 시즌 출전 시간이 이만큼은 되는 로테이션 선수
export const LEAGUE_MIN_MP = 500;
