// 구단 문장을 그리는 색 두 가지와 약칭 (16절 9번: 문장은 구단 색으로 코드에서 만든다, scripts/assets/crests.ts).
// 연고지를 옮기거나 이름을 바꾸면 색과 약칭도 바뀐다 (season부터). public/crests/<id>.svg (또는 .webp)가 있으면 화면은 그 파일을 쓴다
export interface ClubLook { abbr: string; colors: [string, string] }
interface LookSpec extends ClubLook { changes?: ({ season: number } & Partial<ClubLook>)[] }

const L = (abbr: string, main: string, accent: string, changes?: LookSpec['changes']): LookSpec => ({ abbr, colors: [main, accent], changes });

export const LOOKS: Record<string, LookSpec> = {
  BOS: L('BOS', '#007A33', '#BA9653'),
  PHI: L('PHI', '#006BB6', '#ED174C'),
  NJN: L('NJN', '#002A60', '#CD1041', [{ season: 2012, abbr: 'BKN', colors: ['#000000', '#A1A1A4'] }]),
  WSB: L('WSB', '#002B5C', '#E31837', [{ season: 1997, abbr: 'WAS' }]),
  NYK: L('NYK', '#006BB6', '#F58426'),
  MIL: L('MIL', '#00471B', '#EEE1C6'),
  DET: L('DET', '#C8102E', '#1D42BA'),
  CHI: L('CHI', '#CE1141', '#000000'),
  CLE: L('CLE', '#860038', '#FDBB30'),
  ATL: L('ATL', '#E03A3E', '#C1D32F'),
  IND: L('IND', '#002D62', '#FDBB30'),
  DEN: L('DEN', '#0E2240', '#FEC524'),
  HOU: L('HOU', '#CE1141', '#FDB927'),
  DAL: L('DAL', '#00538C', '#B8C4CA'),
  SAS: L('SAS', '#000000', '#C4CED4'),
  UTA: L('UTA', '#002B5C', '#F9A01B'),
  KCK: L('KCK', '#5A2D81', '#63727A', [{ season: 1985, abbr: 'SAC' }]),
  LAL: L('LAL', '#552583', '#FDB927'),
  POR: L('POR', '#E03A3E', '#000000'),
  PHX: L('PHX', '#1D1160', '#E56020'),
  SEA: L('SEA', '#00653A', '#FFC200', [{ season: 2008, abbr: 'OKC', colors: ['#007AC1', '#EF3B24'] }]),
  LAC: L('LAC', '#C8102E', '#1D428A'),
  GSW: L('GSW', '#1D428A', '#FFC72C'),
  CHH: L('CHH', '#00788C', '#1D1160', [{ season: 2002, abbr: 'NOH' }, { season: 2013, abbr: 'NOP', colors: ['#0C2340', '#85714D'] }]),
  MIA: L('MIA', '#98002E', '#F9A01B'),
  ORL: L('ORL', '#0077C0', '#C4CED4'),
  MIN: L('MIN', '#0C2340', '#78BE20'),
  TOR: L('TOR', '#CE1141', '#000000'),
  VAN: L('VAN', '#00B2A9', '#BC7844', [{ season: 2001, abbr: 'MEM', colors: ['#5D76A9', '#12173F'] }]),
  CHA: L('CHA', '#F26532', '#2A5491', [{ season: 2014, colors: ['#1D1160', '#00788C'] }]),
};

// 그 시즌의 색과 약칭
export function lookOf(id: string, season: number): ClubLook {
  const x = LOOKS[id];
  if (!x) return { abbr: id, colors: ['#334155', '#94a3b8'] };
  let look: ClubLook = { abbr: x.abbr, colors: x.colors };
  for (const ch of x.changes ?? []) if (ch.season <= season) look = { abbr: ch.abbr ?? look.abbr, colors: ch.colors ?? look.colors };
  return look;
}
