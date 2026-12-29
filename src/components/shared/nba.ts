// NBA 판 화면이 함께 쓰는 셈과 표기: 이름, 포지션, 경기당 기록, 다음 경기, 팀 전력
import type { NbaCareer, NbaPlayer, NbaTeam, StatTotals } from '@/game/nba/types';
import { teamName, teamStrength } from '@/game/nba/league';
import { ovrOf, perGame, rebounds } from '@/game/nba/player';
import { dateLabel, ROUND_NAME } from '@/game/nba/calendar';
import { nextGame, seriesOver } from '@/game/nba/playoffs';
import { capOf } from '@/game/nba/rules';
import { lookOf } from '@/game/world/world';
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
// short: 좁은 곳에 적을 글 (상대를 약칭으로)
export function nextGameOf(c: NbaCareer): { label: string; short: string; opponent: string; opponentId: string; timeLabel: string; home: boolean; inDays: number } | null {
  const ab = (id: string) => lookOf(id, c.season).abbr;
  const me = c.userTeamId!;
  if (c.phase === 'regular') {
    const f = c.schedule.find((x) => !x.score && x.day >= c.dayIndex && (x.home === me || x.away === me));
    if (!f) return null;
    const home = f.home === me;
    const opp = teamName(c, home ? f.away : f.home);
    const inDays = f.day - c.dayIndex;
    const timeLabel = inDays === 0 ? '오늘' : dateLabel(c.season, f.day);
    const head = `${timeLabel} ${home ? 'vs' : '@'}`;
    return { label: `${head} ${opp}`, short: `${head} ${ab(home ? f.away : f.home)}`, opponent: opp, timeLabel, opponentId: home ? f.away : f.home, home, inDays };
  }
  if (c.phase === 'playoffs' && c.playoffs) {
    const po = c.playoffs;
    const pi = po.playIn?.find((f) => !f.score && (f.home === me || f.away === me));
    if (pi) { const home = pi.home === me; return { label: `플레이인 ${home ? 'vs' : '@'} ${teamName(c, home ? pi.away : pi.home)}`, short: `플레이인 ${home ? 'vs' : '@'} ${ab(home ? pi.away : pi.home)}`, opponent: teamName(c, home ? pi.away : pi.home), timeLabel: '플레이인', opponentId: home ? pi.away : pi.home, home, inDays: 0 }; }
    const s = po.series.find((x) => x.round === po.round && !seriesOver(x) && (x.high === me || x.low === me));
    if (!s) return null;
    const g = nextGame(s);
    const home = g.home === me;
    const opp = teamName(c, home ? g.away : g.home);
    const n = s.wins[0] + s.wins[1] + 1;
    return { label: `${ROUND_NAME[s.round]} ${n}차전 ${home ? 'vs' : '@'} ${opp}`, short: `${n}차전 ${home ? 'vs' : '@'} ${ab(home ? g.away : g.home)}`, opponent: opp, timeLabel: `${ROUND_NAME[s.round]} ${n}차전`, opponentId: home ? g.away : g.home, home, inDays: 0 };
  }
  return null;
}

// 승률 순 (같으면 득실차)
// 플레이오프 동안 홈에 보일 우리 구단의 처지. series: 가장 최근 시리즈의 전적 한 줄, wait: 다음 경기가 없을 때의 까닭
export function playoffStatus(c: NbaCareer): { series: string | null; wait: string } | null {
  const po = c.playoffs, me = c.userTeamId!;
  if (c.phase !== 'playoffs' || !po) return null;
  const mine = po.series.filter((s) => s.high === me || s.low === me).sort((a, b) => b.round - a.round)[0];
  if (mine) {
    const hi = mine.high === me, my = mine.wins[hi ? 0 : 1], their = mine.wins[hi ? 1 : 0];
    const series = `${ROUND_NAME[mine.round]} · ${teamName(c, me)} ${my}-${their} ${teamName(c, hi ? mine.low : mine.high)}`;
    if (!seriesOver(mine)) return { series, wait: '' };
    if (my < their) return { series, wait: `${ROUND_NAME[mine.round]}에서 탈락했습니다. 남은 플레이오프는 다른 구단의 경기를 지켜봅니다.` };
    return { series, wait: `${josa(ROUND_NAME[mine.round], "을", "를")} 통과했습니다. 다른 시리즈가 끝나면 ${ROUND_NAME[mine.round + 1] ?? '다음 라운드'} 상대가 정해집니다.` };
  }
  const playIn = (po.playIn ?? []).filter((f) => f.home === me || f.away === me);
  const lost = playIn.some((f) => f.score && (f.score[0] > f.score[1]) !== (f.home === me) && !f.playIn?.endsWith('-78'));
  if (po.seeds[me]) return { series: null, wait: `${po.seeds[me]}번 시드입니다. 플레이인 토너먼트가 끝나면 1라운드 상대가 정해집니다.` };
  if (lost) return { series: null, wait: '플레이인에서 탈락했습니다. 남은 플레이오프는 다른 구단의 경기를 지켜봅니다.' };
  if (playIn.length) return { series: null, wait: '플레이인 토너먼트를 치르는 중입니다. 다음 상대가 정해지기를 기다립니다.' };
  return { series: null, wait: '플레이오프에 오르지 못했습니다. 남은 시즌은 다른 구단의 플레이오프를 지켜봅니다.' };
}

export const winPct = (r: { w: number; l: number }) => (r.w + r.l ? r.w / (r.w + r.l) : 0);
export const gamesBehind = (lead: { w: number; l: number }, r: { w: number; l: number }) => ((lead.w - r.w) + (r.l - lead.l)) / 2;
