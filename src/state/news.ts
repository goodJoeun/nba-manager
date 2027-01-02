// 받은 소식: 하루(또는 여러 날)를 보내기 전과 뒤의 리그를 견주어 감독에게 오는 소식으로 만든다.
// 소식은 따로 저장되므로, 나중에 선수가 은퇴하거나 구단 이름이 바뀌어도 읽을 수 있게 이름을 미리 풀어 둔다.
import type { BoxTeam } from '@/game/types';
import type { IncomingOffer, NbaCareer, NbaPlayer, OwnerReview, SeasonSummary, TeamMode, TradeRecord } from '@/game/nba/types';
import { gamesPlayed, GOAL_LABEL, goalStatus, OWNER, RESULT, trustLabel, VERDICT } from '@/game/nba/owner';
import { josa, money } from '@/components/shared/nba';
import { expiring, marketReady, marketRoom, teamName } from '@/game/nba/league';
import { askOf, marketValue } from '@/game/nba/contracts';
import { ovrOf } from '@/game/nba/player';
import { DRILLS, planOf, target } from '@/game/nba/plans';
import { dateOf, dateLabel, ROUND_NAME, seasonLabel } from '@/game/nba/calendar';
import { HONOR } from '@/game/nba/awards';
import { seriesWinner as seriesWinnerOf } from '@/game/nba/playoffs';
import { DEAL } from '@/game/nba/people';
import type { EventOutcome } from '@/game/nba/people';
import { monthNews, streakNews } from './leagueNews';

export type NewsKind = 'welcome' | 'game' | 'injury' | 'trade' | 'playoffs' | 'season' | 'draft' | 'offseason' | 'event' | 'offer' | 'owner' | 'contract' | 'diagnosis' | 'league';

export interface NewsPlayer { id: string; name: string; pos: number; age: number; ovr: number; note?: string }

export interface News {
  id: number;
  season: number;
  when: string; // '11월 3일', '파이널', '오프시즌'
  kind: NewsKind;
  from?: string; // 보낸 곳 (없으면 종류에서 정한다. 사건은 사건마다 다르다)
  title: string;
  summary: string;
  unread: boolean;
  won?: boolean;
  box?: BoxTeam[]; // 우리 경기의 박스스코어 (홈, 원정)
  lines?: string[]; // 본문 줄
  players?: NewsPlayer[];
  offerId?: number; // AI 구단이 낸 트레이드 제안 (그 시즌의 c.offers). 받은 소식에서 바로 답한다
}
export type NewsDraft = Omit<News, 'id' | 'unread' | 'season'> & { season?: number };

// 우리 구단의 경기 하나 (league.ts LeagueContext.onGame이 알린다)
export interface GameNote { kind: 'regular' | 'playoff' | 'final'; home: string; away: string; box: BoxTeam[]; overtime: boolean }

// 하루를 보내기 전의 모습
export interface Snapshot {
  season: number; phase: NbaCareer['phase']; round: number; dayIndex: number;
  roster: Map<string, { name: string; injured: number; pos: number; age: number; ovr: number; resolved?: boolean }>;
  trades: number; history: number; draftIndex: number; finished: boolean; offers: number;
  streak: number; // 우리 구단의 연속 기록 (이기면 +, 지면 -)
  goal: string; gp: number; // 구단주의 목표(시즌·구단·등급)와 우리 구단이 치른 경기 수
  promise: string; // 트레이드를 요구한 선수와의 약속과 그 결과 (people.ts keepPromise)
}

const userOf = (c: NbaCareer) => c.teams[c.userTeamId!];
export function snapshot(c: NbaCareer): Snapshot {
  return {
    season: c.season, phase: c.phase, round: c.playoffs?.round ?? 0, dayIndex: c.dayIndex,
    roster: new Map(userOf(c).players.map((p) => [p.id, { name: p.name, injured: p.injuredDays, pos: p.pos, age: p.age, ovr: ovrOf(p), resolved: p.minutesPromise?.fulfilled }])),
    trades: c.trades?.length ?? 0, history: c.history.length, draftIndex: c.draft?.index ?? 0, finished: !!c.finished, offers: c.offers?.length ?? 0,
    streak: c.standings[c.userTeamId!]?.streak ?? 0,
    goal: goalKey(c), gp: gamesPlayed(c), promise: promiseKey(c),
  };
}
const goalKey = (c: NbaCareer) => (c.goal ? `${c.goal.season}:${c.goal.team}:${c.goal.tier}` : '');
const promiseKey = (c: NbaCareer) => (c.promise ? `${c.promise.season}:${c.promise.id}:${c.promise.done ?? ''}` : '');

const note = (p: NbaPlayer, extra?: string): NewsPlayer => ({ id: p.id, name: p.name, pos: p.pos, age: p.age, ovr: ovrOf(p), note: extra });
const names = (c: NbaCareer, ids: string[], rec: TradeRecord) => ids.map((id) => rec.names[id] ?? id).join(', ');
const pickName = (k: string) => { const [year, round, from] = k.split('-'); return `${year} ${round}라운드 지명권(${from})`; };

export function welcome(c: NbaCareer): NewsDraft {
  const team = userOf(c);
  const top = [...team.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 3);
  return {
    when: dateLabel(c.season, 0), kind: 'welcome',
    title: `${teamName(c, team.id)}에 오신 것을 환영합니다`,
    summary: `${seasonLabel(c.season)} 시즌이 곧 개막합니다. 82경기를 치르고 플레이오프를 노립니다.`,
    lines: [
      `주축 선수: ${top.map((p) => `${p.name} (${ovrOf(p)})`).join(', ')}`,
      '감독은 전술과 훈련, 드래프트, 트레이드, 계약(재계약·연장·FA·시즌 중 영입과 방출)을 정합니다. 정하지 않은 계약은 구단 프런트가 맡습니다.',
      '구단주가 올해 목표를 정해 두었습니다. 시즌이 끝나면 목표와 견줘 신임이 오르내립니다.',
      '머리띠의 "다음 경기"는 우리 구단의 다음 경기까지, "일주일"·"정규 시즌 끝까지"는 여러 날을 한꺼번에 보냅니다. 플레이오프가 열리거나 드래프트에서 우리 차례가 오면 멈춥니다.',
    ],
  } as NewsDraft;
}

// 경기 결과 한 통
export function gameNews(c: NbaCareer, g: GameNote, when: string): NewsDraft {
  const me = c.userTeamId!;
  const side = g.home === me ? 0 : 1;
  const mine = g.box[side], theirs = g.box[1 - side];
  const won = mine.score > theirs.score;
  const opp = teamName(c, side === 0 ? g.away : g.home);
  const top = [...mine.players].sort((a, b) => b.pts - a.pts)[0];
  const tag = g.kind === 'regular' ? '' : g.kind === 'final' ? '[파이널] ' : '[플레이오프] ';
  return {
    when, kind: 'game', won, box: g.box,
    title: `${tag}${won ? '승' : '패'} ${mine.score}-${theirs.score} ${side === 0 ? 'vs' : '@'} ${opp}${g.overtime ? ' (연장)' : ''}`,
    summary: top ? `${top.name} ${top.pts}점 ${top.orb + top.drb}리바운드 ${top.ast}어시스트` : '',
  };
}

// 하루 뒤의 소식들. games: 그동안 치른 우리 경기
// 감독이 고른 사건의 결과 (people.ts resolveEvent)
export function eventNews(r: EventOutcome): NewsDraft {
  return { season: r.season, when: dateLabel(r.season, r.day), kind: 'event', from: r.from, title: r.title, summary: `감독의 결정: ${r.chosen}`, lines: [...r.body, ...r.result] };
}

// AI 구단이 낸 트레이드 제안 (league.ts rollOffers)
const MODE_WHY: Record<TeamMode, string> = {
  contend: '우승을 노리고 있어 바로 뛸 선수를 찾습니다.',
  middle: '로스터를 손보려 합니다.',
  rebuild: '재건 중이라 젊은 선수와 앞날을 모읍니다.',
};
export function offerNews(c: NbaCareer, o: IncomingOffer): NewsDraft {
  const them = c.teams[o.partner], name = teamName(c, o.partner);
  const pick = (ids: string[], from: NbaPlayer[]) => ids.map((id) => from.find((p) => p.id === id)).filter((p): p is NbaPlayer => !!p);
  const get = pick(o.get, them.players), give = pick(o.give, userOf(c).players);
  const list = (ps: NbaPlayer[], picks: string[]) => [...ps.map((p) => p.name), ...picks.map(pickName)].join(', ') || '없음';
  const deal = (p: NbaPlayer, side: string) => note(p, `${side} · ${money(c.season, p.contract.salary)} ${p.contract.years}년`);
  return {
    when: dateLabel(c.season, o.day), kind: 'offer', from: `${name} 프런트`,
    title: `${name}의 트레이드 제안`,
    summary: `받음 ${list(get, o.getPicks)} · 보냄 ${list(give, o.givePicks)}`,
    // 선수는 아래 목록(players)에 받음·보냄으로 보이므로, 본문에는 지명권만 적는다
    lines: [
      `${josa(name, '은', '는')} ${MODE_WHY[o.mode]}`,
      ...(o.getPicks.length ? [`받는 지명권: ${o.getPicks.map(pickName).join(', ')}`] : []),
      ...(o.givePicks.length ? [`보내는 지명권: ${o.givePicks.map(pickName).join(', ')}`] : []),
      `${dateLabel(c.season, o.until)}까지 답할 수 있습니다. 트레이드 화면에서 고쳐 다시 제안할 수도 있습니다.`,
    ],
    players: [...get.map((p) => deal(p, '받음')), ...give.map((p) => deal(p, '보냄'))],
    offerId: o.id,
  };
}

export function newsAfter(c: NbaCareer, before: Snapshot, games: GameNote[]): NewsDraft[] {
  const out: NewsDraft[] = [];
  const team = userOf(c);
  // 하루를 보냈으면 그날(어제), 날을 보내지 않은 일(화면의 트레이드)이면 오늘
  const today = before.season === c.season && before.phase === c.phase && before.dayIndex === c.dayIndex;
  const when = c.phase === 'regular' ? dateLabel(c.season, today ? c.dayIndex : Math.max(0, c.dayIndex - 1)) : c.phase === 'playoffs' ? ROUND_NAME[c.playoffs?.round ?? 1] : '오프시즌';
  for (const g of games) out.push(gameNews(c, g, before.phase === 'regular' ? dateLabel(before.season, before.dayIndex) : ROUND_NAME[before.round] ?? '플레이오프'));

  if (before.phase === 'regular' && c.season === before.season && before.dayIndex !== c.dayIndex) {
    for (const p of team.players) {
      const pr = p.minutesPromise;
      if (!pr || pr.team !== team.id || pr.fulfilled == null || before.roster.get(p.id)?.resolved != null) continue;
      out.push({ when, kind: 'event', from: '라커룸', title: p.name + (pr.fulfilled ? ' 출전 약속 이행' : ' 출전 약속 불이행'),
        summary: '5경기 ' + Math.floor(pr.seconds / 60) + '분 출전 · 목표 60분',
        lines: [pr.fulfilled ? '약속을 지켜 사기와 잔류 의사가 올랐습니다.' : '기대에 못 미쳐 사기와 잔류 의사가 떨어졌습니다.'], players: [note(p)] });
    }
    const month = dateOf(c.season, before.dayIndex).month;
    if (month !== dateOf(c.season, c.dayIndex).month || c.phase !== 'regular') {
      const watched = team.players.filter(p => planOf(p, team.id) || p.age <= 22);
      if (watched.length) out.push({ when, kind: 'event', from: '코치진', title: month + '월 육성 보고서',
        summary: '유망주와 직접 관리하는 선수 ' + watched.length + '명 · 시즌 누적',
        lines: ['정규 시즌 누적 기록입니다. 훈련 성과는 시즌 결산에서 확인하세요.'],
        players: watched.map(p => {
          const plan = planOf(p, team.id);
          const goal = target(plan);
          const avg = p.stats.gp ? p.stats.sec / 60 / p.stats.gp : 0;
          const drill = plan?.drill;
          return note(p, [p.stats.gp + '경기 · 평균 ' + avg.toFixed(1) + '분', goal && '목표 ' + goal + '분', drill && DRILLS[drill][0] + ' ' + (p.practice?.[drill] ?? 0) + '일', goal && avg < goal - 4 && '출전 부족'].filter(Boolean).join(' · '));
        }) });
    }
  }

  // 부상: 새로 다친 우리 선수
  if (before.season === c.season) {
    const hurt = team.players.filter((p) => p.injuredDays > 0 && !p.absence && (before.roster.get(p.id)?.injured ?? 0) === 0 && before.roster.has(p.id)); // 감독이 쉬게 한 결장은 부상이 아니다
    if (hurt.length) out.push({
      when, kind: 'injury', title: `부상: ${hurt.map((p) => p.name).join(', ')}`,
      summary: hurt.map((p) => `${p.name} ${p.injuredDays}일 결장 예상`).join(' · '),
      players: hurt.map((p) => note(p, `${p.injuredDays}일`)),
    } as NewsDraft);
  }

  // 트레이드: 우리 구단이 낀 것은 따로, 리그의 큰 트레이드는 한데 모아
  const fresh = (c.trades ?? []).slice(before.trades);
  for (const r of fresh.filter((x) => x.teams.includes(c.userTeamId!))) {
    const i = r.teams.indexOf(c.userTeamId!);
    const other = teamName(c, r.teams[1 - i]);
    const sent = [names(c, r.players[i], r), ...r.picks[i].map(pickName)].filter(Boolean).join(', ');
    const got = [names(c, r.players[1 - i], r), ...r.picks[1 - i].map(pickName)].filter(Boolean).join(', ');
    out.push({ when, kind: 'trade', title: `트레이드: ${other}`, summary: `보냄 ${sent || '없음'} · 받음 ${got || '없음'}`, lines: [`보낸 것: ${sent || '없음'}`, `받은 것: ${got || '없음'}`] } as NewsDraft);
  }
  const league = fresh.filter((x) => !x.teams.includes(c.userTeamId!));
  if (league.length) out.push({
    when, kind: 'trade', title: `리그 트레이드 ${league.length}건`, summary: league.map((r) => `${teamName(c, r.teams[0])} ↔ ${teamName(c, r.teams[1])}`).join(' · '),
    lines: league.map((r) => `${teamName(c, r.teams[0])} → ${names(c, r.players[0], r) || '지명권'} / ${teamName(c, r.teams[1])} → ${names(c, r.players[1], r) || '지명권'}`),
  } as NewsDraft);

  // AI 구단이 낸 트레이드 제안
  for (const o of (c.offers ?? []).slice(before.season === c.season ? before.offers : 0)) out.push(offerNews(c, o));

  // 정규 시즌이 끝나 플레이오프가 열렸다
  if (before.phase === 'regular' && c.phase === 'playoffs') {
    const seed = c.playoffs?.seeds[c.userTeamId!];
    const rec = c.standings[c.userTeamId!];
    out.push({
      when: '정규 시즌 종료', kind: 'playoffs',
      title: seed ? `플레이오프 진출: ${seed}번 시드` : '플레이오프 탈락',
      summary: `${rec.w}승 ${rec.l}패로 정규 시즌을 마쳤습니다.${seed ? '' : ' 남은 시즌은 다른 구단의 플레이오프를 지켜봅니다.'}`,
    } as NewsDraft);
    const r = resignNews(c);
    if (r) out.push(r);
  }
  // 플레이오프 라운드가 끝났다
  if (before.phase === 'playoffs' && c.playoffs && c.playoffs.round > before.round) {
    const done = c.playoffs.series.filter((s) => s.round === before.round);
    const mine = done.find((s) => s.high === c.userTeamId || s.low === c.userTeamId);
    out.push({
      when: ROUND_NAME[before.round], kind: 'playoffs', title: `${ROUND_NAME[before.round]} 결과`,
      summary: mine ? (seriesWinnerOf(mine) === c.userTeamId ? '다음 라운드에 올랐습니다.' : '시리즈에서 졌습니다.') : `${done.length}개 시리즈가 끝났습니다.`,
      lines: done.map((s) => `${teamName(c, seriesWinnerOf(s)!)} ${Math.max(...s.wins)}-${Math.min(...s.wins)} ${teamName(c, seriesWinnerOf(s) === s.high ? s.low : s.high)}`),
    } as NewsDraft);
  }
  // 리그 소식: 달마다의 판도와 올스타, 우리 구단의 연승·연패 (leagueNews.ts)
  if (before.season === c.season && before.phase === 'regular') {
    const run = streakNews(c, before.streak);
    if (run) out.push(run);
    out.push(...monthNews(c, before.dayIndex));
  }
  // 구단주의 중간 점검 (정규 시즌의 반을 치렀다)
  if (before.season === c.season && before.gp < OWNER.half && gamesPlayed(c) >= OWNER.half) { const n = midNews(c); if (n) out.push(n); }
  // 트레이드를 요구한 선수와의 약속을 지켰는가
  if (c.promise?.done && c.promise.season === c.season && promiseKey(c) !== before.promise) out.push(promiseNews(c));
  // 시즌 결산 (파이널이 끝났다)과 구단주의 평가
  if (c.history.length > before.history) {
    const s = c.history[c.history.length - 1];
    out.push(seasonNews(c, s));
    const r = c.reviews?.at(-1);
    if (r && r.season === s.season) out.push(reviewNews(c, r));
    const d = diagnosisNews(c, before, s.season);
    if (d) out.push(d);
  }
  // 드래프트가 열려 우리 차례에서 멈췄다
  if (before.phase !== 'draft' && c.phase === 'draft' && c.draft) {
    const mine = c.draft.order.filter((x) => x.teamId === c.userTeamId);
    out.push({
      when: `${c.draft.year} 드래프트`, kind: 'draft', title: `${c.draft.year} 드래프트: 우리 차례입니다`,
      summary: `우리 지명권 ${mine.map((x) => `${x.overall}순위`).join(', ')} · 드래프트 화면에서 고르세요.`,
      lines: [
        `로터리 결과: ${c.draft.order.slice(0, 5).map((x) => `${x.overall}. ${teamName(c, x.teamId)}`).join(' · ')}`,
        ...c.draft.picks.map((x) => `${x.slot.overall}순위 ${teamName(c, x.slot.teamId)}: ${nameIn(c, x.prospectId)}`),
      ],
    } as NewsDraft);
  }
  // 드래프트가 끝났다 (FA 시장이 열렸거나 새 시즌이 열렸다): 1라운드와 우리 지명. 시장을 마칠 때는 다시 보내지 않는다
  if (c.history.at(-1)?.draft && before.phase !== 'market' && c.phase !== 'draft' && (before.season !== c.season || c.phase === 'market')) {
    const first = c.history.at(-1)!.draft!;
    const year = c.history.at(-1)!.season + 1;
    // 우리가 지명한 선수: 로스터에 못 들어 방출됐거나 트레이드로 떠난 선수도 찾는다
    const mine = new Set([...team.players, ...team.stash].map((p) => p.id));
    const everyone = [...Object.values(c.teams).flatMap((t) => [...t.players, ...t.stash]), ...c.freeAgents];
    const ours = everyone.filter((p) => p.draft?.year === year && p.draft.teamId === c.userTeamId).sort((a, b) => a.draft!.pick - b.draft!.pick);
    out.push({
      when: `${year} 드래프트`, kind: 'draft', title: `${year} 드래프트 결과`,
      summary: ours.length ? `우리 지명: ${ours.map((p) => `${p.draft!.pick}순위 ${p.name}`).join(', ')}` : '우리 구단은 이번 드래프트에서 지명하지 않았습니다.',
      lines: first.map((x) => `${x.pick}. ${teamName(c, x.teamId)} — ${x.name}${x.realPick ? ` (실제 ${x.realPick}순위)` : ''}`),
      players: ours.map((p) => note(p, `${p.draft!.pick}순위${!mine.has(p.id) ? (c.freeAgents.includes(p) ? ' · 로스터에 못 들어 방출' : ' · 다른 구단으로') : p.arrives ? ` · ${p.arrives}년 합류` : ''}`)),
    } as NewsDraft);
  }

  // FA 시장이 열렸다 (드래프트가 끝났다) / 시장을 마쳤다
  if (before.phase !== 'market' && c.phase === 'market') out.push(marketNews(c));
  if (before.phase === 'market' && c.phase !== 'market') { const r = marketResultNews(c); if (r) out.push(r); }
  // 오프시즌의 로스터 변화 (시즌이 바뀌었거나 드래프트가 끝나 새 시즌이 열렸을 때. FA 시장에서 멈추면 시장을 마칠 때)
  if (before.season !== c.season || (before.phase === 'draft' && c.phase !== 'draft' && c.phase !== 'market')) {
    const now = new Set(team.players.map((p) => p.id));
    const left = [...before.roster].filter(([id]) => !now.has(id));
    // 드래프트에서 멈췄으면 그 전에 지나간 은퇴·계약 만료·확장 드래프트는 멈춘 때의 모습(before)에 없으므로 오프시즌 기록에서 더한다
    if (c.offseason?.season === c.season) {
      for (const m of c.offseason.moves) {
        if (m.from !== c.userTeamId || !['retire', 'leave', 'expansion'].includes(m.kind) || now.has(m.id) || left.some(([id]) => id === m.id)) continue;
        left.push([m.id, { name: m.name, injured: 0, pos: m.pos, age: m.age, ovr: m.ovr }]);
      }
    }
    const retiredIds = new Set(c.retired.map((r) => r.id));
    const gone = left.filter(([id]) => retiredIds.has(id));
    const moved = left.filter(([id]) => !retiredIds.has(id));
    // 스카우트에게 맡긴 드래프트는 한 순번씩 하루로 보내므로, 앞 순번에 뽑은 신인은 마지막 날의 before에 이미 있다
    const arrived = team.players.filter((p) => !before.roster.has(p.id) || (p.draft?.year === c.season && p.draft.teamId === c.userTeamId && p.exp === 0));
    if (left.length || arrived.length) out.push({
      when: '오프시즌', kind: 'offseason', title: `${seasonLabel(c.season)} 로스터 변화`,
      summary: `은퇴 ${gone.length}명 · 떠남 ${moved.length}명 · 합류 ${arrived.length}명`,
      lines: [
        ...gone.map(([, x]) => `은퇴: ${x.name} (${x.age}세)`),
        ...moved.map(([id, x]) => `떠남: ${x.name}${whereNow(c, id)}`),
        ...arrived.map((p) => `합류: ${p.name} (${p.age}세, 종합 ${ovrOf(p)}${p.draft?.year === c.season && p.draft.teamId === c.userTeamId ? `, ${p.draft.pick}순위 지명` : ''})`),
      ],
    } as NewsDraft);
  }
  // 구단주가 올해 목표를 정했다 (새 시즌이 열렸다)
  if (c.goal && c.goal.season === c.season && goalKey(c) !== before.goal) out.push(goalNews(c));
  return out;
}

// ---------- 계약·FA (league.ts의 setResign·closeMarket, 계약 화면) ----------
const findAnywhere = (c: NbaCareer, id: string) => [...Object.values(c.teams).flatMap((t) => [...t.players, ...t.stash]), ...c.freeAgents].find((p) => p.id === id);

// 정규 시즌이 끝났다: 계약이 끝나는 우리 선수를 시즌이 끝나기 전에 정해 두라는 프런트의 편지
function resignNews(c: NbaCareer): NewsDraft | null {
  const list = expiring(c);
  if (!list.length) return null;
  const plan = c.resign?.season === c.season ? c.resign.plan : {};
  const open = list.filter((p) => !plan[p.id] && !p.contract.ext);
  return {
    when: '정규 시즌 종료', kind: 'contract', title: `재계약: 계약이 끝나는 선수 ${list.length}명`,
    summary: open.length
      ? `${open.length}명을 아직 정하지 않았습니다. 시즌이 끝나면 바로 재계약을 하니, 계약 화면에서 미리 정하세요. 정하지 않은 선수는 프런트가 정합니다.`
      : '모두 정해 두었습니다. 시즌이 끝나면 정한 대로 합니다.',
    players: list.map((p) => {
      const d = plan[p.id], ext = p.contract.ext;
      return note(p, ext ? `연장 합의 · ${ext.years}년 ${money(c.season + 1, ext.salary)}` : d ? (d.keep ? `붙잡는다 · ${d.years}년${d.share ? ` · 요구의 ${Math.round(d.share * 100)}%` : ''}` : '놓아준다') : '정하지 않음');
    }),
  } as NewsDraft;
}

// 트레이드를 요구한 선수에게 마감까지 트레이드하겠다고 한 약속의 결과
function promiseNews(c: NbaCareer): NewsDraft {
  const pr = c.promise!;
  const kept = pr.done === 'kept';
  return {
    when: dateLabel(c.season, Math.max(0, c.dayIndex - 1)), kind: 'event', from: '라커룸',
    title: `${josa(pr.name, '과', '와')}의 약속을 ${kept ? '지켰습니다' : '지키지 못했습니다'}`,
    summary: kept ? `${josa(pr.name, '은', '는')} 바라던 대로 팀을 떠났습니다.` : `트레이드 마감이 지났습니다. ${josa(pr.name, '은', '는')} 크게 실망했고, 다른 선수들도 감독의 말을 덜 믿게 되었습니다.`,
    lines: kept ? ['트레이드를 요구한 선수에게 마감 전까지 트레이드하겠다고 약속했고, 지켰습니다.'] : [`${pr.name} 사기 ${DEAL.broken}`, `다른 선수들 사기 ${DEAL.brokenTeam}`],
  };
}

// 드래프트가 끝나 FA 시장이 열렸다
export function marketNews(c: NbaCareer): NewsDraft {
  const season = c.market!.season;
  const r = marketRoom(c);
  const top = marketReady(c).sort((a, b) => marketValue(b) - marketValue(a)).slice(0, 6);
  return {
    when: `${season} 오프시즌`, kind: 'contract', title: 'FA 시장이 열렸습니다',
    summary: `연봉 총액 ${money(season, r.payroll)} (캡의 ${Math.round(r.payroll * 100)}%) · 캡 여유 ${money(season, r.space)} · 중간 규모 예외 ${money(season, r.mle)}. 계약 화면에서 제안을 내고 시장을 여세요.`,
    lines: ['선수는 연봉과 구단의 매력(지난 시즌 성적, 구단 수준, 뛸 자리)을 함께 보고 가장 나은 제안을 고릅니다. 제안하지 않고 프런트에 맡길 수도 있습니다.'],
    players: top.map((p) => note(p, `요구 ${money(season, askOf(p))}`)),
  } as NewsDraft;
}

// FA 시장을 마쳤다: 우리가 낸 제안의 결과와 데려온 선수
function marketResultNews(c: NbaCareer): NewsDraft | null {
  const m = c.market;
  if (!m?.done) return null;
  const me = c.userTeamId!;
  const moves = c.offseason?.season === c.season ? c.offseason.moves : [];
  const signs = moves.filter((x) => x.kind === 'sign' && x.to === me);
  const lines = m.delegate ? [] : m.offers.map((o) => {
    const p = findAnywhere(c, o.id);
    const to = moves.find((x) => x.kind === 'sign' && x.id === o.id)?.to;
    const name = p?.name ?? o.id;
    return to === me ? `영입: ${name} (${o.years}년 ${money(c.season, o.salary)})` : to ? `놓침: ${name} — ${josa(teamName(c, to), '과', '와')} 계약` : `놓침: ${name} — 아직 계약하지 않았다`;
  });
  const extra = signs.filter((x) => m.delegate || !m.offers.some((o) => o.id === x.id));
  if (extra.length) lines.push(...extra.map((x) => `${m.delegate ? '프런트 영입' : '로스터 채우기'}: ${x.name} (${x.contract ? `${x.contract.years}년 ${money(c.season, x.contract.salary)}` : ''})`));
  const got = signs.length;
  return {
    when: `${c.season} 오프시즌`, kind: 'contract',
    title: m.delegate ? `FA 시장: 프런트가 ${got}명을 데려왔습니다` : `FA 시장 결과: 제안 ${m.offers.length}건 가운데 ${m.offers.filter((o) => signs.some((x) => x.id === o.id)).length}명 영입`,
    summary: got ? `새로 온 선수: ${signs.map((x) => x.name).join(', ')}` : '새로 데려온 선수가 없습니다.',
    lines,
  } as NewsDraft;
}

// ---------- 구단주 (owner.ts) ----------
const ownerOf = (c: NbaCareer, id = c.userTeamId!) => `${teamName(c, id)} 구단주`;
const signed = (x: number) => (x > 0 ? `+${x}` : `${x}`);

// 개막 전에 정한 올해 목표
export function goalNews(c: NbaCareer): NewsDraft {
  const g = c.goal!;
  const trust = c.trust ?? OWNER.start;
  const label = GOAL_LABEL[g.tier];
  const past = (c.reviews ?? []).filter((r) => r.season < c.season).slice(-OWNER.rebuildYears);
  const pressed = g.tier === 1 && g.e < OWNER.rebuild && past.length === OWNER.rebuildYears && past.every((r) => r.team === g.team && r.goal === 0);
  return {
    when: dateLabel(c.season, 0), kind: 'owner', from: ownerOf(c, g.team),
    title: `${seasonLabel(c.season)} 시즌 목표: ${label}`,
    summary: `구단주의 신임 ${trust} (${trustLabel(trust)})${c.firing ? '' : ' · 해임 없음'}`,
    lines: [
      g.tier === 0 ? '전력이 리그 아래쪽이라 올해는 성적을 묻지 않겠습니다. 젊은 선수들을 키워 주십시오.'
        : pressed ? '재건은 두 해로 충분합니다. 올해는 적어도 30승을 바랍니다.'
        : `개막 전 전력과 구단의 위상으로 보면 우리는 콘퍼런스 ${g.of}개 구단 가운데 ${g.rank}번째쯤입니다. 올해는 ${josa(label, '을', '를')} 바랍니다.`,
      '시즌이 끝나면 목표와 견줘 신임이 오르내립니다: 크게 넘어서면 +15, 넘어서면 +10, 이루면 +5, 한 단계 못 미치면 −12, 그보다 못하면 −22.',
      c.firing ? '신임이 바닥나면 해임됩니다.' : "'해임 없음'으로 시작한 게임이라 신임이 바닥나도 자리는 지킵니다.",
    ],
  } as NewsDraft;
}

// 정규 시즌의 반을 치른 뒤의 중간 점검
function midNews(c: NbaCareer): NewsDraft | null {
  const s = goalStatus(c), g = c.goal;
  if (!s || !g) return null;
  const r = c.standings[c.userTeamId!];
  const trust = c.trust ?? OWNER.start;
  const danger = c.firing && s.tone === 'bad' && trust + OWNER.change[-2] <= 0;
  return {
    when: dateLabel(c.season, Math.max(0, c.dayIndex - 1)), kind: 'owner', from: ownerOf(c),
    title: `구단주의 중간 점검: ${s.text}`,
    summary: `목표 ${GOAL_LABEL[g.tier]} · ${r.w}승 ${r.l}패, 콘퍼런스 ${s.rank}위`,
    lines: [
      `지금 ${r.w}승 ${r.l}패, 콘퍼런스 ${s.rank}위입니다. 82경기로 치면 ${s.pace}승입니다.`,
      g.tier === 0 ? s.text + '.' : s.tone === 'bad' ? '남은 시즌에 기대를 걸겠습니다.' : s.tone === 'good' ? '이대로 시즌을 마쳐 주십시오.' : '고비를 잘 넘겨 주십시오.',
      ...(danger ? ['이대로 시즌이 끝나면 자리를 장담할 수 없습니다.'] : []),
      `지금의 신임: ${trust} (${trustLabel(trust)})`,
    ],
  } as NewsDraft;
}

// 시즌이 끝난 뒤의 평가 (해임이면 받은 제안까지)
export const GRADE_SHORT: Record<number, string> = { 2: '크게 넘어섬', 1: '넘어섬', 0: '목표 달성', [-1]: '조금 못 미침', [-2]: '크게 못 미침' };
export function reviewNews(c: NbaCareer, r: OwnerReview): NewsDraft {
  const lines = [VERDICT[r.grade], `구단주의 신임: ${signed(r.change)} → ${r.trust} (${trustLabel(r.trust)})`];
  if (r.pledge) lines.splice(1, 0, r.pledge === 'kept' ? '시즌 중에 구단주에게 한 약속을 지켰습니다.' : `시즌 중에 목표를 약속했지만 지키지 못해 신임이 ${-OWNER.pledge.miss} 더 깎였습니다.`);
  if (r.fired) lines.push(`${ownerOf(c, r.team)}가 감독을 해임했습니다.`, `${(c.jobs?.offers ?? []).map((id) => teamName(c, id)).join(', ')}에서 감독 자리를 제안했습니다. 한 곳을 고르면 그 구단의 감독으로 이번 드래프트부터 맡고, 고르지 않으면 감독 생활을 끝냅니다.`);
  else if (c.firing && r.trust + OWNER.change[-2] <= 0) lines.push('신임이 바닥에 가깝습니다. 다음 시즌에 목표에 크게 못 미치면 해임될 수 있습니다.');
  else if (!c.firing && r.trust === 0) lines.push("신임이 바닥났지만 '해임 없음'으로 시작한 게임이라 자리는 지킵니다.");
  return {
    when: '시즌 결산', kind: 'owner', from: ownerOf(c, r.team),
    title: r.fired ? '구단주의 평가: 해임' : `구단주의 평가: ${GRADE_SHORT[r.grade]}`,
    summary: `목표 ${GOAL_LABEL[r.goal]} · 결과 ${RESULT[r.result]} (${r.wins}승 ${r.losses}패)`,
    lines,
  } as NewsDraft;
}

// 해임된 뒤 새 구단을 맡았다
export function jobNews(c: NbaCareer): NewsDraft {
  const team = userOf(c);
  const top = [...team.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 3);
  return {
    when: '오프시즌', kind: 'welcome',
    title: `${teamName(c, team.id)}의 감독이 되었습니다`,
    summary: `구단주의 신임은 ${OWNER.start}에서 다시 시작합니다. 이번 오프시즌의 드래프트부터 맡습니다.`,
    lines: [`주축 선수: ${top.map((p) => `${p.name} (${ovrOf(p)})`).join(', ')}`, '새 시즌이 열리면 구단주가 올해 목표를 알려 줍니다.'],
  } as NewsDraft;
}

// 해임된 뒤 제안을 받지 않고 감독 생활을 끝냈다
export function farewellNews(c: NbaCareer): NewsDraft {
  const rs = c.reviews ?? [];
  const stints: { team: string; from: number; to: number; w: number; l: number }[] = [];
  for (const r of rs) {
    const last = stints.at(-1);
    if (last && last.team === r.team) { last.to = r.season; last.w += r.wins; last.l += r.losses; } else stints.push({ team: r.team, from: r.season, to: r.season, w: r.wins, l: r.losses });
  }
  const titles = rs.filter((r) => r.result === 6).length;
  return {
    when: '오프시즌', kind: 'owner', from: '리그 사무국',
    title: '감독 생활을 마쳤습니다',
    summary: `${rs.length}시즌 · ${rs.reduce((s, r) => s + r.wins, 0)}승 ${rs.reduce((s, r) => s + r.losses, 0)}패 · 우승 ${titles}번`,
    lines: stints.map((x) => `${teamName(c, x.team)}: ${seasonLabel(x.from)}${x.to > x.from ? `~${seasonLabel(x.to)}` : ''}, ${x.w}승 ${x.l}패`),
  } as NewsDraft;
}

// 드래프트에서 뽑힌 선수의 이름 (뽑은 구단의 로스터나 해외 명단에서 찾는다)
function nameIn(c: NbaCareer, prospectId: string) {
  for (const t of Object.values(c.teams)) for (const p of [...t.players, ...t.stash]) if (p.realId === prospectId || p.id === prospectId) return p.name;
  return c.draft?.pool.find((x) => x.spec.id === prospectId)?.spec.name.kr ?? prospectId;
}

function whereNow(c: NbaCareer, id: string) {
  for (const t of Object.values(c.teams)) if (t.players.some((p) => p.id === id)) return ` → ${teamName(c, t.id)}`;
  return c.freeAgents.some((p) => p.id === id) ? ' → 자유계약' : '';
}


// 시즌이 끝난 뒤의 전력 진단: 주축 여덟 명의 종합이 한 해 사이에 왜 오르내렸는지를 짚는다 (나이, 성장, 떠난 선수).
// 강팀을 맡아 손을 대지 않아도 몇 해는 이기다가 주축이 늙으며 무너지는데, 그 까닭이 화면에 보이지 않았다.
// before: 파이널이 끝나기 전(성장·하락과 재계약 전)의 우리 로스터. 지금의 로스터는 성장·하락, 은퇴, 재계약을 거친 뒤다
// core: 주축의 수. swing: 평균이 이만큼 움직이면 오르내렸다고 본다. old: 내리막 나이의 주축이 이만큼이면 알린다. list: 한 줄에 적는 선수 수
export const DIAGNOSIS = { core: 8, swing: 1, old: 3, list: 4 };
export function diagnosisNews(c: NbaCareer, before: Snapshot, season: number): NewsDraft | null {
  if (!c.userTeamId || c.jobs || c.finished || before.roster.size < DIAGNOSIS.core) return null;
  const team = userOf(c);
  if (team.players.length < DIAGNOSIS.core) return null;
  const top = <T extends { ovr: number }>(xs: T[]) => [...xs].sort((x, y) => y.ovr - x.ovr).slice(0, DIAGNOSIS.core);
  const avg = (xs: { ovr: number }[]) => xs.reduce((t, x) => t + x.ovr, 0) / xs.length;
  const was = top([...before.roster.entries()].map(([id, x]) => ({ id, ...x })));
  const now = top(team.players.map((x) => ({ id: x.id, name: x.name, pos: x.pos, age: x.age, ovr: ovrOf(x), p: x })));
  const a = avg(was), b = avg(now), diff = b - a;
  // 남은 선수의 변화 (지난 시즌 주축이었거나 지금 주축인 선수)
  const core = new Set([...was.map((x) => x.id), ...now.map((x) => x.id)]);
  const moves = team.players.filter((x) => core.has(x.id) && before.roster.has(x.id))
    .map((x) => ({ p: x, from: before.roster.get(x.id)!.ovr, to: ovrOf(x) })).filter((x) => x.from !== x.to);
  const show = (x: typeof moves[number]) => `${x.p.name}(${x.p.age}세, ${x.from} → ${x.to})`;
  const up = moves.filter((x) => x.to > x.from).sort((x, y) => (y.to - y.from) - (x.to - x.from)).slice(0, DIAGNOSIS.list);
  const down = moves.filter((x) => x.to < x.from).sort((x, y) => (x.to - x.from) - (y.to - y.from)).slice(0, DIAGNOSIS.list);
  // 떠난 주축: 은퇴했거나 계약이 끝나 나갔다
  const gone = was.filter((x) => !team.players.some((q) => q.id === x.id)).map((x) => {
    const m = c.offseason?.moves.find((v) => v.id === x.id && (v.kind === 'retire' || v.kind === 'leave'));
    const why = m?.kind === 'retire' ? '은퇴' : m?.reason === 'player' ? '계약이 끝나 다른 곳을 찾았다' : m?.reason === 'budget' ? '연봉 총액이 넘쳐 붙잡지 못했다' : m?.reason === 'pay' ? '부른 연봉을 받지 않았다' : '붙잡지 않았다';
    return `${x.name}(종합 ${x.ovr}, ${why})`;
  });
  const old = now.filter((x) => x.age >= x.p.curve.declineAge);
  const young = now.filter((x) => x.age < x.p.curve.peakAge);
  const ending = now.filter((x) => x.p.contract.years === 1);
  const age = now.reduce((t, x) => t + x.age, 0) / now.length;
  // 내려간 몫 가운데 남은 주축의 하락이 반을 넘으면 늙은 탓이고, 아니면 떠난 선수의 탓이다
  const aging = was.reduce((t, x) => { const q = team.players.find((v) => v.id === x.id); return t + (q ? ovrOf(q) - x.ovr : 0); }, 0) / DIAGNOSIS.core;
  const verdict = diff <= -DIAGNOSIS.swing ? (gone.length && aging > diff / 2 ? '주축을 잃어 전력이 내려갔습니다' : '주축이 늙어 전력이 내려갔습니다')
    : diff >= DIAGNOSIS.swing ? '전력이 올랐습니다'
    : old.length >= DIAGNOSIS.old ? '전력은 지켰지만 주축이 늙고 있습니다' : '전력을 지켰습니다';
  const lines = [`주축 ${DIAGNOSIS.core}명의 종합 평균: ${a.toFixed(1)} → ${b.toFixed(1)} (${diff >= 0 ? '+' : ''}${diff.toFixed(1)}) · 평균 나이 ${age.toFixed(1)}세`];
  if (down.length) lines.push(`내려간 선수: ${down.map(show).join(', ')}`);
  if (up.length) lines.push(`오른 선수: ${up.map(show).join(', ')}`);
  if (gone.length) lines.push(`떠난 주축: ${gone.join(', ')}`);
  lines.push(old.length
    ? `내리막 나이에 든 주축 ${old.length}명: ${old.map((x) => `${x.name}(${x.age}세)`).join(', ')}. 이 나이부터는 해마다 종합이 내려가기 쉽습니다.`
    : '주축 가운데 내리막 나이에 든 선수는 없습니다.');
  if (young.length) lines.push(`전성기가 아직 오지 않은 주축 ${young.length}명: ${young.map((x) => `${x.name}(${x.age}세)`).join(', ')}`);
  if (ending.length) lines.push(`새 시즌이 끝나면 계약이 끝나는 주축: ${ending.map((x) => x.name).join(', ')}. 계약·FA에서 미리 붙잡을 수 있습니다.`);
  // 무엇을 하면 되는가 (한 줄)
  if (old.length >= DIAGNOSIS.old || diff <= -DIAGNOSIS.swing) lines.push(young.length >= 3
    ? '젊은 주축이 받쳐 주고 있습니다. 늙은 주축의 값이 남아 있을 때 트레이드로 바꾸는 것도 길입니다.'
    : '뒤를 이을 젊은 선수가 모자랍니다. 드래프트 지명권을 모으거나, 값이 남아 있는 노장을 젊은 선수로 바꿔 두지 않으면 몇 해 안에 순위가 떨어집니다.');
  return {
    season, when: '시즌 결산', kind: 'diagnosis', from: '코치진',
    title: `전력 진단: ${verdict}`,
    summary: `주축 종합 ${a.toFixed(1)} → ${b.toFixed(1)} · 평균 나이 ${age.toFixed(1)}세${old.length ? ` · 내리막 ${old.length}명` : ''}`,
    lines,
    players: now.map((x) => ({ id: x.id, name: x.name, pos: x.pos, age: x.age, ovr: x.ovr, note: x.age >= x.p.curve.declineAge ? '내리막' : x.age < x.p.curve.peakAge ? '전성기 전' : '전성기' })),
  };
}

export function seasonNews(c: NbaCareer, s: SeasonSummary): NewsDraft {
  const me = s.standings.find((x) => x.teamId === c.userTeamId);
  const name = (id?: string) => (id ? s.names[id] ?? id : '-');
  const reach = me?.round === 5 ? '우승' : me?.round ? `${ROUND_NAME[me.round]} 진출` : '플레이오프 탈락';
  return {
    season: s.season, when: '시즌 결산', kind: 'season',
    title: `${seasonLabel(s.season)} 우승: ${teamName(c, s.champion)}`,
    summary: `우리 구단 ${me ? `${me.wins}승 ${me.losses}패 · ${reach}` : ''}`,
    lines: [
      `파이널: ${teamName(c, s.champion)} ${s.finals[0]}-${s.finals[1]} ${teamName(c, s.runnerUp)}`,
      `${HONOR.mvp}: ${name(s.awards.mvp)} · ${HONOR.finalsMvp}: ${name(s.awards.finalsMvp)}`,
      `${HONOR.roy}: ${name(s.awards.roy)} · ${HONOR.dpoy}: ${name(s.awards.dpoy)}`,
      ...s.awards.allNba.map((t, i) => `${HONOR.allNba[i]}: ${t.map(name).join(', ')}`),
      ...(c.finished && c.ended !== 'quit' && s.season === c.lastSeason ? [`실제 역사 구간이 끝났습니다. 기록실의 결산에서 ${c.history.length}시즌의 감독 생활과 실제 역사와 달라진 것을 돌아볼 수 있습니다. 홈에서 이어서 하면 ${c.lastSeason + 1}년 드래프트부터 이 세계가 만든 선수들이 들어옵니다.`] : []),
    ],
  };
}
