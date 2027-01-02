'use client';

// 화면 상태와 입력 처리 (NBA 판). 게임 로직은 전부 src/game/nba에 있고, 여기서는 커리어를 들고 입력을 전달하기만 한다.
// 리그는 커리어 객체를 제자리에서 고치므로, 상태는 하나의 변경 가능한 객체로 두고 입력을 처리할 때마다 다시 그리도록 알린다.
// 세이브는 IndexedDB에 둔다 (store.ts). 표지가 바로 그릴 수 있게 칸의 요약만 localStorage에 둔다.
// 직접 지휘하는 경기(S.match)는 리그가 꾸린 경기(league.ts liveGame)를 엔진에서 한 공격권씩 돌린다 (진행과 알림은 live.ts).
// 경기가 끝나면 그 결과를 넣어 하루를 보낸다(playDay의 ctx.played). 끝나기 전에 창이 닫혀도 이어 할 수 있게 조작 기록을 저장해 둔다.
import { currentSeries, type Counter } from '@/game/nba/seriesPlan';
import { planOf, target, type Plan } from '@/game/nba/plans';
import { useEffect, useReducer, useState } from 'react';
import { flushSync } from 'react-dom';
import { createGame } from '@/game/match/engine';
import { callsOf, recording, replay } from '@/game/match/replay';
import type { Call } from '@/game/match/replay';
import {
  autoLineup, closeMarket, continueCareer, createNbaCareer, declineOffer, draftChoose, liveGame, makeTrade, marketOffer, offerTerms, playDay, releasePlayer, resumeNbaCareer, setResign, setStarter, signInSeason, takeJob,
  talkExtension, teamName, userManager, userPairing,
} from '@/game/nba/league';
import { gamesPlayed, OWNER } from '@/game/nba/owner';
import { pauseBefore, pauseReason, seriesResult } from '@/game/nba/pause';
import type { GameSetup, LeagueContext, TradeOffer } from '@/game/nba/league';
import { onTheClock } from '@/game/nba/draft';
import { resolveEvent } from '@/game/nba/people';
import type { EventOutcome } from '@/game/nba/people';
import { nextGame } from '@/game/nba/playoffs';
import type { NbaCareer, TrainingIntensity } from '@/game/nba/types';
import type { PlayerRole, Tactics } from '@/game/types';
import { dateLabel, ROUND_NAME, whenOf } from '@/game/nba/calendar';
import { readJson, removeKey, writeJson } from './store';
import { pickFile, saveFile, store, unlockAchievement } from '@/platform';
import { earnedAchievements } from '@/game/nba/achievements';
import { BRAND } from '@/platform/brand';
import { DEFAULT_ID, deletePack, importPack, listWorlds, loadPack, randomWorld, savePack, openWorldById, type WorldInfo } from './worlds';
import { makeSaveFile, missingPack, packOfCareer, readSaveFile, upgradeCareer } from './savefile';
import { checkPack } from '@/game/world/validate';
import type { ClubLook, WorldPack } from '@/game/world/pack';
import { lookOf, world, worldOpen } from '@/game/world/world';
const worldTitle = () => (worldOpen() ? world().title.kr || world().title.en : undefined);
import { eventNews, farewellNews, goalNews, jobNews, newsAfter, snapshot, welcome } from './news';
import type { GameNote, News, NewsDraft } from './news';
import { BREAK_MS, DEFAULT_PREFS, FEED_LIMIT, SPEEDS, TIRED_LEVELS, addNote, advanceMatch, beginPossession, logChange, newMatch, periodLabel, reveal } from './live';
import type { ActiveMatch, AlertKey, FeedMode, MatchPrefs, SpeedKey } from './live';
import { DEFENSE, DEFENSE_ROLE, FOCUS, OFFENSE_ROLE, PACE } from '@/components/shared/ui';

export type { ActiveMatch } from './live';

const KEY = {
  career: (slot: number) => `career-${slot}`,
  inbox: (slot: number) => `inbox-${slot}`,
  slots: 'nba-manager-slots-v1', // 칸별 요약 (localStorage)
  last: 'nba-manager-slot-v1', // 마지막으로 하던 칸
  names: 'nba-manager-names-v1', // 이름 표기 (한글/영문)
  match: (slot: number) => `nba-manager-match-v1-s${slot}`, // 직접 지휘하던 경기 (localStorage. 공격권마다 쓴다)
  prefs: 'nba-manager-match-prefs-v1', // 경기 속도·자동 정지·중계 보기·교체 방식
};
const INBOX_LIMIT = 200;
export const SLOTS = [1, 2, 3];

export interface SlotInfo { slot: number; teamId: string; season: number; team: string; when: string; done: boolean; look?: ClubLook; world?: string }
export type ScreenKey = 'home' | 'inbox' | 'squad' | 'tactics' | 'schedule' | 'standings' | 'teams' | 'leaders' | 'records' | 'draft' | 'offseason' | 'trade' | 'contract';
export type RecordsTab = 'seasons' | 'leaders' | 'draft' | 'teams' | 'legends' | 'summary'; // 기록실의 보기
export type NameStyle = 'kr' | 'en';
// 여러 날을 한꺼번에 보낼 때 어디서 멈추는가. 플레이오프가 열릴 때, 드래프트에서 내 차례일 때, 새 시즌이 열릴 때는 언제나 멈춘다.
// gameDay: 우리 경기가 있는 날의 아침 (그날을 보내지 않고 멈춘다. 직접 지휘하러 갈 때)
export type SimTarget = 'day' | 'nextGame' | 'week' | 'regularEnd' | 'playoffsEnd' | 'gameDay';

export interface GameState {
  career: NbaCareer | null;
  slot: number; // 지금 쓰는 세이브 칸. 표지에서는 새 게임이 들어갈 빈 칸 (없으면 0)
  slots: (SlotInfo | null)[];
  stage: 'title' | 'worlds' | 'new' | 'editor'; // 게임 밖에서 보는 화면: 표지, 세계 고르기, 구단 고르기, 세계 고치기
  worlds: WorldInfo[]; // 세계 고르기의 목록
  worldId: string; // 새 게임을 시작할 세계
  editing: WorldPack | null; // 고치고 있는 세계 (편집기)
  busy: string | null; // 오래 걸리는 일을 하는 중 (세계 만들기 등)
  report: { title: string; lines: string[]; good?: boolean } | null; // 팩·세이브 불러오기의 결과, 우리 구단의 플레이오프 시리즈가 끝난 결과
  lastSlot: number; // 표지의 "이어하기"가 여는 칸 (없으면 0)
  loading: boolean; // 세이브를 읽는 중
  screen: ScreenKey;
  startSeed: number;
  nameStyle: NameStyle;
  inbox: News[]; // 최신이 앞
  messageId: number | null;
  playerId: string | null; // 열어 본 선수 정보 창
  teamId: string | null; // 열어 본 다른 구단
  sim: { target: SimTarget; days: number; command?: boolean } | null; // 여러 날을 보내는 중 (command: 멈추면 그 경기를 직접 지휘한다)
  notice: string | null; // 저장 실패처럼 알려야 할 것
  // 결과만 보고 넘긴 우리 경기의 요약 한 줄 (simulate). 한 경기면 점수와 수훈 선수(id: 그 경기 소식), 여러 경기면 그동안의 승패
  result: { text: string; detail?: string; won?: boolean; id?: number } | null;
  match: ActiveMatch | null; // 직접 지휘하는 경기 (있으면 경기 화면을 보여 준다)
  prefs: MatchPrefs;
  trade: TradeOffer | null; // 트레이드 화면에서 만들고 있는 제안 (선수 정보를 보고 돌아와도 남는다. 저장하지 않는다)
  lastEvent: EventOutcome | null; // 방금 고른 사건의 결과 (그날 결정 창에 보여 준다. 저장하지 않는다)
  recordsTab: RecordsTab | null; recordsYear: number | null; // 기록실에서 보던 보기와 드래프트 해 (다른 화면에서 결산·드래프트로 바로 열 수 있게. 저장하지 않는다)
}
export type PlayingState = GameState & { career: NbaCareer };

const randomSeed = () => Math.floor(Math.random() * 90000) + 1;
const userId = (c: NbaCareer) => c.userTeamId!;

// ---------- 저장 ----------

function slotInfoOf(slot: number, c: NbaCareer): SlotInfo {
  const w = whenOf(c);
  return { slot, teamId: userId(c), season: c.season, team: teamName(c, userId(c)), when: `${w.title} · ${w.sub}`, done: !!c.finished && c.ended === 'quit', look: lookOf(userId(c), c.season), world: worldTitle() }; // 실제 역사 구간이 끝나 멈춘 게임은 이어서 할 수 있다
}
const readSlots = (): (SlotInfo | null)[] => {
  const saved = readJson<(SlotInfo | null)[]>(KEY.slots, []);
  return SLOTS.map((n) => saved.find((x) => x?.slot === n) ?? null);
};
const firstEmpty = (slots: (SlotInfo | null)[]) => SLOTS.find((_, i) => !slots[i]) ?? 0;
const lastOf = (slots: (SlotInfo | null)[], prefer: number) => (slots[prefer - 1] ? prefer : slots.find(Boolean)?.slot ?? 0);

// 지금 게임을 저장한다. 커리어는 IndexedDB(비동기), 칸의 요약은 바로
function save(S: GameState) {
  if (!S.career || !S.slot) return;
  S.slots[S.slot - 1] = slotInfoOf(S.slot, S.career);
  writeJson(KEY.slots, S.slots);
  writeJson(KEY.last, S.slot);
  void store.write(KEY.career(S.slot), S.career).then((ok) => { if (!ok) S.notice = '저장하지 못했습니다. 저장 공간을 확인해 주세요.'; });
  void store.write(KEY.inbox(S.slot), S.inbox);
}

const initialState = (): GameState => {
  const slots = readSlots();
  const last = readJson<number>(KEY.last, 1);
  return {
    career: null, stage: 'title', loading: false, worlds: [], worldId: DEFAULT_ID, editing: null, busy: null, report: null,
    lastSlot: lastOf(slots, SLOTS.includes(last) ? last : 1), slot: firstEmpty(slots), slots,
    screen: 'home', startSeed: randomSeed(),
    nameStyle: readJson<NameStyle>(KEY.names, 'kr') === 'en' ? 'en' : 'kr',
    inbox: [], messageId: null, playerId: null, teamId: null,
    sim: null, notice: null, result: null, match: null, prefs: loadPrefs(), trade: null, lastEvent: null, recordsTab: null, recordsYear: null,
  };
};

function loadPrefs(): MatchPrefs {
  const saved = readJson<Partial<MatchPrefs>>(KEY.prefs, {});
  const prefs = { ...DEFAULT_PREFS, ...saved, alerts: { ...DEFAULT_PREFS.alerts, ...saved.alerts } };
  if (!TIRED_LEVELS.includes(prefs.tiredAt)) prefs.tiredAt = DEFAULT_PREFS.tiredAt;
  if (!(prefs.speed in SPEEDS)) prefs.speed = DEFAULT_PREFS.speed;
  return prefs;
}

// ---------- 직접 지휘하는 경기 ----------

// 점수판 아래에 적는 경기 이름: 정규 시즌의 날짜, 플레이인, 플레이오프의 라운드와 몇 차전
function matchLabel(c: NbaCareer, setup: GameSetup) {
  if (setup.kind === 'regular') return `정규 시즌 · ${dateLabel(c.season, c.dayIndex)}`;
  const po = c.playoffs;
  if (!po || po.playIn?.some((f) => !f.score)) return '플레이인 토너먼트';
  const s = po.series.find((x) => x.round === po.round && [x.high, x.low].includes(setup.home) && [x.high, x.low].includes(setup.away));
  if (!s) return ROUND_NAME[po.round] ?? '플레이오프';
  const me = c.userTeamId!;
  const [mine, theirs] = s.high === me ? s.wins : [s.wins[1], s.wins[0]];
  return `${ROUND_NAME[s.round]} ${s.wins[0] + s.wins[1] + 1}차전 · 시리즈 ${mine}-${theirs}`;
}

// 리그가 꾸린 경기로 엔진의 경기를 만든다. calls가 있으면 그 조작을 다시 넣는다 (어긋나면 null)
function matchOf(c: NbaCareer, setup: GameSetup, calls: Call[] = []): ActiveMatch | null {
  const side = setup.home === c.userTeamId ? 0 : 1;
  const raw = createGame(setup.teams[0], setup.teams[1], { seed: setup.seed, log: true, manual: side === 0 ? [true, false] : [false, true], tuning: setup.tuning });
  if (calls.length && !replay(raw, calls)) return null;
  return newMatch({ game: recording(raw, [...calls]), side, home: setup.home, away: setup.away, kind: setup.kind, label: matchLabel(c, setup) }, c.counter);
}

// 저장해 두는 진행 중인 경기: 엔진의 경기는 그대로 저장할 수 없어, 엔진에 넣은 조작만 적어 두었다가 불러올 때 같은 경기를 만들어 다시 넣는다
// (src/game/match/replay.ts). 화면 쪽 상태(알림, 멈춘 이유 등)는 그대로 담는다.
interface MatchSave {
  v: 1;
  season: number;
  phase: NbaCareer['phase'];
  dayIndex: number;
  counter: number;
  home: string;
  away: string;
  calls: Call[];
  score: [number, number]; // 다시 넣은 결과가 저장할 때와 같은지 확인한다
  ui: Pick<ActiveMatch, 'tacticChanges' | 'notes' | 'flags' | 'periodMark' | 'breakInfo' | 'pause' | 'pauseFix' | 'endSeen' | 'scene' | 'lastEnd'>;
}

// 경기가 한 공격권 진행되거나 감독이 손을 쓸 때마다 부른다. 경기가 없으면 저장해 둔 것을 지운다.
function saveMatch(S: GameState) {
  const m = S.match;
  if (!S.career || !S.slot) return;
  if (!m) { removeKey(KEY.match(S.slot)); return; }
  if (m.pending) return; // 연출 중에는 화면이 엔진보다 한 공격권 뒤에 있다. 결과를 드러낸 뒤에 저장한다
  const calls = callsOf(m.game);
  if (!calls?.some((x) => x === 's')) { removeKey(KEY.match(S.slot)); return; } // 아직 시작하지 않은 경기
  const c = S.career;
  const { score } = m.game.result();
  const data: MatchSave = {
    v: 1, season: c.season, phase: c.phase, dayIndex: c.dayIndex, counter: m.counter, home: m.home, away: m.away, calls, score: [score.home, score.away],
    ui: { tacticChanges: m.tacticChanges, notes: m.notes, flags: m.flags, periodMark: m.periodMark, breakInfo: m.breakInfo, pause: m.pause, pauseFix: m.pauseFix, endSeen: m.endSeen, scene: m.scene, lastEnd: m.lastEnd },
  };
  writeJson(KEY.match(S.slot), data);
}

// 이 칸에 저장해 둔, 오늘 치르던 경기 (다른 날의 것이면 null)
const savedMatchFor = (slot: number, c: NbaCareer) => {
  const s = readJson<MatchSave | null>(KEY.match(slot), null);
  return s?.v === 1 && s.season === c.season && s.phase === c.phase && s.dayIndex === c.dayIndex && s.counter === c.counter && Array.isArray(s.calls) ? s : null;
};

// 저장해 둔 경기를 되살린다. 오늘 우리 경기가 아니거나 다시 넣은 결과가 저장할 때와 다르면(게임이 바뀐 경우) null
function restoreMatch(c: NbaCareer, s: MatchSave): ActiveMatch | null {
  const setup = liveGame(c, leagueOf(c, []));
  if (!setup || setup.home !== s.home || setup.away !== s.away) return null;
  const m = matchOf(c, setup, s.calls);
  if (!m) return null;
  const r = m.game.result();
  if (r.score.home !== s.score[0] || r.score.away !== s.score[1]) return null;
  Object.assign(m, s.ui);
  m.feed = r.log.slice(-FEED_LIMIT).reverse().map((e) => ({ ...e }));
  m.logMark = r.log.length;
  m.possessions = s.calls.filter((x) => x === 's').length;
  if (!r.finished && !m.pause) m.pause = '저장해 둔 경기를 이어서 합니다. 준비되면 계속 진행하세요.';
  return m;
}

// 오늘 우리 경기를 직접 지휘하러 경기장에 들어간다. 교체 방식은 지난 경기에 쓰던 대로 시작한다
function startCommand(S: PlayingState) {
  if (S.match) return; // 이미 경기장에 있다: 버튼을 연달아 눌러도 경기를 새로 만들지 않는다
  const c = S.career;
  const setup = liveGame(c, leagueOf(c, []));
  const m = setup && matchOf(c, setup);
  if (!m) return;
  if (S.prefs.autoSub) m.game.setAuto(m.side, true);
  S.match = m;
  S.playerId = null; S.teamId = null;
}

// 경기를 바로 멈춘다. 연출 중인 공격권이 있으면 결과를 곧바로 드러낸다 (경기 종료·끝까지 맡기기·화면을 떠날 때)
function stopMatchTimer(S: GameState) {
  const m = S.match;
  if (!m) return;
  if (m.timer) clearTimeout(m.timer);
  m.timer = null;
  m.playing = false;
  m.interlude = null;
  if (m.pending) reveal(m, S.prefs, m.pending);
}

// 경기를 한 공격권씩 흘려보낸다. 공격권마다 코트 연출을 보여 준 뒤 결과를 드러내고,
// 중요한 순간이면 멈추고, 쿼터 사이에는 잠깐 쉬었다가 이어 간다.
// keepGoing이 false면 공격권 하나만 보여 주고 멈춘다 (일시정지 중 공격권 하나 진행)
function tick(S: GameState, rerender: () => void, keepGoing = true) {
  const m = S.match;
  if (!m || (keepGoing && !m.playing)) return;
  m.timer = null;
  m.interlude = null;
  const b = beginPossession(m, S.prefs);
  if (!b) { stopMatchTimer(S); rerender(); return; }

  const finishUp = () => {
    if (S.match !== m) return; // 그사이 경기를 떠났다
    m.timer = null;
    const r = reveal(m, S.prefs, b.pending);
    if (r.finished) stopMatchTimer(S);
    else if (r.stop) { m.pause = r.stop; stopMatchTimer(S); }
    saveMatch(S); // 공격권마다 저장해 두면 창이 닫혀도 여기서부터 이어 할 수 있다
    if (r.finished || r.stop) {
      // 멈췄다
    } else if (!keepGoing || !m.playing) {
      // 공격권 하나만 보여 주거나, 연출 중에 일시정지를 눌렀다
    } else if (r.periodEnded) {
      m.interlude = `${periodLabel(m.game.view().period)} 시작 전 휴식`;
      m.timer = setTimeout(() => tick(S, rerender), BREAK_MS);
    } else {
      m.timer = setTimeout(() => tick(S, rerender), SPEEDS[S.prefs.speed].gap);
    }
    rerender();
  };

  if (b.ms > 0) { m.timer = setTimeout(finishUp, b.ms); rerender(); } else finishUp();
}

// 방금 엔진이 남긴 중계 한 줄(교체·작전 타임)을 화면 중계에 옮긴다. 연출 중이면 그 공격권 뒤에 붙인다
function pushLastLog(m: ActiveMatch) {
  const last = m.game.result().log.at(-1);
  if (!last) return;
  if (m.pending) m.deferredLog.push({ ...last });
  else m.feed.unshift({ ...last });
}

const liveOf = (S: GameState): ActiveMatch => { if (!S.match) throw new Error('진행 중인 경기가 없습니다.'); return S.match; };

// 중계에 남기는 전술·개인 지시의 이름 (화면의 버튼 글자와 같다)
const FOCUS_NAME: Record<string, string> = FOCUS;
const DEFENSE_NAME: Record<string, string> = DEFENSE;
const PACE_NAME: Record<string, string> = Object.fromEntries(PACE);
const TACTIC_LABEL: Partial<Record<keyof Tactics, string>> = { focus: '공격', defense: '수비', pace: '템포', keyPlayerId: '에이스', denyPlayerId: '집중 마크', denyDefenderId: '마크 담당' };
const OFFENSE_ROLE_NAME: Record<string, string> = Object.fromEntries(OFFENSE_ROLE);
const DEFENSE_ROLE_NAME: Record<string, string> = Object.fromEntries(DEFENSE_ROLE);

// ---------- 하루 ----------

// 리그에 넘기는 감독과 경기 알림. 우리 구단의 경기는 박스스코어를 받아 소식으로 만든다
function leagueOf(c: NbaCareer, notes: GameNote[]): LeagueContext {
  return {
    managers: { [userId(c)]: userManager },
    onGame: (kind, home, away, g) => { if (home === userId(c) || away === userId(c)) notes.push({ kind, home, away, box: g.box, overtime: g.periods > 4 }); },
  };
}

function deliver(S: GameState, drafts: NewsDraft[]) {
  if (!S.career || !drafts.length) return;
  let id = S.inbox.reduce((m, x) => Math.max(m, x.id), 0);
  const fresh: News[] = drafts.map((d) => ({ ...d, season: d.season ?? S.career!.season, id: ++id, unread: true }));
  const all = [...fresh.reverse(), ...S.inbox];
  // 한도를 넘으면 오래된 것부터 버리지만, 가장 최근의 전력 진단은 남긴다 (홈이 다음 진단이 올 때까지 보인다)
  const keep = all.find((x) => x.kind === 'diagnosis');
  S.inbox = all.slice(0, INBOX_LIMIT);
  if (keep && !S.inbox.includes(keep)) S.inbox[S.inbox.length - 1] = keep;
}

// 이룬 도전 과제를 연다 (Steam에서만 듣는다. achievements.ts)
function unlockEarned(c: NbaCareer) {
  try { for (const k of earnedAchievements(c)) unlockAchievement(k); } catch { /* 판정이 실패해도 게임은 그대로 간다 */ }
}

// 하루를 보낸다. played: 직접 지휘해 끝낸 우리 경기 (리그는 그 대진을 다시 돌리지 않고 이 결과를 쓴다). 돌려주는 값: 우리 경기
function runDay(S: PlayingState, played?: LeagueContext['played']): GameNote[] {
  const c = S.career;
  const before = snapshot(c);
  const notes: GameNote[] = [];
  const ctx: LeagueContext = { ...leagueOf(c, notes), played };
  const pb = pauseBefore(c);
  const seasons = c.history.length;
  playDay(c, ctx); // 드래프트에서 우리 차례면 AI의 눈으로 대신 고른다
  if (c.history.length > seasons) unlockEarned(c); // 시즌이 끝났다
  deliver(S, newsAfter(c, before, notes));
  // 우리 구단의 플레이인·시리즈가 끝났으면 결과 창을 띄운다 (건너뛰는 중이면 simulate가 이것을 보고 멈춘다)
  const sr = seriesResult(c, pb);
  if (sr) S.report = { title: sr.title, lines: sr.lines, good: sr.won };
  return notes;
}

// 멈춘 오프시즌이면 그 화면으로 (드래프트, FA 시장). otherwise: 아니면 갈 화면
const screenFor = (c: NbaCareer, otherwise: ScreenKey = 'home'): ScreenKey => (c.phase === 'draft' ? 'draft' : c.phase === 'market' ? 'contract' : otherwise);

// 내 차례의 드래프트인가
export const myPick = (c: NbaCareer) => c.phase === 'draft' && !!c.draft && onTheClock(c.draft)?.teamId === c.userTeamId;

// 여러 날을 보낸다. 한 번에 40ms 안팎씩 나눠 돌려 화면이 멈추지 않게 하고, 멈출 때가 되면 저장한다.
// command: 우리 경기가 있는 날에 멈췄으면 그 경기를 직접 지휘하러 들어간다
function simulate(S: PlayingState, rerender: () => void, target: SimTarget, command = false) {
  if (S.sim || S.match || S.career.finished || S.career.event || S.career.jobs || S.career.phase === 'market') return; // 감독의 결정을 기다리는 사건, 해임 뒤의 제안, FA 시장이 있으면 날을 보내지 않는다
  const c = S.career;
  const start = { season: c.season, phase: c.phase, user: c.userTeamId };
  S.notice = null; S.report = null; S.result = null; // 지난번에 멈춘 까닭과 결과 창은 날을 다시 보내면 지운다
  S.sim = { target, days: 0, command };
  const firstNews = S.inbox[0]?.id ?? 0; // 이 건너뛰기에서 온 경기 소식을 가린다
  const tally = { n: 0, w: 0 }; // 그동안 치른 우리 경기와 이긴 경기 (받은 소식은 한도를 넘으면 지워지므로 따로 센다)
  const reached = (games: GameNote[]) => {
    if (c.finished || c.season !== start.season || c.phase === 'draft' || c.phase === 'market') return true;
    if (c.event || c.jobs) return true; // 감독이 결정할 사건이 생겼거나 해임되었다
    if (c.phase !== start.phase) return true; // 플레이오프가 열렸다
    if (target === 'day') return true;
    if (target === 'nextGame') return games.length > 0;
    if (target === 'week') return S.sim!.days >= 7;
    return false; // regularEnd·playoffsEnd: 단계가 바뀔 때 멈춘다
  };
  // 결과만 본 경기: 한 경기면 점수와 수훈 선수, 여러 경기면 그동안의 승패를 한 줄로 남긴다 (직접 지휘로 넘어가면 남기지 않는다)
  const sumUp = () => {
    const last = S.inbox.find((x) => x.id > firstNews && x.kind === 'game');
    if (!tally.n || !last) return;
    S.result = tally.n === 1
      ? { text: last.title, detail: last.summary, won: last.won, id: last.id }
      : { text: `${tally.n}경기 ${tally.w}승 ${tally.n - tally.w}패`, detail: `마지막 경기: ${last.title}`, id: last.id };
  };
  const stop = () => {
    if (!(S.sim?.command && userPairing(c))) sumUp();
    const go = S.sim?.command;
    S.sim = null;
    if (c.phase === 'draft') S.screen = 'draft';
    else if (c.phase === 'market') S.screen = 'contract';
    else if (go && userPairing(c)) startCommand(S);
    save(S);
    rerender();
  };
  const step = () => {
    if (!S.sim || S.career !== c) return; // 멈춤을 눌렀거나 다른 게임을 열었다
    const t0 = performance.now();
    while (performance.now() - t0 < 40) {
      if (target === 'gameDay' && userPairing(c)) { stop(); return; }
      const offers = c.offers?.length ?? 0, gp = gamesPlayed(c), pb = pauseBefore(c);
      const games = runDay(S);
      S.sim.days++;
      for (const g of games) { const side = g.home === c.userTeamId ? 0 : 1; tally.n++; if (g.box[side].score > g.box[1 - side].score) tally.w++; }
      if (reached(games) || (c.offers?.length ?? 0) > offers || S.report) { stop(); return; } // AI 구단의 트레이드 제안이 왔다, 우리 시리즈가 끝났다
      const why = target === 'day' ? null : pauseReason(c, pb); // 주축 부상, 트레이드 마감 (pause.ts)
      if (why) { S.notice = `건너뛰기를 멈췄습니다 · ${why}`; stop(); return; }
      if (c.goal && gp < OWNER.half && gamesPlayed(c) >= OWNER.half) { stop(); return; } // 구단주의 중간 점검
    }
    rerender();
    setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

// ---------- 입력 ----------

interface Ctx { S: GameState; rerender: () => void }
const playing = (S: GameState): PlayingState => { if (!S.career) throw new Error('진행 중인 게임이 없습니다.'); return S as PlayingState; };
const userTeamOf = (S: GameState) => { const c = playing(S).career; return c.teams[userId(c)]; };

const actions = {
  // 표지
  // 새로 시작: 먼저 세계를 고른다
  newGame({ S }: Ctx) { S.stage = 'worlds'; S.worlds = listWorlds(); S.report = null; },
  title({ S }: Ctx) { S.stage = 'title'; S.editing = null; S.report = null; },
  worlds({ S }: Ctx) { S.stage = 'worlds'; S.worlds = listWorlds(); S.editing = null; },
  // 세계를 열고 구단 고르기로
  pickWorld({ S, rerender }: Ctx, id: string) {
    S.busy = '세계를 여는 중입니다…';
    void openWorldById(id).then((p) => {
      S.busy = null;
      if (!p) { S.report = { title: '세계를 열지 못했습니다', lines: ['저장소에서 이 세계의 팩을 찾지 못했습니다. 파일에서 다시 불러와 주세요.'] }; rerender(); return; }
      S.worldId = id; S.stage = 'new'; S.startSeed = randomSeed();
      rerender();
    });
  },
  // 무작위 세계: 시드 하나로 새 세계를 만든다 (몇 초 걸린다: 화면이 '만드는 중'을 그린 뒤에 만든다)
  makeWorld({ S, rerender }: Ctx) {
    S.busy = '새 세계를 만드는 중입니다… 지난 스무 해의 드래프트를 되짚고 있습니다';
    setTimeout(() => {
      const p = randomWorld();
      void savePack(p).then(() => { S.busy = null; S.worlds = listWorlds(); S.report = { title: `${p.title.kr}를 만들었습니다`, lines: [`구단 ${p.franchises.length}개 · 선수 ${p.rosters.length + (p.freeAgents?.length ?? 0)}명`], good: true }; rerender(); });
    }, 60);
  },
  importWorld({ S, rerender }: Ctx) {
    void pickFile(['json']).then(async (f) => {
      if (!f) return;
      const r = await importPack(f.text);
      S.worlds = listWorlds();
      S.report = r.ok
        ? { title: `${r.pack!.title.kr || r.pack!.title.en}를 불러왔습니다`, lines: r.warnings.length ? r.warnings : [`구단 ${r.pack!.franchises.length}개 · 선수 ${r.pack!.rosters.length}명`], good: true }
        : { title: `${f.name}를 불러오지 못했습니다`, lines: r.errors.slice(0, 12).concat(r.errors.length > 12 ? [`… 그 밖에 ${r.errors.length - 12}곳`] : []) };
      rerender();
    });
  },
  exportWorld({ S, rerender }: Ctx, id: string) {
    void loadPack(id).then((p) => {
      if (!p) return;
      void saveFile(`${p.id}.hoop-world.json`, JSON.stringify(p, null, 1)).then((ok) => { if (!ok) { S.report = { title: '내보내지 못했습니다', lines: [] }; rerender(); } });
    });
  },
  deleteWorld({ S, rerender }: Ctx, id: string) {
    void deletePack(id).then(() => { S.worlds = listWorlds(); rerender(); });
  },
  // 세계 고치기 (편집기): 고친 결과는 새 팩으로 저장한다. 기본 세계를 고치면 새 id를 받는다
  editWorld({ S, rerender }: Ctx, id: string) {
    void loadPack(id).then((p) => { if (!p) return; S.editing = structuredClone(p); S.stage = 'editor'; rerender(); });
  },
  saveWorld({ S, rerender }: Ctx, pack: WorldPack) {
    const p = structuredClone(pack);
    if (p.id === DEFAULT_ID || p.id.startsWith('random-')) {
      // 원래 세계를 고친 새 세계: 이름이 같으면 목록에서 가려지지 않으므로 '고친 판'을 붙인다
      const from = listWorlds().find((w) => w.id === p.id);
      if (from && p.title.kr === from.title) p.title = { ...p.title, kr: `${p.title.kr} (고친 판)` };
      p.id = `custom-${Date.now().toString(36)}`; p.rev = 1; delete p.seed;
    } else p.rev++;
    const r = checkPack(JSON.parse(JSON.stringify(p)));
    if (!r.ok) { S.report = { title: '고친 세계에 잘못된 곳이 있습니다', lines: r.errors.slice(0, 12) }; rerender(); return; }
    void savePack(r.pack!).then((ok) => {
      S.report = ok ? { title: `${p.title.kr || p.title.en}를 저장했습니다`, lines: r.warnings, good: true } : { title: '저장하지 못했습니다', lines: ['저장 공간을 확인해 주세요'] };
      if (ok) { S.stage = 'worlds'; S.editing = null; S.worlds = listWorlds(); }
      rerender();
    });
  },
  dismissReport({ S }: Ctx) { S.report = null; },
  start({ S }: Ctx, teamId: string, firing = true) {
    if (!S.slot) return;
    const c = createNbaCareer({ seed: S.startSeed, userTeamId: teamId, firing }, { managers: { [teamId]: userManager } });
    S.career = c;
    S.screen = 'home'; S.inbox = []; S.messageId = null; S.playerId = null; S.teamId = null; S.sim = null; S.match = null; S.trade = null; S.lastEvent = null; S.result = null;
    removeKey(KEY.match(S.slot)); // 이 칸에 남아 있던 다른 게임의 경기
    deliver(S, [welcome(c), goalNews(c)]);
    save(S);
  },
  // 해임된 뒤: 제안한 구단 가운데 하나를 맡거나(teamId) 감독 생활을 끝낸다(null)
  chooseJob({ S }: Ctx, teamId: string | null) {
    const P = playing(S), c = P.career;
    if (!c.jobs || (teamId && !c.jobs.offers.includes(teamId))) return;
    // 소식은 새 구단의 눈으로 견준다 (오프시즌에 떠나고 들어온 선수)
    const before = snapshot(teamId ? { ...c, userTeamId: teamId } : c);
    const notes: GameNote[] = [];
    takeJob(c, leagueOf(c, notes), teamId);
    if (!teamId) { deliver(S, [farewellNews(c)]); save(S); return; }
    deliver(S, [jobNews(c), ...newsAfter(c, before, notes)]);
    S.trade = null; S.teamId = null; S.playerId = null;
    S.screen = screenFor(c);
    save(S);
  },
  // 실제 역사 구간이 끝나 결산에서 멈춘 게임을 이어서 한다 (건너뛴 오프시즌을 열고, 2027년 드래프트부터 생성 선수)
  continueGame({ S }: Ctx) {
    const P = playing(S), c = P.career;
    if (!c.finished || c.ended) return;
    const before = snapshot(c);
    const notes: GameNote[] = [];
    continueCareer(c, leagueOf(c, notes));
    deliver(S, newsAfter(c, before, notes));
    S.screen = screenFor(c, c.jobs ? 'home' : 'offseason');
    save(S);
  },
  load({ S, rerender }: Ctx, slot: number) {
    stopMatchTimer(S);
    S.match = null;
    S.loading = true;
    void Promise.all([store.read<NbaCareer>(KEY.career(slot)), store.read<News[]>(KEY.inbox(slot))]).then(async ([c, inbox]) => {
      if (!c?.userTeamId) { S.loading = false; S.notice = '저장된 게임을 읽지 못했습니다.'; rerender(); return; }
      upgradeCareer(c); // 옛 판의 세이브를 지금 판으로 (savefile.ts)
      // 세이브가 시작한 세계를 연다 (RELEASE_PLAN 5.3절 '팩과의 짝')
      const ref = packOfCareer(c);
      const p = await openWorldById(ref.id);
      S.loading = false;
      if (!p) {
        S.report = { title: '이 세이브의 세계가 없습니다', lines: [missingPack(c, () => false)!] };
        rerender(); return;
      }
      if (p.rev !== ref.rev) S.notice = `이 세이브를 시작한 뒤 세계 팩이 바뀌었습니다 (판 ${ref.rev} → ${p.rev}). 이미 리그에 있는 선수는 그대로이고, 앞으로의 드래프트만 달라질 수 있습니다.`;
      resumeNbaCareer(c);
      unlockEarned(c); // Steam 밖(휴대폰 세이브 등)에서 이룬 과제도 연다
      S.career = c; S.slot = slot; S.inbox = inbox ?? [];
      S.screen = screenFor(c);
      S.messageId = null; S.playerId = null; S.teamId = null; S.sim = null; S.trade = null; S.lastEvent = null; S.result = null;
      const saved = savedMatchFor(slot, c);
      S.match = saved ? restoreMatch(c, saved) : null; // 치르던 경기가 있으면 경기장에서 이어 한다
      writeJson(KEY.last, slot);
      rerender();
    });
  },
  deleteSlot({ S }: Ctx, slot: number) {
    void store.remove(KEY.career(slot)); void store.remove(KEY.inbox(slot)); removeKey(KEY.match(slot));
    S.slots[slot - 1] = null;
    writeJson(KEY.slots, S.slots);
    if (S.lastSlot === slot) S.lastSlot = lastOf(S.slots, 1);
    S.slot = firstEmpty(S.slots);
  },
  menu({ S }: Ctx) {
    if (S.career) { saveMatch(S); save(S); }
    stopMatchTimer(S);
    S.match = null; // 치르던 경기는 저장해 둔 것으로 남아, 이 칸을 다시 열면 이어 한다
    S.sim = null; S.career = null; S.stage = 'title';
    S.lastSlot = S.slot || S.lastSlot; S.slot = firstEmpty(S.slots);
  },
  dismissNotice({ S }: Ctx) { S.notice = null; },
  dismissResult({ S }: Ctx) { S.result = null; },
  saveNow({ S }: Ctx) { if (S.career) save(S); }, // 앱이 뒤로 갈 때 (Game.tsx)
  // 세이브를 파일로 내보낸다 (다른 기기·플랫폼에서 이어 하기). 기본 세계가 아니면 팩을 함께 담는다
  exportSave({ S, rerender }: Ctx, slot: number) {
    void Promise.all([store.read<NbaCareer>(KEY.career(slot)), store.read<News[]>(KEY.inbox(slot))]).then(async ([c, inbox]) => {
      if (!c) return;
      const ref = packOfCareer(c);
      const pack = ref.id === DEFAULT_ID ? undefined : await loadPack(ref.id);
      const info = S.slots[slot - 1];
      const file = makeSaveFile(c, inbox ?? [], info ? { teamId: info.teamId, season: info.season, team: info.team, when: info.when, world: info.world } : undefined, pack ?? undefined);
      const name = `${BRAND.title.replace(/\s+/g, '-').toLowerCase()}-${slot}-${(info?.team ?? 'save').replace(/\s+/g, '')}-${c.season}.json`;
      const ok = await saveFile(name, JSON.stringify(file));
      if (!ok) { S.report = { title: '세이브를 내보내지 못했습니다', lines: [] }; rerender(); }
    });
  },
  // 파일에서 세이브를 불러와 빈 칸(없으면 slot)에 넣는다
  importSave({ S, rerender }: Ctx, slot?: number) {
    void pickFile(['json']).then(async (f) => {
      if (!f) return;
      const fail = (lines: string[]) => { S.report = { title: `${f.name}를 불러오지 못했습니다`, lines }; rerender(); };
      const read = readSaveFile(f.text);
      if (!read.ok) { fail([read.error]); return; }
      const data = read.file;
      const target = slot ?? firstEmpty(S.slots);
      if (!target) { fail(['빈 세이브 칸이 없습니다. 저장 목록에서 칸을 하나 지운 뒤 불러와 주세요']); return; }
      if (data.packData) {
        const r = await importPack(JSON.stringify(data.packData));
        if (!r.ok) { fail(['세이브에 담긴 세계 팩이 검증을 통과하지 못했습니다', ...r.errors.slice(0, 6)]); return; }
        data.career.pack = { id: r.pack!.id, rev: r.pack!.rev };
      } else if (!(await loadPack(packOfCareer(data.career).id))) {
        fail([missingPack(data.career, () => false)!]); return;
      }
      const c = data.career;
      await openWorldById(packOfCareer(c).id); // 칸의 요약(구단 이름)을 그 세계에서 읽는다
      await store.write(KEY.career(target), c);
      await store.write(KEY.inbox(target), data.inbox ?? []);
      removeKey(KEY.match(target));
      S.slots[target - 1] = slotInfoOf(target, c);
      writeJson(KEY.slots, S.slots);
      S.slot = firstEmpty(S.slots);
      S.report = { title: `${target}번 칸에 불러왔습니다`, lines: [`${S.slots[target - 1]!.team} · ${S.slots[target - 1]!.when}`], good: true };
      rerender();
    });
  },

  // 화면
  screen({ S }: Ctx, key: ScreenKey) { S.screen = key; S.teamId = null; S.playerId = null; S.messageId = null; },
  openPlayer({ S }: Ctx, id: string | null) { S.playerId = id; },
  // 기록실의 한 보기를 연다 (year: 드래프트 보기의 해)
  recordsTab({ S }: Ctx, tab: RecordsTab, year?: number) { S.screen = 'records'; S.playerId = null; S.teamId = null; S.messageId = null; S.recordsTab = tab; if (year != null) S.recordsYear = year; },
  openTeam({ S }: Ctx, id: string | null) { if (id) S.playerId = null; S.teamId = id === playing(S).career.userTeamId ? null : id; if (id === playing(S).career.userTeamId) S.screen = 'squad'; },
  openMessage({ S }: Ctx, id: number | null) {
    S.messageId = id;
    const m = S.inbox.find((x) => x.id === id);
    if (m) m.unread = false;
  },
  readAll({ S }: Ctx) { for (const m of S.inbox) m.unread = false; },
  nameStyle({ S }: Ctx, style: NameStyle) { S.nameStyle = style; writeJson(KEY.names, style); },

  // 시간
  sim({ S, rerender }: Ctx, target: SimTarget) { simulate(playing(S), rerender, target); },
  stopSim({ S }: Ctx) { if (S.sim) { S.sim = null; save(S); } },
  // 다음 우리 경기를 직접 지휘한다: 오늘이면 바로 경기장으로, 아니면 그 경기 날 아침까지 보낸 뒤 들어간다
  command({ S, rerender }: Ctx) {
    const P = playing(S);
    if (S.match || S.sim || P.career.event) return;
    if (userPairing(P.career)) startCommand(P);
    else simulate(P, rerender, 'gameDay', true);
  },

  // 드래프트 방
  // 스카우트에게 맡긴다: 우리 차례를 AI의 눈으로 고른다
  draftAuto({ S }: Ctx) {
    const P = playing(S);
    // 이번 드래프트에 남은 우리 지명을 모두 스카우트가 한다 (한 번에 한 순번씩, 드래프트가 끝나면 멈춘다)
    for (let i = 0; i < 20 && P.career.phase === 'draft' && myPick(P.career); i++) runDay(P);
    if (P.career.phase !== 'draft') S.screen = screenFor(P.career, 'offseason'); // 드래프트가 끝나면 FA 시장이 열린다 (감독의 제안을 기다린다)
    save(S);
  },
  draftPick({ S }: Ctx, prospectId: string | null) {
    const P = playing(S), c = P.career;
    if (!myPick(c)) return;
    const before = snapshot(c);
    const notes: GameNote[] = [];
    draftChoose(c, leagueOf(c, notes), prospectId);
    deliver(S, newsAfter(c, before, notes));
    if (c.phase !== 'draft') S.screen = screenFor(c, 'offseason');
    save(S);
  },

  // 계약·FA (계약 화면)
  // 시즌이 끝나면 계약이 끝나는 우리 선수: 붙잡는다(연수)/놓아준다/프런트에 맡긴다(null)
  resign({ S }: Ctx, id: string, keep: boolean | null, years = 1, share = 1) { if (setResign(playing(S).career, id, keep, years, share)) save(S); },
  // 감독이 먼저 꺼내는 연장 (share: 선수가 부른 연봉의 몇 배를 부르는가). 결과는 선수의 계약(ext)과 이번 시즌에 꺼낸 선수(c.talks)에 남는다
  talkExtension({ S }: Ctx, id: string, share: number, years: number) { if (!('problem' in talkExtension(playing(S).career, id, share, years))) save(S); },
  // 시즌 중의 자유계약 영입과 방출 (계약 화면의 FA 탭)
  signFree({ S }: Ctx, id: string) { if (!signInSeason(playing(S).career, id)) save(S); },
  release({ S }: Ctx, id: string) { if (releasePlayer(playing(S).career, id)) save(S); },
  // FA 시장의 제안 (salary가 null이면 거둔다). 낼 수 없는 제안은 화면이 먼저 막는다 (league.ts marketProblem)
  marketOffer({ S }: Ctx, id: string, salary: number | null, years = 1) { if (!marketOffer(playing(S).career, id, salary, years)) save(S); },
  // 시장을 마친다 (delegate: 프런트에 맡긴다). 오프시즌의 나머지가 지나가 새 시즌이 열린다
  marketClose({ S }: Ctx, delegate = false) {
    const P = playing(S), c = P.career;
    if (c.phase !== 'market') return;
    const before = snapshot(c);
    const notes: GameNote[] = [];
    closeMarket(c, leagueOf(c, notes), delegate);
    deliver(S, newsAfter(c, before, notes));
    save(S);
  },

  // 트레이드
  // 만들고 있는 제안을 고친다 (null: 비운다)
  tradeEdit({ S }: Ctx, offer: TradeOffer | null) { S.trade = offer; },

  // 오늘의 결정 (people.ts): 고른 것을 적용하고 결과를 받은 소식에 남긴다
  eventChoice({ S }: Ctx, choice: number) {
    const P = playing(S), c = P.career;
    if (!c.event) return;
    const r = resolveEvent(c, choice);
    if (r) { deliver(S, [eventNews(r)]); S.lastEvent = r; }
    save(S);
  },
  // 다른 구단·선수 화면에서 트레이드 화면으로: 그 구단을 상대로, 선수가 있으면 받을 것에 넣는다 (같은 상대면 만들던 제안에 더한다)
  tradeWith({ S }: Ctx, team: string, playerId?: string) {
    const cur = S.trade?.partner === team ? S.trade : { partner: team, give: [], get: [], givePicks: [], getPicks: [] };
    S.trade = playerId && !cur.get.includes(playerId) ? { ...cur, get: [...cur.get, playerId] } : cur;
    S.screen = 'trade'; S.playerId = null; S.teamId = null; S.messageId = null;
  },
  // AI 구단이 낸 제안: 받아들이기(그대로 실행. 상대가 그사이 거둬들였으면 상태만 바뀐다), 거절, 트레이드 화면에서 고치기
  acceptOffer(ctx: Ctx, id: number) {
    const o = playing(ctx.S).career.offers?.find((x) => x.id === id && x.status === 'open');
    if (o) { actions.trade(ctx, offerTerms(o)); save(ctx.S); }
  },
  declineOffer({ S }: Ctx, id: number) {
    if (declineOffer(playing(S).career, id)) save(S);
  },
  loadOffer({ S }: Ctx, id: number) {
    const o = playing(S).career.offers?.find((x) => x.id === id);
    if (!o) return;
    S.trade = offerTerms(o);
    S.screen = 'trade'; S.playerId = null; S.teamId = null; S.messageId = null;
  },
  // 상대가 받은 제안을 실행한다 (league.ts makeTrade가 다시 확인한다)
  trade({ S }: Ctx, offer: TradeOffer) {
    const P = playing(S), c = P.career;
    const before = snapshot(c);
    const notes: GameNote[] = [];
    if (!makeTrade(c, leagueOf(c, notes), offer)) return;
    deliver(S, newsAfter(c, before, notes));
    S.trade = { partner: offer.partner, give: [], get: [], givePicks: [], getPicks: [] };
    save(S);
  },

  // 감독
  seriesFocus({ S }: Ctx, focus: 'inside' | 'outside' | null) {
    if (!S.career || S.match || S.sim) return;
    const series = currentSeries(S.career);
    if (!series) return;
    if (focus) series.gameFocus = focus;
    else delete series.gameFocus;
    save(S);
  },
  seriesPlan({ S }: Ctx, choice: Counter | null) {
    if (!S.career) return;
    const series = currentSeries(S.career);
    if (!series || S.match || S.sim) return;
    if (choice) {
      series.counter = choice;
      delete series.holdDefense;
    } else {
      delete series.counter;
      series.holdDefense = true;
    }
    save(S);
  },
  setTactics({ S }: Ctx, patch: Partial<Tactics> | null) {
    const team = userTeamOf(S);
    if (patch) { team.tactics = { ...team.tactics, ...patch }; team.ownTactics = true; } else team.ownTactics = false; // null: 코치에게 맡긴다 (다음 전술 회의부터)
    save(S);
  },
  playerPlan({ S }: Ctx, id: string, patch: Partial<Omit<Plan, 'team'>> | null) {
    const team = userTeamOf(S);
    const p = team.players.find(x => x.id === id);
    if (!p || S.match || S.sim) return;
    if (!patch) delete p.plan;
    else {
      const plan = { ...planOf(p, team.id), ...patch, team: team.id };
      const assigned = team.players.reduce((sum, q) => sum + (target(q === p ? plan : planOf(q, team.id)) ?? 0), 0);
      if (assigned > 240 && ('minutes' in patch || 'duty' in patch) && (target(plan) ?? 0) >= (target(p.plan) ?? 0)) return;
      p.plan = plan;
    }
    save(S);
  },
  setTraining({ S }: Ctx, intensity: TrainingIntensity) { userTeamOf(S).training = intensity; save(S); },
  // 선발 자리(0~4)에 선수를 세운다 (다른 자리의 선발이면 자리를 바꾼다). autoLineup: 코치진에게 맡긴다
  setStarter({ S }: Ctx, slot: number, id: string) { if (setStarter(playing(S).career, slot, id)) save(S); },
  autoLineup({ S }: Ctx) { if (autoLineup(playing(S).career)) save(S); },

  // 경기 중
  play({ S, rerender }: Ctx) {
    const m = liveOf(S);
    if (m.playing || m.game.finished) return;
    m.pause = null;
    m.playing = true;
    if (m.pending) return; // 연출 중인 공격권이 끝나면 이어서 진행한다
    m.timer = setTimeout(() => tick(S, rerender), 0);
  },
  // 일시정지: 연출 중인 공격권은 끝까지 보여 준 뒤 멈춘다
  pause({ S }: Ctx) {
    const m = liveOf(S);
    m.playing = false;
    m.interlude = null;
    if (!m.pending && m.timer) { clearTimeout(m.timer); m.timer = null; }
  },
  // 멈춘 상태에서 공격권 하나만 진행 (자세히 보고 싶을 때)
  step({ S, rerender }: Ctx) {
    const m = liveOf(S);
    if (m.playing || m.pending || m.game.finished) return;
    m.pause = null;
    tick(S, rerender, false);
  },
  dismissEnd({ S }: Ctx) { liveOf(S).endSeen = true; },
  // 경기 시작 전에는 경기 화면을 나갈 수 있다 (날짜는 그대로라 다시 들어오면 된다)
  leaveMatch({ S }: Ctx) {
    const m = S.match;
    if (!m || m.possessions > 0 || m.feed.length) return; // 이미 나갔으면(두 번 누름) 그대로 둔다
    stopMatchTimer(S);
    S.match = null;
    S.screen = 'home';
  },
  // 선수별 개인 지시 (경기 중 바로 적용)
  playerRole({ S }: Ctx, id: string, kind: 'offense' | 'defense', value: string) {
    const m = liveOf(S);
    const me = m.game.view().teams[m.side];
    const roles = { ...(me.tactics.roles ?? {}) };
    const before = roles[id]?.[kind] ?? '';
    if (before === value) return;
    const role = { ...roles[id], [kind]: value || undefined };
    if (!role.offense && !role.defense) delete roles[id];
    else roles[id] = role as PlayerRole;
    m.game.setTactics(m.side, { roles });
    const names = kind === 'offense' ? OFFENSE_ROLE_NAME : DEFENSE_ROLE_NAME;
    const who = [...me.court, ...me.bench].find((p) => p.id === id)?.name ?? '';
    logChange(m, `role:${id}:${kind}`, `개인 지시 · ${who} ${kind === 'offense' ? '공격' : '수비'}`, names[before] ?? '기본', names[value] ?? '기본');
  },
  speed({ S }: Ctx, key: SpeedKey) { S.prefs.speed = key; writeJson(KEY.prefs, S.prefs); },
  toggleAlert({ S }: Ctx, key: AlertKey) { S.prefs.alerts[key] = !S.prefs.alerts[key]; writeJson(KEY.prefs, S.prefs); },
  tiredAt({ S }: Ctx, level: number) {
    if (!TIRED_LEVELS.includes(level)) return;
    S.prefs.tiredAt = level;
    writeJson(KEY.prefs, S.prefs);
  },
  feedMode({ S }: Ctx, mode: FeedMode) { S.prefs.feed = mode; writeJson(KEY.prefs, S.prefs); },
  timeout({ S }: Ctx) {
    const m = liveOf(S);
    if (!m.game.timeout(m.side)) return;
    pushLastLog(m);
    // 작전 타임 동안 경기를 멈춰 전술과 교체를 손볼 시간을 준다
    const text = '작전 타임: 상대의 기세를 끊고 코트 위 선수들이 숨을 돌렸습니다. 전술과 교체를 손본 뒤 계속 진행하세요.';
    addNote(m, m.game.view(), 'info', text, true);
    m.pause = text;
    m.pauseFix = null;
    m.playing = false;
    m.interlude = null;
    if (!m.pending && m.timer) { clearTimeout(m.timer); m.timer = null; }
  },
  // 교체 방식: AI 코치 ↔ 직접. 고른 방식은 다음 경기도 그대로 시작한다
  autosub({ S }: Ctx) {
    const m = liveOf(S);
    const auto = !m.game.view().teams[m.side].auto;
    m.game.setAuto(m.side, auto);
    S.prefs.autoSub = auto;
    writeJson(KEY.prefs, S.prefs);
  },
  // AI 코치에게 맡기고 건너뛴다. scope가 'period'면 이번 쿼터 끝까지만, 'game'이면 경기 끝까지
  skip({ S }: Ctx, scope: 'period' | 'game' = 'game') {
    const m = liveOf(S);
    if (m.game.finished) return;
    stopMatchTimer(S);
    m.pause = null;
    m.selected = null;
    const wasAuto = m.game.view().teams[m.side].auto;
    const period = m.game.view().period;
    m.game.setAuto(m.side, true);
    addNote(m, m.game.view(), 'info', scope === 'game' ? 'AI 코치가 남은 경기를 맡았습니다.' : `AI 코치가 ${periodLabel(period)} 남은 시간을 맡았습니다.`);
    while (!m.game.finished) {
      const r = advanceMatch(m, S.prefs, false);
      if (scope === 'period' && r.periodEnded) break;
    }
    const [h, a] = m.game.view().teams;
    if (m.game.finished) {
      addNote(m, m.game.view(), 'info', `경기 종료 · ${h.name} ${h.score} : ${a.score} ${a.name}`);
    } else {
      if (!wasAuto) m.game.setAuto(m.side, false); // 쿼터만 맡겼으면 교체 방식은 원래대로
      const text = `${periodLabel(period)} 종료 · ${h.name} ${h.score} : ${a.score} ${a.name}. 다시 직접 지휘합니다.`;
      addNote(m, m.game.view(), 'info', text, true);
      m.pause = text;
      m.pauseFix = null;
    }
  },
  pick({ S }: Ctx, where: 'court' | 'bench', id: string) {
    const m = liveOf(S);
    if (m.game.finished) return;
    if (where === 'court') { m.selected = m.selected === id ? null : id; return; }
    if (!m.selected) return;
    const outId = m.selected;
    if (m.game.substitute(m.side, outId, id)) pushLastLog(m);
    // 알림에 걸린 선수를 직접 바꿨으면 그 선수는 해결된 것으로 본다
    if (m.pauseFix?.kind === 'sub' && m.pauseFix.playerIds.includes(outId)) {
      const left = m.pauseFix.playerIds.filter((x) => x !== outId);
      if (left.length) m.pauseFix = { ...m.pauseFix, playerIds: left };
      else {
        m.pauseFix = null;
        if (m.pause) m.pause = '교체를 마쳤습니다. 계속 진행하세요.';
      }
    }
    m.selected = null;
  },
  // 알림 띠의 추천 교체: 고르는 단계 없이 바로 바꾼다. 지친 선수가 여럿이면 [나갈 선수, 들어갈 선수] 짝을 한꺼번에 받는다
  swap({ S }: Ctx, pairs: [string, string][]) {
    const m = liveOf(S);
    if (m.game.finished) return;
    const me = m.game.view().teams[m.side];
    const nameOf = Object.fromEntries([...me.court, ...me.bench].map((p) => [p.id, p.name]));
    const done: string[] = [];
    for (const [outId, inId] of pairs) {
      if (!m.game.substitute(m.side, outId, inId)) continue;
      pushLastLog(m);
      done.push(`${nameOf[outId]} → ${nameOf[inId]}`);
    }
    m.pauseFix = null;
    m.selected = null;
    if (m.pause && done.length) m.pause = `교체 완료: ${done.join(', ')}. 계속 진행하세요.`;
  },
  matchTactic({ S }: Ctx, key: keyof Tactics, value: string) {
    const m = liveOf(S);
    const view = m.game.view();
    const before = view.teams[m.side].tactics;
    const next = { [key]: key === 'pace' ? Number(value) : value || null } as Partial<Tactics>;
    if ((before[key] ?? null) === (next[key] ?? null)) return;
    if (key === 'denyPlayerId') next.denyDefenderId = null; // 대상이 바뀌면 담당을 다시 고른다
    m.game.setTactics(m.side, next);
    // 무엇을 무엇으로 바꿨는지 중계에 남긴다
    const everyone = Object.fromEntries(view.teams.flatMap((t) => [...t.court, ...t.bench]).map((p) => [p.id, p.name]));
    const said = (k: keyof Tactics, x: Tactics[keyof Tactics] | undefined) => {
      if (k === 'focus') return FOCUS_NAME[(x as Tactics['focus']) ?? 'balanced'];
      if (k === 'defense') return DEFENSE_NAME[(x as Tactics['defense']) ?? 'man'];
      if (k === 'pace') return PACE_NAME[String(Math.round((x as number) ?? 0))];
      return x ? everyone[x as string] ?? '?' : k === 'denyDefenderId' ? '같은 자리 선수' : '없음';
    };
    const label = TACTIC_LABEL[key];
    if (label) logChange(m, `tactic:${key}`, `전술 변경 · ${label}`, said(key, before[key]), said(key, next[key]));
  },
  // 경기 결과를 넣어 하루를 보내고 결과 화면을 떠난다. to: 'home'이면 홈으로, 'report'면 받은 소식의 경기 소식으로
  finish({ S }: Ctx, to: 'home' | 'report' = 'report') {
    const m = S.match;
    if (!m || !m.game.finished) return; // 이미 반영했다 (결과 화면의 버튼을 두 번 누른 경우)
    stopMatchTimer(S);
    S.match = null;
    const P = playing(S);
    const before = S.inbox[0]?.id ?? 0;
    runDay(P, { home: m.home, away: m.away, result: m.game.result() });
    const report = S.inbox.find((x) => x.id > before && x.kind === 'game');
    S.playerId = null; S.teamId = null;
    if (P.career.phase === 'draft' || P.career.phase === 'market') S.screen = screenFor(P.career);
    else if (to === 'report' && report) { report.unread = false; S.screen = 'inbox'; S.messageId = report.id; }
    else { S.screen = 'home'; S.messageId = null; }
    save(S);
  },
};

type Actions = typeof actions;
type ActionArgs<K extends keyof Actions> = Actions[K] extends (ctx: Ctx, ...args: infer A) => void ? A : never;
// act('이름', ...인자): 입력을 처리하고 다시 그린다
export type Act = <K extends keyof Actions>(name: K, ...args: ActionArgs<K>) => void;

// 지금 어떤 화면을 보고 있는지. 이 값이 바뀌는 입력은 화면 전환으로 본다
const viewKey = (S: GameState) => [
  S.career ? 'game' : S.stage, S.screen, S.teamId ?? '', S.messageId ?? '',
  S.match ? (S.match.game.finished && !S.match.pending ? 'result' : 'match') : '',
].join('|');
let transitions = 0;

export function useGame(): { S: GameState; act: Act } {
  const [S] = useState(initialState);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => () => stopMatchTimer(S), [S]);
  const act: Act = (name, ...args) => {
    const before = viewKey(S);
    (actions[name] as (ctx: Ctx, ...rest: unknown[]) => void)({ S, rerender }, ...args);
    saveMatch(S);
    // 화면이 바뀌는 입력이면 브라우저의 화면 전환 기능으로 부드럽게 넘긴다 (지원하지 않거나 움직임을 줄이도록 했으면 바로)
    if (viewKey(S) !== before && typeof document.startViewTransition === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const turn = ++transitions;
      try {
        const t = document.startViewTransition(() => { if (turn === transitions) flushSync(rerender); });
        t.ready.catch(() => { /* 연달아 누르면 앞의 전환은 건너뛴다 */ });
      } catch {
        rerender();
      }
      return;
    }
    rerender();
  };
  return { S, act };
}
