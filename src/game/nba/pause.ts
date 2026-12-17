// 건너뛰기를 멈출 까닭 (NBA_PLAN 4.4절, 15절 6단계): 여러 날을 보내는 동안 감독이 알아야 할 일이 생기면 멈춘다.
// 사건(구단주의 전화 포함)·해임·트레이드 제안·구단주의 중간 점검·단계가 바뀌는 때는 useGame의 simulate가 이미 멈춘다. 여기는 그 밖의 것이다:
//   부상     주축(종합 상위 PAUSE.rotation명)이 PAUSE.injuryDays일 넘게 빠지게 다쳤다. 짧은 부상과 벤치 선수의 부상은 소식으로만 알린다
//   마감     트레이드 마감 전 마지막 날에 닿았다 (그날까지 트레이드할 수 있다)
// 게임 로직만 본다(화면을 모른다): RELEASE_PLAN 7절의 Worker가 같은 판정을 쓰게 여기에 둔다.
import { ovrOf } from './player.ts';
import { tradeDay, tradeOpen } from './league.ts';
import type { NbaCareer } from './types.ts';

export const PAUSE = { injuryDays: 7, rotation: 8 };

// 하루를 보내기 전의 모습 (pauseReason에 넘긴다)
export interface PauseBefore { dayIndex: number; phase: NbaCareer['phase']; hurt: Set<string> }

const userTeam = (c: NbaCareer) => (c.userTeamId ? c.teams[c.userTeamId] : null);

export function pauseBefore(c: NbaCareer): PauseBefore {
  const team = userTeam(c);
  return { dayIndex: c.dayIndex, phase: c.phase, hurt: new Set(team ? team.players.filter((p) => p.injuredDays > 0).map((p) => p.id) : []) };
}

// 하루를 보낸 뒤 멈출 까닭 (없으면 null). 감독이 쉬게 한 결장(absence)은 부상이 아니다
export function pauseReason(c: NbaCareer, before: PauseBefore): string | null {
  const team = userTeam(c);
  if (!team || c.finished) return null;
  const core = new Set([...team.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, PAUSE.rotation).map((p) => p.id));
  const hurt = team.players.filter((p) => core.has(p.id) && !before.hurt.has(p.id) && !p.absence && p.injuredDays >= PAUSE.injuryDays);
  if (hurt.length) return `주축 부상: ${hurt.map((p) => `${p.name} (${p.injuredDays}일)`).join(', ')}`;
  if (c.phase === 'regular' && before.phase === 'regular' && tradeOpen(c)) {
    const last = tradeDay(c, 'deadline') - 1;
    if (before.dayIndex < last && c.dayIndex >= last) return '오늘이 트레이드 마감 전 마지막 날입니다';
  }
  return null;
}
