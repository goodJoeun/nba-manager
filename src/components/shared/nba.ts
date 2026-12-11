// NBA 판 화면이 함께 쓰는 셈과 표기: 이름, 포지션, 경기당 기록, 다음 경기, 팀 전력
import type { NbaCareer, NbaPlayer, NbaTeam, StatTotals } from '@/game/nba/types';
import { teamName, teamStrength } from '@/game/nba/league';
import { ovrOf, perGame, rebounds } from '@/game/nba/player';
import { dateLabel, ROUND_NAME } from '@/game/nba/calendar';
import { nextGame, seriesOver } from '@/game/nba/playoffs';
import { capOf } from '@/game/nba/rules';
import type { NameStyle } from '@/state/useGame';

export const userTeam = (c: NbaCareer) => c.teams[c.userTeamId!];
export const isUser = (c: NbaCareer, id: string | undefined) => id === c.userTeamId;
export const nameOf = (p: Pick<NbaPlayer, 'name' | 'en'>, style: NameStyle) => (style === 'en' && p.en ? p.en : p.name);
export const teamPower = (team: NbaTeam) => teamStrength(team);
export const ovr = (p: NbaPlayer) => ovrOf(p);

// 기록 표기
export const avg = (s: StatTotals, k: keyof StatTotals) => perGame(s, k).toFixed(1);
export const rpg = (s: StatTotals) => (s.gp ? (rebounds(s) / s.gp).toFixed(1) : '0.0');
export const mpg = (s: StatTotals) => (s.gp ? (s.sec / 60 / s.gp).toFixed(1) : '0.0');
export const pctOf = (made: number, tried: number) => (tried ? (made / tried).toFixed(3).replace(/^0/, '') : '-');

// 조사: 마지막 글자에 받침이 있으면 앞의 것, 없으면 뒤의 것 (구단 이름 뒤: '셀틱스는', '매직은'). '으로/로'는 ㄹ 받침도 '로'
const jong = (w: string) => { const k = w.charCodeAt(w.length - 1) - 0xac00; return k >= 0 && k < 11172 ? k % 28 : 0; };
export const josa = (w: string, withJong: string, without: string) => `${w}${jong(w) ? withJong : without}`;
export const ro = (w: string) => `${w}${jong(w) && jong(w) !== 8 ? '으로' : '로'}`;

// 연봉: 캡에 대한 비율 -> 그 시즌의 달러 (백만)
export const money = (season: number, share: number) => {
  const m = share * capOf(season);
  return m >= 10 ? `$${m.toFixed(1)}M` : `$${m.toFixed(2)}M`;
};

// 우리 구단의 다음 경기 (정규 시즌이면 날짜, 플레이오프면 시리즈의 다음 경기). 없으면 null
export function nextGameOf(c: NbaCareer): { label: string; opponent: string; home: boolean; inDays: number } | null {
  const me = c.userTeamId!;
  if (c.phase === 'regular') {
    const f = c.schedule.find((x) => !x.score && x.day >= c.dayIndex && (x.home === me || x.away === me));
    if (!f) return null;
    const home = f.home === me;
    const opp = teamName(c, home ? f.away : f.home);
    const inDays = f.day - c.dayIndex;
    return { label: `${inDays === 0 ? '오늘' : dateLabel(c.season, f.day)} ${home ? 'vs' : '@'} ${opp}`, opponent: opp, home, inDays };
  }
  if (c.phase === 'playoffs' && c.playoffs) {
    const po = c.playoffs;
    const pi = po.playIn?.find((f) => !f.score && (f.home === me || f.away === me));
    if (pi) { const home = pi.home === me; return { label: `플레이인 ${home ? 'vs' : '@'} ${teamName(c, home ? pi.away : pi.home)}`, opponent: teamName(c, home ? pi.away : pi.home), home, inDays: 0 }; }
    const s = po.series.find((x) => x.round === po.round && !seriesOver(x) && (x.high === me || x.low === me));
    if (!s) return null;
    const g = nextGame(s);
    const home = g.home === me;
    const opp = teamName(c, home ? g.away : g.home);
    return { label: `${ROUND_NAME[s.round]} ${s.wins[0] + s.wins[1] + 1}차전 ${home ? 'vs' : '@'} ${opp}`, opponent: opp, home, inDays: 0 };
  }
  return null;
}

// 승률 순 (같으면 득실차)
export const winPct = (r: { w: number; l: number }) => (r.w + r.l ? r.w / (r.w + r.l) : 0);
export const gamesBehind = (lead: { w: number; l: number }, r: { w: number; l: number }) => ((lead.w - r.w) + (r.l - lead.l)) / 2;
