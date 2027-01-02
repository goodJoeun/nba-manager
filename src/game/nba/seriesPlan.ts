import type { BoxTeam, EngineTeam } from '../types.ts';
import type { NbaCareer, Series } from './types.ts';
import { seriesOver } from './playoffs.ts';

export type Counter = 'switch' | 'drop' | 'deny';
export function scouting(box: BoxTeam) {
  const top = box.players.reduce((a, b) => a.pts >= b.pts ? a : b);
  const made = box.players.reduce((n, p) => n + p.tpm, 0);
  const attempts = box.players.reduce((n, p) => n + p.tpa, 0);
  return { id: top.id, points: top.pts, made, attempts, score: box.score };
}
export function currentSeries(c: NbaCareer, id = c.userTeamId) {
  const po = c.playoffs;
  if (!id || c.finished || c.phase !== 'playoffs' || !po) return;
  return po.series.find(s => s.round === po.round && !seriesOver(s) && (s.high === id || s.low === id));
}
export function reviewSeries(s: Series, box: BoxTeam[]) {
  s.last = Object.fromEntries(box.map(b => [b.id!, scouting(b)]));
  delete s.counter;
}
export function matchup(c: NbaCareer, s: Series, id: string) {
  const opponent = s.high === id ? s.low : s.high;
  const last = s.last?.[opponent];
  const ace = c.teams[opponent].players.find(p => p.id === last?.id && !p.injuredDays);
  const lost = last && last.score > (s.last?.[id]?.score ?? Infinity);
  const advice: Counter | undefined = !last ? undefined
    : ace && last.points >= 32 ? 'deny'
    : last.made >= 14 && last.made >= last.attempts * 0.36 ? 'switch'
    : last.score - 3 * last.made >= 80 && last.made <= 10 ? 'drop' : undefined;
  return { last, ace, advice, lost };
}

// 직전 경기 정보만 사용한다. 정규 전술·선발·선수별 계획에는 쓰지 않는다.
export function adjustSeries(c: NbaCareer, side: EngineTeam, limit: number) {
  const id = side.id!;
  const s = currentSeries(c, id);
  if (!s) return;
  const { ace, advice, lost } = matchup(c, s, id);
  const plan = id === c.userTeamId ? s.counter : lost ? advice : undefined;
  if (!plan) return;
  if (plan === 'deny') {
    if (ace) side.tactics = { ...side.tactics, denyPlayerId: ace.id, denyDefenderId: null };
    return;
  }
  const small = plan === 'switch';
  side.tactics = { ...side.tactics, defense: plan, focus: small ? 'spread' : 'inside' };
  // 선발은 유지하고 PO 단축 로테이션 마지막 자리를 기동력 또는 높이에 맞춘다.
  const priority = (p: EngineTeam['players'][number]) => small ? p.ratings.spd + p.ratings.mdf : p.ratings.hgt + p.ratings.reb;
  const fixed = limit - 1;
  const options = side.players.slice(fixed).sort((a, b) => priority(b) - priority(a));
  side.players = [...side.players.slice(0, fixed), ...options];
}
