import type { NbaPlayer, NbaTeam, SeasonSummary } from './types.ts';
import type { PlayerRole, RatingKey, Tactics } from '../types.ts';
import { refresh } from './player.ts';

export const MINUTES = { core: 34, regular: 28, sixth: 24, rotation: 18, prospect: 14, reserve: 6 };
export const DUTIES = { core: '핵심', regular: '주전급', sixth: '식스맨', rotation: '로테이션', prospect: '육성', reserve: '후보' };
export const SCHEMES = {
  handler: { label: '픽앤롤 핸들러', hint: '스크린을 받아 돌파하거나 롤맨과 팝맨에게 패스합니다. 드롭에는 풀업을 노립니다.', skills: ['drb','pss','mid'] },
  roller: { label: '롤맨', hint: '핸들러와 함께 뛰면 림으로 파고듭니다. 드롭 수비에는 마무리가 까다롭습니다.', skills: ['dnk','ins','str'] },
  popper: { label: '픽앤팝 빅맨', hint: '스크린 뒤 외곽으로 빠집니다. 상대 빅맨이 골밑을 지키면 오픈 3점을 노립니다.', skills: ['tp','oiq','str'] },
  wing: { label: '3&D 윙', hint: '코너에서 패스를 기다리고 상대를 밀착 수비합니다. 파울 위험이 커집니다.', skills: ['tp','mdf','tdf'] },
  cutter: { label: '컷인 피니셔', hint: '패싱 빅맨이 공을 잡을 때 빈 골밑을 공략합니다.', skills: ['spd','dnk','oiq'] },
  hub: { label: '패싱 빅맨', hint: '하이포스트에서 컷인과 외곽 슛을 연결합니다. 직접 슛은 줄어듭니다.', skills: ['pss','oiq','ins'] },
  anchor: { label: '림 프로텍터', hint: '도움 수비로 골밑을 지킵니다. 외곽 복귀가 늦어져 3점에 취약합니다.', skills: ['tdf','diq','hgt','blk'] },
  scorer: { label: '온볼 득점원', hint: '공격 비중을 높입니다. 무리한 슛과 턴오버에 주의하세요.', skills: ['drb','mid','dnk'] },
} as const;
export const DRILLS = {
  shooting: ['캐치앤슛', 'tp', 'oiq'], handling: ['볼 핸들링', 'drb', 'pss'],
  finishing: ['림 마무리', 'dnk', 'ins'], wing: ['외곽 수비', 'mdf', 'spd'],
  rim: ['골밑 수비', 'tdf', 'reb'], post: ['포스트 플레이', 'ins', 'str'],
} as const;
export interface Plan {
  team: string;
  duty?: keyof typeof MINUTES;
  minutes?: number;
  scheme?: keyof typeof SCHEMES;
  offense?: PlayerRole['offense'] | 'default';
  defense?: PlayerRole['defense'] | 'default';
  drill?: keyof typeof DRILLS;
}
export function planOf(p: NbaPlayer, team: string) {
  return p.plan?.team === team ? p.plan : undefined;
}
export function target(plan?: Plan) {
  return plan?.minutes ?? (plan?.duty && MINUTES[plan.duty]);
}
export function roleFit(p: NbaPlayer, role: keyof typeof SCHEMES) {
  return Math.round(SCHEMES[role].skills.reduce((sum, k) => sum + (p.ratings[k] ?? p.ratings.diq), 0) / 3);
}
export function planTactics(team: NbaTeam, players: NbaPlayer[]): Partial<Tactics> {
  const roles = { ...team.tactics.roles };
  const minutes: Record<string, number> = {};
  const schemes: NonNullable<Tactics['schemes']> = {};
  let changed = false;
  for (const p of players) {
    const plan = planOf(p, team.id);
    if (!plan) continue;
    changed = true;
    const m = target(plan);
    if (m != null) minutes[p.id] = m;
    const s = plan.scheme;
    if (s) schemes[p.id] = s;
    const offense = plan.offense ?? (s === 'scorer' ? 'aggressive' : s === 'hub' ? 'pass' : s === 'wing' ? 'three' : undefined);
    const defense = plan.defense ?? (s === 'wing' ? 'tight' : undefined);
    roles[p.id] = { offense: offense === 'default' ? undefined : offense, defense: defense === 'default' ? undefined : defense };
  }
  return changed ? { ...team.tactics, roles, minutes, schemes } : team.tactics;
}

// 실제 훈련일을 누적한다. 시즌 마지막 날에 훈련을 바꿔도 앞선 기록은 남는다.
export function practice(p: NbaPlayer, team: NbaTeam) {
  const drill = planOf(p, team.id)?.drill;
  if (!drill || p.injuredDays > 0) return;
  const days = p.practice ??= {};
  days[drill] = (days[drill] ?? 0) + 1;
}

// 훈련한 기술을 실제 경기에서 반복하면 더 빨리 익힌다. 시즌 1,600분 이후에는 추가 보상이 없다.
// 훈련을 도중에 바꿔도 전체 훈련 예산은 한 시즌 분량으로 제한한다.
export function applyPractice(p: NbaPlayer, minutes: number) {
  if (!p.practice) return;
  const gains = new Map<RatingKey, number>();
  const totalDays = Object.values(p.practice).reduce((s, days) => s + days, 0);
  const reps = Math.min(1, minutes / 1600);
  const youth = Math.max(0, Math.min(1, (26 - p.age) / 4));
  const budget = p.age >= 31 ? 0.5 : p.age >= 26 ? 1 : 2 + 2 * youth;
  for (const [key, days] of Object.entries(p.practice)) {
    const [, first, second] = DRILLS[key as keyof typeof DRILLS];
    for (const k of [first, second]) {
      const ceiling = Math.min(95, p.curve.peak + 12);
      const room = Math.max(0, Math.min(1, (ceiling - p.ratings[k]) / 18));
      const gain = days / Math.max(160, totalDays) * room * (0.18 + 0.82 * reps) * budget;
      gains.set(k, (gains.get(k) ?? 0) + gain);
    }
  }
  p.base = { ...p.base };
  for (const [k, gain] of gains) p.base[k] += Math.min(budget, gain);
  refresh(p);
  delete p.practice;
}

export function recordGrowth(summary: SeasonSummary, team: NbaTeam, p: NbaPlayer, before: number, after: number,
  minutes: number, developed: NbaPlayer['ratings'], days: number) {
  const report = summary.growth ??= { team: team.id, players: [] };
  const line = p.career.at(-1);
  const starter = line?.season === summary.season && line.gs >= 30 && !p.career.slice(0, -1).some(l => l.gs >= 30);
  const milestone = summary.awards.mvp === p.id ? 'MVP' : summary.awards.allNba.some(ids => ids.includes(p.id)) ? '올 NBA'
    : summary.awards.roy === p.id ? '신인왕' : starter ? '첫 선발 30경기' : undefined;
  // 훈련 직전과 직후의 실제 표시 능력치만 비교한다. 자연 성장이나 노화와 겹쳐도 분리된다.
  const practice = (Object.keys(developed) as (keyof typeof developed)[]).flatMap(key => {
    const delta = (p.ratings[key] ?? 0) - (developed[key] ?? 0);
    return delta > 0 ? [{ key, delta }] : [];
  });
  report.players.push({ id: p.id, name: p.name, en: p.en, before, after, minutes: Math.round(minutes),
    drafted: p.draft?.teamId === team.id, milestone, practice, days });
}
