// 건너뛰기를 멈출 까닭 (NBA_PLAN 4.4절, 15절 6단계): 여러 날을 보내는 동안 감독이 알아야 할 일이 생기면 멈춘다.
// 사건(구단주의 전화 포함)·해임·트레이드 제안·구단주의 중간 점검·단계가 바뀌는 때는 useGame의 simulate가 이미 멈춘다. 여기는 그 밖의 것이다:
//   부상     주축(종합 상위 PAUSE.rotation명)이 PAUSE.injuryDays일 넘게 빠지게 다쳤다. 짧은 부상과 벤치 선수의 부상은 소식으로만 알린다
//   마감     트레이드 마감 전 마지막 날에 닿았다 (그날까지 트레이드할 수 있다)
//   시리즈   우리 구단의 플레이인이나 플레이오프 시리즈가 끝났다 (seriesResult). 이것은 하루만 보내도 알린다
// 게임 로직만 본다(화면을 모른다): RELEASE_PLAN 7절의 Worker가 같은 판정을 쓰게 여기에 둔다.
import { ovrOf } from './player.ts';
import { teamName, tradeDay, tradeOpen } from './league.ts';
import { ROUND_NAME, seasonLabel } from './calendar.ts';
import { seriesOver, seriesWinner } from './playoffs.ts';
import type { NbaCareer, Series } from './types.ts';

export const PAUSE = { injuryDays: 7, rotation: 8 };

type PlayInFate = 'none' | 'pending' | 'in' | 'out';

// 하루를 보내기 전의 모습 (pauseReason·seriesResult에 넘긴다).
// round: 우리 구단이 아직 치르고 있는 시리즈의 라운드 (없으면 0). playIn: 우리 구단의 플레이인이 어떻게 되었는가
export interface PauseBefore { dayIndex: number; phase: NbaCareer['phase']; hurt: Set<string>; season: number; round: number; playIn: PlayInFate; history: number }

const userTeam = (c: NbaCareer) => (c.userTeamId ? c.teams[c.userTeamId] : null);
const inSeries = (s: Series, id: string) => s.high === id || s.low === id;
// '4-1로', '4-3으로': 뒤의 숫자를 읽은 소리의 받침을 따른다 (영·삼·육은 '으로')
const score = (a: number, b: number) => `${a}-${b}${b === 0 || b === 3 || b === 6 ? '으로' : '로'}`;

// 우리 구단의 플레이인: 7·8위 경기를 이기면 7번 시드, 마지막 경기를 이기면 8번 시드, 9·10위 경기나 마지막 경기를 지면 탈락
function playInFate(c: NbaCareer): PlayInFate {
  const me = c.userTeamId, games = c.playoffs?.playIn;
  if (!me || !games || c.phase !== 'playoffs') return 'none';
  const mine = games.filter((f) => f.home === me || f.away === me);
  if (!mine.length) return 'none';
  let fate: PlayInFate = 'pending';
  for (const f of mine) {
    if (!f.score) continue;
    const won = (f.score[0] > f.score[1]) === (f.home === me);
    if (won && !f.playIn?.endsWith('-910')) fate = 'in';
    if (!won && !f.playIn?.endsWith('-78')) fate = 'out';
  }
  return fate;
}

export function pauseBefore(c: NbaCareer): PauseBefore {
  const team = userTeam(c);
  const po = c.phase === 'playoffs' ? c.playoffs : undefined;
  const live = team && po ? po.series.find((s) => s.round === po.round && !seriesOver(s) && inSeries(s, team.id)) : undefined;
  return {
    dayIndex: c.dayIndex, phase: c.phase, hurt: new Set(team ? team.players.filter((p) => p.injuredDays > 0).map((p) => p.id) : []),
    season: c.season, round: live?.round ?? 0, playIn: playInFate(c), history: c.history.length,
  };
}

// 하루를 보낸 뒤: 우리 구단의 플레이인이나 시리즈가 그날 끝났으면 그 결과 (아니면 null).
// 파이널이 끝나면 그날 밤에 시즌이 넘어가 playoffs가 지워질 수 있으므로, 그때는 시즌 결산(history)에서 읽는다
export interface SeriesResult { won: boolean; title: string; lines: string[] }
export function seriesResult(c: NbaCareer, before: PauseBefore): SeriesResult | null {
  const me = c.userTeamId;
  if (!me || before.phase !== 'playoffs') return null;
  const mine = teamName(c, me);
  if (before.playIn === 'pending') {
    const fate = playInFate(c);
    if (fate === 'in') {
      const seed = c.playoffs?.seeds[me];
      return { won: true, title: '플레이인 통과', lines: [`${mine}: 플레이오프에 올랐습니다.${seed ? ` ${seed}번 시드로 1라운드를 치릅니다.` : ''}`] };
    }
    if (fate === 'out') return { won: false, title: '플레이인 탈락', lines: [`${mine}의 시즌이 여기서 끝났습니다.`, '남은 플레이오프는 다른 구단의 경기를 지켜봅니다.'] };
    return null;
  }
  if (!before.round) return null;
  const round = ROUND_NAME[before.round];
  if (before.round === 4 && c.history.length > before.history) {
    const sum = c.history.find((h) => h.season === before.season);
    if (!sum || (sum.champion !== me && sum.runnerUp !== me)) return null;
    const won = sum.champion === me, opp = teamName(c, won ? sum.runnerUp : sum.champion);
    return won
      ? { won, title: `${seasonLabel(before.season)} 우승`, lines: [`${mine}: 파이널에서 ${opp}에 ${score(sum.finals[0], sum.finals[1])} 이겼습니다.`, '우승 트로피를 들어 올렸습니다.'] }
      : { won, title: '파이널 준우승', lines: [`${mine}: 파이널에서 ${opp}에 ${score(sum.finals[1], sum.finals[0])} 졌습니다.`, '한 걸음이 모자랐습니다.'] };
  }
  const s = c.season === before.season ? c.playoffs?.series.find((x) => x.round === before.round && inSeries(x, me)) : undefined;
  if (!s || !seriesOver(s)) return null;
  const won = seriesWinner(s) === me, opp = teamName(c, s.high === me ? s.low : s.high);
  const [a, b] = [Math.max(...s.wins), Math.min(...s.wins)];
  if (!won) return { won, title: `${round} 탈락`, lines: [`${mine}: ${opp}에 ${score(b, a)} 졌습니다.`, '남은 플레이오프는 다른 구단의 경기를 지켜봅니다.'] };
  const next = c.playoffs?.series.find((x) => x.round === before.round + 1 && inSeries(x, me));
  const then = next ? `다음은 ${ROUND_NAME[before.round + 1]}, 상대는 ${teamName(c, next.high === me ? next.low : next.high)}입니다.` : `다른 시리즈가 끝나면 ${ROUND_NAME[before.round + 1]} 상대가 정해집니다.`;
  return { won, title: `${round} 통과`, lines: [`${mine}: ${opp}에 ${score(a, b)} 이겼습니다.`, then] };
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
