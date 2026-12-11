// 화면에 보이는 날짜와 시즌 이름. 정규 시즌의 날(schedule의 day 0~171)은 10월 26일 개막부터 센다 (1984-85 실제 개막일, 4월 중순에 끝난다).
// 플레이오프는 날짜 대신 라운드와 경기로 적는다 (시리즈는 이틀에 한 경기 꼴이라 날짜를 지어내지 않는다)
import type { NbaCareer } from './types.ts';

export const OPENING = { month: 10, day: 26 };
export const seasonLabel = (season: number) => `${season}-${String((season + 1) % 100).padStart(2, '0')}`;

// 정규 시즌의 day번째 날의 날짜
export function dateOf(season: number, day: number) {
  const d = new Date(Date.UTC(season, OPENING.month - 1, OPENING.day + day));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}
export const dateLabel = (season: number, day: number) => { const d = dateOf(season, day); return `${d.month}월 ${d.day}일`; };

// 게임이 멈춘 까닭 (finished): 실제 역사 구간이 끝나 결산에서 멈췄다(이어서 할 수 있다), 해임된 뒤 감독 생활을 끝냈다
export const stoppedAtReal = (c: NbaCareer) => !!c.finished && c.ended !== 'quit';
export const stopText = (c: NbaCareer) => (c.ended === 'quit' ? '감독 생활을 마쳤습니다.' : '실제 역사 구간이 끝나 멈춰 있습니다. 홈에서 이어서 할 수 있습니다.');
// 실제 역사 구간의 결산이 나온 시즌의 소식인가 (멈췄다가 이어서 한 뒤에도)
export const realEndSeason = (c: NbaCareer, season: number) => season === c.lastSeason && (stoppedAtReal(c) || !!c.endless);

export const ROUND_NAME = ['', '1라운드', '콘퍼런스 준결승', '콘퍼런스 결승', '파이널'];

// 지금이 시즌의 어디인가: 머리띠의 날짜 칸
export function whenOf(c: NbaCareer): { title: string; sub: string } {
  const label = seasonLabel(c.season);
  if (c.finished) return { title: `${label} 시즌 종료`, sub: c.ended === 'quit' ? '감독 생활을 마쳤다' : '실제 역사 구간이 끝났다' };
  if (c.jobs) return { title: '해임', sub: '새 구단을 고르는 중' };
  if (c.phase === 'regular') return { title: dateLabel(c.season, c.dayIndex), sub: `${label} 정규 시즌` };
  if (c.phase === 'playoffs') {
    const po = c.playoffs;
    if (po?.playIn?.some((f) => !f.score)) return { title: '플레이인 토너먼트', sub: `${label} 플레이오프` };
    return { title: ROUND_NAME[po?.round ?? 1] ?? '플레이오프', sub: `${label} 플레이오프` };
  }
  if (c.phase === 'draft') return { title: `${(c.draft?.year ?? c.season + 1)} 드래프트`, sub: `${label} 오프시즌` };
  if (c.phase === 'market') return { title: `${c.market?.season ?? c.season + 1} FA 시장`, sub: `${label} 오프시즌` };
  return { title: '오프시즌', sub: label };
}
