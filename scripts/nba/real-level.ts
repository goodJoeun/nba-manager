// 사용법: node scripts/nba/real-level.ts — data-src/seasons.csv에서 아래 두 표를 다시 잰다 (값이 바뀌면 표를 고친다)
// 실제 역사의 리그 수준. 시즌마다 그 시즌 기록 하나로 셈한 종합(build-data.ts targetOvr)으로 잰다.
//   TEAM_TOP8: 구단마다 상위 8명 평균의 구단 평균. 경기 결과를 정하는 '구단의 전력'이 리그 전체로 어디쯤인지 (확장으로 선수가 나뉘는 효과가 들어 있다)
//   TOP_184: 그 시즌 300분 넘게 뛴 선수 가운데 상위 184명(1984-85 구단 23개 × 8명)의 평균. 구단 수와 상관없이 같은 사람 수로 잰 리그의 수준
// 이 세계가 이 표의 '1984년부터의 변화'를 따라가는지를 scripts/check/nba-league-check.ts, nba-aging-check.ts가 본다.
// 실제 역사에서 구단의 전력은 2016년까지 72.0~72.8로 평평하고, 상위 184명은 리그가 커지며 선수층이 두꺼워져 40년에 3쯤 오른다.
import { readCsv } from './csv.ts';
import { toLine, type SeasonLine } from './stats.ts';
import { targetOvr } from './build-data.ts';

export const TEAM_TOP8: Record<number, number> = {
  1984: 72.4, 1985: 72.5, 1986: 72.0, 1987: 72.1, 1988: 72.1, 1989: 72.1, 1990: 72.3, 1991: 72.3, 1992: 72.3, 1993: 72.4,
  1994: 72.8, 1995: 72.6, 1996: 72.4, 1997: 72.8, 1998: 71.6, 1999: 72.4, 2000: 72.6, 2001: 72.6, 2002: 72.5, 2003: 72.6,
  2004: 72.5, 2005: 72.3, 2006: 72.9, 2007: 72.6, 2008: 72.6, 2009: 72.5, 2010: 72.6, 2011: 72.5, 2012: 72.8, 2013: 72.7,
  2014: 72.9, 2015: 72.6, 2016: 72.5, 2017: 73.0, 2018: 73.0, 2019: 72.7, 2020: 73.1, 2021: 73.4, 2022: 73.2, 2023: 73.2,
  2024: 73.3, 2025: 73.3,
};
export const TOP_184: Record<number, number> = {
  1984: 72.6, 1985: 72.7, 1986: 72.3, 1987: 72.3, 1988: 73.1, 1989: 73.9, 1990: 73.9, 1991: 73.9, 1992: 74.1, 1993: 74.2,
  1994: 74.5, 1995: 74.9, 1996: 74.8, 1997: 75.2, 1998: 73.8, 1999: 74.7, 2000: 74.8, 2001: 74.8, 2002: 74.8, 2003: 74.8,
  2004: 75.1, 2005: 74.8, 2006: 75.3, 2007: 75.2, 2008: 75.1, 2009: 75.0, 2010: 74.9, 2011: 75.1, 2012: 75.2, 2013: 75.0,
  2014: 75.2, 2015: 74.9, 2016: 74.7, 2017: 75.1, 2018: 75.3, 2019: 74.9, 2020: 75.3, 2021: 75.6, 2022: 75.5, 2023: 75.5,
  2024: 75.8, 2025: 75.6,
};

// 1984년부터의 변화. 표가 없는 시즌(2026~)은 마지막 해의 값을 쓴다.
// 1998-99는 직장 폐쇄로 50경기만 치러, 그 해 기록으로 셈한 종합이 한 해만 1 넘게 떨어졌다가 이듬해 돌아온다 (능력이 아니라 기록의 탓).
// 그 해는 앞뒤 해의 평균으로 견준다
export const SHORTENED = [1998];
const at = (t: Record<number, number>, s: number) => (SHORTENED.includes(s) ? (t[s - 1] + t[s + 1]) / 2 : t[Math.min(s, Math.max(...Object.keys(t).map(Number)))]);
export const realChange = (t: Record<number, number>, season: number) => at(t, season) - t[1984];

function main() {
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const lines = readCsv('data-src/seasons.csv').map(toLine);
  // 가장 마지막 해는 받아 온 때에 시즌 중이라 뺀다
  const all = [...new Set(lines.map((l) => l.season))].sort((a, b) => a - b);
  const seasons = all.filter((s) => s >= 1984 && s < all.at(-1)!);
  const ovr = (l: SeasonLine) => targetOvr(l.id, [{ s: l, w: 1 }]).ovr;
  const top8: string[] = [], top184: string[] = [];
  for (const season of seasons) {
    const ls = lines.filter((l) => l.season === season);
    const byTeam = new Map<string, number[]>();
    for (const l of ls) {
      if (!l.team || /TM|TOT/.test(l.team)) continue;
      (byTeam.get(l.team) ?? byTeam.set(l.team, []).get(l.team)!).push(ovr(l));
    }
    const teams = [...byTeam.values()].filter((xs) => xs.length >= 8).map((xs) => mean(xs.sort((a, b) => b - a).slice(0, 8)));
    top8.push(`${season}: ${mean(teams).toFixed(1)}`);
    // 시즌 중에 옮긴 선수는 합계 줄(TOT·2TM)과 구단별 줄이 함께 있다: 가장 많이 뛴 줄(합계) 하나만 센다
    const one = new Map<string, SeasonLine>();
    for (const l of ls) if ((l.mp ?? 0) > (one.get(l.id)?.mp ?? -1)) one.set(l.id, l);
    const xs = [...one.values()].filter((l) => (l.mp ?? 0) >= 300).map(ovr).sort((a, b) => b - a);
    top184.push(`${season}: ${mean(xs.slice(0, 184)).toFixed(1)}`);
  }
  console.log(`TEAM_TOP8 = { ${top8.join(', ')} }`);
  console.log(`TOP_184 = { ${top184.join(', ')} }`);
}
if (import.meta.main) main();
