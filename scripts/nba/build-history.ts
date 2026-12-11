// 사용법: node scripts/nba/build-history.ts
// 실제 역사의 시즌마다 우승 구단, MVP, 올-NBA, 우승 구단에서 뛴 선수를 src/game/nba/data/history.ts로 쓴다.
// 기록실의 결산(src/game/nba/records.ts)이 이 세계와 견준다. 시즌은 시작한 해다 (1984 = 1984-85).
//   - 우승 구단은 데이터에 없어 손으로 적는다 (아래 CHAMPIONS). 2025-26은 뉴욕이 샌안토니오를 4-1로 이겼다 (2026-06-13)
//   - MVP: data-src/awards.csv에서 그 시즌 득표율이 가장 높은 선수. 올-NBA: allNba1~3
//   - 우승 구단의 선수: data-src/seasons.csv에서 그 시즌 마지막 구단이 우승 구단이고 정규 시즌에 뛴 선수
// 수상 자료가 없는 시즌(지금은 2025-26)은 MVP·올-NBA를 비운다.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCsv } from './csv.ts';

const DATA = join(import.meta.dirname, '../../data-src');
const OUT = join(import.meta.dirname, '../../src/game/nba/data/history.ts');

// 우승 구단 (구단 id는 franchises.ts의 것: 오클라호마시티는 SEA)
const CHAMPIONS: Record<number, string> = {
  1984: 'LAL', 1985: 'BOS', 1986: 'LAL', 1987: 'LAL', 1988: 'DET', 1989: 'DET', 1990: 'CHI', 1991: 'CHI', 1992: 'CHI', 1993: 'HOU', 1994: 'HOU',
  1995: 'CHI', 1996: 'CHI', 1997: 'CHI', 1998: 'SAS', 1999: 'LAL', 2000: 'LAL', 2001: 'LAL', 2002: 'SAS', 2003: 'DET', 2004: 'SAS', 2005: 'MIA',
  2006: 'SAS', 2007: 'BOS', 2008: 'LAL', 2009: 'LAL', 2010: 'DAL', 2011: 'MIA', 2012: 'MIA', 2013: 'SAS', 2014: 'GSW', 2015: 'CLE', 2016: 'GSW',
  2017: 'GSW', 2018: 'TOR', 2019: 'LAL', 2020: 'MIL', 2021: 'GSW', 2022: 'DEN', 2023: 'BOS', 2024: 'SEA', 2025: 'NYK',
};

function build() {
  const awards = readCsv(join(DATA, 'awards.csv'));
  const seasons = readCsv(join(DATA, 'seasons.csv'));
  const lines: string[] = [
    '// 자동 생성 파일: node scripts/nba/build-history.ts',
    '// 손으로 고치지 않는다. 우승 구단은 그 스크립트의 CHAMPIONS, 수상과 선수는 data-src/awards.csv·seasons.csv에서 온다.',
    '// 실제 역사의 시즌마다 (시작한 해, 1984 = 1984-85): 우승 구단, MVP, 올-NBA 1~3팀, 우승 구단에서 정규 시즌을 뛴 선수.',
    '// 선수는 data-src의 id(실존 선수의 realId)다. 수상 자료가 없는 시즌은 mvp가 없고 allNba가 비어 있다.',
    '',
    'export interface RealSeason { champion: string; mvp?: string; allNba: string[][]; titles: string[] }',
    '',
    'export const REAL_SEASONS: Record<number, RealSeason> = {',
  ];
  for (const [key, champion] of Object.entries(CHAMPIONS)) {
    const season = Number(key);
    const of = (award: string) => awards.filter((a) => Number(a.season) === season && a.award === award);
    const mvp = of('mvp').sort((a, b) => Number(b.value) - Number(a.value))[0]?.id;
    const allNba = [1, 2, 3].map((k) => of(`allNba${k}`).map((a) => a.id).sort());
    const titles = seasons.filter((s) => Number(s.season) === season && Number(s.g) > 0 && (s.teams || s.team).split('/').at(-1) === champion).map((s) => s.id).sort();
    if (titles.length < 8) throw new Error(`${season} ${champion}: 우승 구단의 선수가 ${titles.length}명뿐이다`);
    const q = (ids: string[]) => `[${ids.map((x) => `'${x}'`).join(', ')}]`;
    const nba = allNba.some((t) => t.length) ? `[${allNba.map(q).join(', ')}]` : '[]';
    lines.push(`  ${season}: { champion: '${champion}', ${mvp ? `mvp: '${mvp}', ` : ''}allNba: ${nba}, titles: ${q(titles)} },`);
  }
  lines.push('};', '');
  writeFileSync(OUT, lines.join('\n'));
  console.log(`${OUT}: ${Object.keys(CHAMPIONS).length}시즌`);
}

build();
