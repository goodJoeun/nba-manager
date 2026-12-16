// 1984-85 시즌의 23개 구단과, 그 뒤에 리그에 들어오는 창단 구단. 연고지 이전·개명·디비전 재편은 시즌별로 적는다.
// 구단 id는 연고지를 옮기거나 이름을 바꿔도 그대로다 (예: SEA는 2008년부터 오클라호마시티 선더).
import type { Conference, Division, FranchiseSpec, NbaName } from '../src/game/nba/types.ts';

const n = (kr: string, en: string): NbaName => ({ kr, en });
const f = (id: string, city: NbaName, name: NbaName, conference: Conference, division: Division, extra: Partial<FranchiseSpec> = {}): FranchiseSpec =>
  ({ id, city, name, conference, division, from: 1984, ...extra });
const at = (season: number, conference: Conference, division: Division) => ({ season, conference, division });

export const FRANCHISES: FranchiseSpec[] = [
  // 동부 · 애틀랜틱
  f('BOS', n('보스턴', 'Boston'), n('셀틱스', 'Celtics'), 'east', 'atlantic'),
  f('PHI', n('필라델피아', 'Philadelphia'), n('세븐티식서스', '76ers'), 'east', 'atlantic'),
  f('NJN', n('뉴저지', 'New Jersey'), n('네츠', 'Nets'), 'east', 'atlantic', { moves: [{ season: 2012, city: n('브루클린', 'Brooklyn') }] }),
  f('WSB', n('워싱턴', 'Washington'), n('불리츠', 'Bullets'), 'east', 'atlantic', {
    moves: [{ season: 1997, city: n('워싱턴', 'Washington'), name: n('위저즈', 'Wizards') }], align: [at(2004, 'east', 'southeast')],
  }),
  f('NYK', n('뉴욕', 'New York'), n('닉스', 'Knicks'), 'east', 'atlantic'),
  // 동부 · 센트럴
  f('MIL', n('밀워키', 'Milwaukee'), n('벅스', 'Bucks'), 'east', 'central'),
  f('DET', n('디트로이트', 'Detroit'), n('피스톤스', 'Pistons'), 'east', 'central'),
  f('CHI', n('시카고', 'Chicago'), n('불스', 'Bulls'), 'east', 'central'),
  f('CLE', n('클리블랜드', 'Cleveland'), n('캐벌리어스', 'Cavaliers'), 'east', 'central'),
  f('ATL', n('애틀랜타', 'Atlanta'), n('호크스', 'Hawks'), 'east', 'central', { align: [at(2004, 'east', 'southeast')] }),
  f('IND', n('인디애나', 'Indiana'), n('페이서스', 'Pacers'), 'east', 'central'),
  // 서부 · 미드웨스트
  f('DEN', n('덴버', 'Denver'), n('너기츠', 'Nuggets'), 'west', 'midwest', { align: [at(2004, 'west', 'northwest')] }),
  f('HOU', n('휴스턴', 'Houston'), n('로키츠', 'Rockets'), 'west', 'midwest', { align: [at(2004, 'west', 'southwest')] }),
  f('DAL', n('댈러스', 'Dallas'), n('매버릭스', 'Mavericks'), 'west', 'midwest', { align: [at(2004, 'west', 'southwest')] }),
  f('SAS', n('샌안토니오', 'San Antonio'), n('스퍼스', 'Spurs'), 'west', 'midwest', { align: [at(2004, 'west', 'southwest')] }),
  f('UTA', n('유타', 'Utah'), n('재즈', 'Jazz'), 'west', 'midwest', { align: [at(2004, 'west', 'northwest')] }),
  f('KCK', n('캔자스시티', 'Kansas City'), n('킹스', 'Kings'), 'west', 'midwest', {
    moves: [{ season: 1985, city: n('새크라멘토', 'Sacramento') }], align: [at(1988, 'west', 'pacific')],
  }),
  // 서부 · 퍼시픽
  f('LAL', n('LA', 'Los Angeles'), n('레이커스', 'Lakers'), 'west', 'pacific'),
  f('POR', n('포틀랜드', 'Portland'), n('트레일블레이저스', 'Trail Blazers'), 'west', 'pacific', { align: [at(2004, 'west', 'northwest')] }),
  f('PHX', n('피닉스', 'Phoenix'), n('선즈', 'Suns'), 'west', 'pacific'),
  f('SEA', n('시애틀', 'Seattle'), n('슈퍼소닉스', 'SuperSonics'), 'west', 'pacific', {
    moves: [{ season: 2008, city: n('오클라호마시티', 'Oklahoma City'), name: n('선더', 'Thunder') }], align: [at(2004, 'west', 'northwest')],
  }),
  f('LAC', n('LA', 'Los Angeles'), n('클리퍼스', 'Clippers'), 'west', 'pacific'),
  f('GSW', n('골든스테이트', 'Golden State'), n('워리어스', 'Warriors'), 'west', 'pacific'),

  // 창단 구단 (from 시즌 직전에 확장 드래프트). 처음 몇 해는 콘퍼런스를 옮겨 다녔다
  f('CHH', n('샬럿', 'Charlotte'), n('호니츠', 'Hornets'), 'east', 'atlantic', {
    from: 1988,
    moves: [{ season: 2002, city: n('뉴올리언스', 'New Orleans') }, { season: 2013, city: n('뉴올리언스', 'New Orleans'), name: n('펠리컨스', 'Pelicans') }],
    align: [at(1989, 'west', 'midwest'), at(1990, 'east', 'central'), at(2004, 'west', 'southwest')],
  }),
  f('MIA', n('마이애미', 'Miami'), n('히트', 'Heat'), 'west', 'midwest', { from: 1988, align: [at(1989, 'east', 'atlantic'), at(2004, 'east', 'southeast')] }),
  f('ORL', n('올랜도', 'Orlando'), n('매직', 'Magic'), 'east', 'central', {
    from: 1989, align: [at(1990, 'west', 'midwest'), at(1991, 'east', 'atlantic'), at(2004, 'east', 'southeast')],
  }),
  f('MIN', n('미네소타', 'Minnesota'), n('팀버울브스', 'Timberwolves'), 'west', 'midwest', { from: 1989, align: [at(2004, 'west', 'northwest')] }),
  f('TOR', n('토론토', 'Toronto'), n('랩터스', 'Raptors'), 'east', 'central', { from: 1995, align: [at(2004, 'east', 'atlantic')] }),
  f('VAN', n('밴쿠버', 'Vancouver'), n('그리즐리스', 'Grizzlies'), 'west', 'midwest', {
    from: 1995, moves: [{ season: 2001, city: n('멤피스', 'Memphis') }], align: [at(2004, 'west', 'southwest')],
  }),
  f('CHA', n('샬럿', 'Charlotte'), n('밥캐츠', 'Bobcats'), 'east', 'southeast', { from: 2004, moves: [{ season: 2014, city: n('샬럿', 'Charlotte'), name: n('호니츠', 'Hornets') }] }),
];

export const FRANCHISE = Object.fromEntries(FRANCHISES.map((x) => [x.id, x])) as Record<string, FranchiseSpec>;
export const franchisesIn = (season: number) => FRANCHISES.filter((x) => x.from <= season);

// 그 시즌의 콘퍼런스·디비전
export function alignmentOf(x: FranchiseSpec, season: number): { conference: Conference; division: Division } {
  const moved = [...(x.align ?? [])].reverse().find((a) => a.season <= season);
  return moved ?? { conference: x.conference, division: x.division };
}

export const franchiseName = (x: FranchiseSpec, season: number, style: keyof NbaName = 'kr') => {
  const moved = [...(x.moves ?? [])].reverse().find((m) => m.season <= season);
  return `${(moved?.city ?? x.city)[style]} ${(moved?.name ?? x.name)[style]}`;
};
// 짧은 이름 (구단 별칭만): 셀틱스, 선더 …
export const franchiseNick = (x: FranchiseSpec, season: number, style: keyof NbaName = 'kr') => {
  const moved = [...(x.moves ?? [])].reverse().find((m) => m.season <= season && m.name);
  return (moved?.name ?? x.name)[style];
};
