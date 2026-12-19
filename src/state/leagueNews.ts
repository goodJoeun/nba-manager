// 리그 소식: 정규 시즌 동안 리그가 어떻게 돌아가는지를 받은 소식으로 알린다 (경기 결과만 이어지는 시즌 중반을 환기한다).
//   달마다  12월부터 달이 바뀌는 날에 그달의 판도 (콘퍼런스 선두, 우리 순위, MVP 경쟁, 부문 1위, 연승·연패 중인 구단, 눈에 띄는 신인)
//   올스타  2월 1일에 콘퍼런스마다 열두 명 (소식으로만 알린다. 경기를 치르지 않고 기록에도 남기지 않는다)
//   연승·연패  우리 구단이 STREAKS의 길이에 닿은 날
// 리그의 상태를 읽기만 한다: 난수도 쓰지 않고 아무것도 바꾸지 않으므로, 소식이 있어도 세계는 같다
import type { NbaCareer, NbaPlayer, Record82 } from '@/game/nba/types';
import type { NewsDraft, NewsPlayer } from './news';
import { clubsOf, teamName } from '@/game/nba/league';
import { gameScore, ovrOf, perGame, rebounds } from '@/game/nba/player';
import { mvpScore } from '@/game/nba/awards';
import { dateLabel, dateOf } from '@/game/nba/calendar';
import { josa } from '@/components/shared/nba';

export const LEAGUE_NEWS = {
  firstMonth: 12, // 개막(10월 26일) 뒤 첫 소식은 12월 1일이다. 11월 1일은 서너 경기뿐이라 건너뛴다
  allStarMonth: 2, allStar: 12, // 2월 1일, 콘퍼런스마다 열두 명
  share: 0.6, // 구단 경기의 이만큼은 뛰어야 후보다
  hot: 4, // 리그 소식에 적는 연승·연패의 최소 길이
  streaks: [5, 8, 10, 12, 15, 20], // 우리 구단의 연승·연패를 알리는 길이
};

const pct = (r: Record82) => (r.w + r.l ? r.w / (r.w + r.l) : 0);
const games = (r: Record82) => r.w + r.l;
const line = (p: NbaPlayer) => `${perGame(p.stats, 'pts').toFixed(1)}점 ${(rebounds(p.stats) / Math.max(1, p.stats.gp)).toFixed(1)}리바운드 ${perGame(p.stats, 'ast').toFixed(1)}어시스트`;
const card = (p: NbaPlayer, note: string): NewsPlayer => ({ id: p.id, name: p.name, pos: p.pos, age: p.age, ovr: ovrOf(p), note });

// 콘퍼런스의 순위 (승률, 같으면 이긴 경기가 많은 쪽)
function tableOf(c: NbaCareer, conference: string) {
  return clubsOf(c.season).filter((x) => x.conference === conference).map((x) => ({ id: x.id, r: c.standings[x.id] }))
    .filter((x) => x.r).sort((a, b) => pct(b.r) - pct(a.r) || b.r.w - a.r.w);
}
// 후보: 구단 경기의 share 이상을 뛴 선수
function candidates(c: NbaCareer) {
  return Object.values(c.teams).flatMap((t) => {
    const r = c.standings[t.id];
    return r ? t.players.filter((p) => p.stats.gp >= Math.max(1, games(r) * LEAGUE_NEWS.share)).map((p) => ({ p, teamId: t.id, r })) : [];
  });
}
const conferenceOf = (c: NbaCareer, teamId: string) => clubsOf(c.season).find((x) => x.id === teamId)?.conference;

// 달이 바뀐 날: 그달의 판도
export function monthNews(c: NbaCareer, beforeDay: number): NewsDraft[] {
  const me = c.userTeamId;
  if (!me || c.phase !== 'regular') return [];
  const month = dateOf(c.season, c.dayIndex).month;
  if (month === dateOf(c.season, beforeDay).month) return [];
  // 정규 시즌은 10월 말에 열려 4월에 끝난다: 12, 1, 2, 3, 4월의 첫날에 온다
  const order = (m: number) => (m + 12 - LEAGUE_NEWS.firstMonth) % 12;
  if (order(month) > 4) return [];
  const out: NewsDraft[] = [];
  const when = dateLabel(c.season, c.dayIndex);
  const all = candidates(c);
  const mine = conferenceOf(c, me);
  const lines: string[] = [];
  const leaders: string[] = [];
  let ours = '';
  for (const conf of ['east', 'west']) {
    const t = tableOf(c, conf);
    if (!t.length) continue;
    leaders.push(teamName(c, t[0].id));
    lines.push(`${conf === 'east' ? '동부' : '서부'}: ${t.slice(0, 3).map((x, i) => `${i + 1}위 ${teamName(c, x.id)} (${x.r.w}승 ${x.r.l}패)`).join(', ')}`);
    if (conf === mine) {
      const at = t.findIndex((x) => x.id === me), r = t[at]?.r;
      if (r) ours = (`우리 구단: ${conf === 'east' ? '동부' : '서부'} ${at + 1}위 (${r.w}승 ${r.l}패)${at > 0 ? ` · 선두와 ${(((t[0].r.w - r.w) + (r.l - t[0].r.l)) / 2).toFixed(1)}경기 차` : ' · 선두'}`);
    }
  }
  if (ours) lines.push(ours);
  const mvp = [...all].sort((a, b) => mvpScore(b.p, b.r) - mvpScore(a.p, a.r)).slice(0, 3);
  if (mvp.length) lines.push(`MVP 경쟁: ${mvp.map((x) => `${x.p.name}(${teamName(c, x.teamId)})`).join(', ')}`);
  const top = (label: string, value: (p: NbaPlayer) => number, unit: string) => {
    const x = [...all].sort((a, b) => value(b.p) - value(a.p))[0];
    return x ? `${label} ${x.p.name} ${value(x.p).toFixed(1)}${unit}` : '';
  };
  const tops = [top('득점', (p) => perGame(p.stats, 'pts'), '점'), top('리바운드', (p) => rebounds(p.stats) / Math.max(1, p.stats.gp), '개'), top('어시스트', (p) => perGame(p.stats, 'ast'), '개')].filter(Boolean);
  if (tops.length) lines.push(`부문 1위: ${tops.join(' · ')}`);
  const runs = Object.entries(c.standings).filter(([id]) => c.teams[id]).map(([id, r]) => ({ id, s: r.streak }));
  const hot = [...runs].sort((a, b) => b.s - a.s)[0], cold = [...runs].sort((a, b) => a.s - b.s)[0];
  const heat = [hot && hot.s >= LEAGUE_NEWS.hot ? `${teamName(c, hot.id)} ${hot.s}연승 중` : '', cold && -cold.s >= LEAGUE_NEWS.hot ? `${teamName(c, cold.id)} ${-cold.s}연패 중` : ''].filter(Boolean);
  if (heat.length) lines.push(`기세: ${heat.join(' · ')}`);
  const rookie = all.filter((x) => x.p.exp === 0).sort((a, b) => gameScore(b.p.stats) / b.p.stats.gp - gameScore(a.p.stats) / a.p.stats.gp)[0];
  if (rookie) lines.push(`눈에 띄는 신인: ${rookie.p.name}(${teamName(c, rookie.teamId)}) ${line(rookie.p)}`);
  out.push({
    when, kind: 'league', title: `${month}월의 리그: ${leaders.join(' · ')} 선두`,
    summary: lines.find((x) => x.startsWith('우리 구단'))?.replace('우리 구단: ', '우리 구단 ') ?? '',
    lines, players: mvp.map((x, i) => card(x.p, `MVP 경쟁 ${i + 1}위 · ${teamName(c, x.teamId)} · ${line(x.p)}`)),
  });

  // 올스타 선정 (2월 1일): 콘퍼런스마다 기여와 구단 성적으로 열두 명
  if (month === LEAGUE_NEWS.allStarMonth) {
    const picked = (['east', 'west'] as const).map((conf) => ({
      conf, stars: all.filter((x) => conferenceOf(c, x.teamId) === conf).sort((a, b) => mvpScore(b.p, b.r) - mvpScore(a.p, a.r)).slice(0, LEAGUE_NEWS.allStar),
    }));
    const ours = picked.flatMap((x) => x.stars).filter((x) => x.teamId === me);
    out.push({
      when, kind: 'league',
      title: ours.length ? `올스타 선정: 우리 구단에서 ${ours.length}명` : '올스타 선정',
      summary: ours.length ? ours.map((x) => x.p.name).join(', ') : '우리 구단에서는 뽑히지 않았습니다.',
      lines: [
        ...picked.map((x) => `${x.conf === 'east' ? '동부' : '서부'}: ${x.stars.map((s) => s.p.name).join(', ')}`),
        ...(ours.length ? [] : ['우리 구단에서는 올스타가 나오지 않았습니다.']),
      ],
      players: ours.map((x) => card(x.p, `올스타 · ${line(x.p)}`)),
    });
  }
  return out;
}

// 우리 구단의 연승·연패가 알릴 길이에 닿았다 (before: 그날 전의 연속 기록. 이기면 +, 지면 -)
export function streakNews(c: NbaCareer, before: number): NewsDraft | null {
  const me = c.userTeamId;
  const r = me ? c.standings[me] : undefined;
  if (!me || !r || c.phase !== 'regular' || r.streak === before) return null;
  const n = Math.abs(r.streak);
  if (!LEAGUE_NEWS.streaks.includes(n)) return null;
  const won = r.streak > 0, name = teamName(c, me);
  const conf = conferenceOf(c, me), at = conf ? tableOf(c, conf).findIndex((x) => x.id === me) + 1 : 0;
  const where = at ? `${conf === 'east' ? '동부' : '서부'} ${at}위 (${r.w}승 ${r.l}패)` : `${r.w}승 ${r.l}패`;
  return {
    when: dateLabel(c.season, Math.max(0, c.dayIndex - 1)), kind: 'league', from: '구단 홍보팀', won,
    title: `${name} ${n}${won ? '연승' : '연패'}`,
    summary: where,
    lines: won
      ? [`${josa(name, '이', '가')} ${n}경기를 내리 이겼습니다. ${where}.`, n >= 10 ? '리그가 주목하는 연승입니다. 주축의 컨디션과 출전 시간을 살펴 흐름을 이어 가세요.' : '팀 사기가 오르고 있습니다.']
      : [`${josa(name, '이', '가')} ${n}경기를 내리 졌습니다. ${where}.`, '선발과 출전 시간, 전술·훈련을 점검해 보세요. 다친 주축이 있는지도 선수단에서 확인할 수 있습니다.'],
  };
}
