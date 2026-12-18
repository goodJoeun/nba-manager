// 도전 과제 (RELEASE_PLAN.md 8절, G단계). 게임 로직은 시즌이 끝났을 때 이룬 과제를 판정만 하고, 여는 일은 플랫폼이 한다
// (Steam은 platform/index.ts unlockAchievement, 모바일·웹은 듣는 쪽이 없다). 이미 연 과제를 다시 열어도 Steam은 그대로 둔다.
// 키는 Steamworks의 '도전 과제 API 이름'으로 그대로 등록한다 (docs/RELEASE_STEPS.md).
import { ovrOf } from './player.ts';
import type { NbaCareer, NbaPlayer, SeasonSummary } from './types.ts';

export const ACHIEVEMENTS = {
  FIRST_PLAYOFFS: { label: '첫 봄 농구', info: '맡은 구단으로 플레이오프에 나간다' },
  FIRST_TITLE: { label: '첫 우승', info: '맡은 구단으로 우승한다' },
  UNDERDOG_TITLE: { label: '아무도 몰랐다', info: '구단주가 플레이오프도 바라지 않던 시즌에 우승한다' },
  DYNASTY: { label: '왕조', info: '세 시즌 잇달아 우승한다' },
  WINS_60: { label: '60승', info: '정규 시즌에 60승을 넘긴다' },
  WINS_70: { label: '70승', info: '정규 시즌에 70승을 넘긴다' },
  OUR_MVP: { label: '우리 집의 MVP', info: '맡은 구단의 선수가 MVP를 받는다' },
  STEAL_MVP: { label: '숨은 보석', info: '2라운드에 뽑혔거나 지명되지 않은 우리 선수가 MVP를 받는다' },
  OWN_PICK_STAR: { label: '키워 쓴다', info: '직접 뽑은 선수가 종합 85를 넘는다' },
  TEN_SEASONS: { label: '십 년 감독', info: '감독으로 열 시즌을 보낸다' },
  SECOND_CHANCE: { label: '다시 일어선다', info: '해임된 뒤 다른 구단을 맡아 플레이오프에 나간다' },
} as const;
export type AchievementKey = keyof typeof ACHIEVEMENTS;

// 그 시즌에 감독이 맡은 구단: 구단주의 평가(맡은 구단이 바뀌어도 이어진다)에서, 없으면 지금 구단
const teamIn = (c: NbaCareer, season: number) => c.reviews?.find((r) => r.season === season)?.team ?? c.userTeamId ?? undefined;
const lineOf = (h: SeasonSummary, team: string) => h.standings.find((s) => s.teamId === team);

// 시즌이 끝난 뒤(결산이 history에 들어간 뒤) 이룬 과제 모두. 지난 시즌의 것도 다시 낸다 (Steam 밖에서 하다 옮겨 와도 열린다)
export function earnedAchievements(c: NbaCareer): AchievementKey[] {
  if (!c.userTeamId && !c.reviews?.length) return [];
  const out = new Set<AchievementKey>();
  const managed = c.history.filter((h) => teamIn(c, h.season));
  let streak = 0;
  let firedAt = Infinity;
  for (const h of managed) {
    const team = teamIn(c, h.season)!;
    const line = lineOf(h, team);
    const review = c.reviews?.find((r) => r.season === h.season);
    const madePlayoffs = line?.round != null;
    if (madePlayoffs) out.add('FIRST_PLAYOFFS');
    if (madePlayoffs && h.season > firedAt) out.add('SECOND_CHANCE');
    if (line && line.wins >= 60) out.add('WINS_60');
    if (line && line.wins >= 70) out.add('WINS_70');
    if (h.champion === team) {
      out.add('FIRST_TITLE');
      if (review && review.goal <= 1) out.add('UNDERDOG_TITLE'); // 목표 등급 1 = 30승 이상 (플레이오프는 바라지 않았다)
      if (++streak >= 3) out.add('DYNASTY');
    } else streak = 0;
    if (review?.fired) firedAt = Math.min(firedAt, h.season);
  }
  if (managed.length >= 10) out.add('TEN_SEASONS');

  // 선수에 걸린 과제는 지금 로스터로 본다 (MVP를 받은 시즌이 막 끝났을 때 판정된다)
  const team = c.userTeamId ? c.teams[c.userTeamId] : undefined;
  if (team) {
    const last = c.history[c.history.length - 1];
    const mvp = last && teamIn(c, last.season) === team.id ? team.players.find((p) => p.id === last.awards.mvp) : undefined;
    if (mvp) {
      out.add('OUR_MVP');
      if (!mvp.draft || mvp.draft.round >= 2) out.add('STEAL_MVP');
    }
    if (team.players.some((p: NbaPlayer) => p.draft?.teamId === team.id && ownPick(c, p) && ovrOf(p) > 85)) out.add('OWN_PICK_STAR');
  }
  return [...out];
}

// 감독이 이 구단을 맡고 있던 드래프트에서 뽑았다. year해 드래프트는 year 시즌 개막 전에 열리고, 해임 뒤 새 구단은 그 오프시즌의 드래프트부터 맡는다.
// 첫 시즌 개막 전의 드래프트(세계가 만들어질 때 이미 끝났다)는 세지 않는다
const ownPick = (c: NbaCareer, p: NbaPlayer) => {
  const first = c.reviews?.[0]?.season ?? c.history[0]?.season ?? c.season;
  return !!p.draft && p.draft.year > first && teamIn(c, p.draft.year) === p.draft.teamId;
};
