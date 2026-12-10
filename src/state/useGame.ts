'use client';

// 화면 상태와 입력 처리 (NBA 판). 게임 로직은 전부 src/game/nba에 있고, 여기서는 커리어를 들고 입력을 전달하기만 한다.
// 리그는 커리어 객체를 제자리에서 고치므로, 상태는 하나의 변경 가능한 객체로 두고 입력을 처리할 때마다 다시 그리도록 알린다.
// 세이브는 IndexedDB에 둔다 (store.ts). 표지가 바로 그릴 수 있게 칸의 요약만 localStorage에 둔다.
import { useReducer, useState } from 'react';
import { flushSync } from 'react-dom';
import { createNbaCareer, draftChoose, playDay, resumeNbaCareer, teamName, userManager } from '@/game/nba/league';
import type { LeagueContext } from '@/game/nba/league';
import { onTheClock } from '@/game/nba/draft';
import type { NbaCareer, TrainingIntensity } from '@/game/nba/types';
import type { Tactics } from '@/game/types';
import { whenOf } from '@/game/nba/calendar';
import { readBlob, readJson, removeBlob, removeKey, writeBlob, writeJson } from './store';
import { newsAfter, snapshot, welcome } from './news';
import type { GameNote, News, NewsDraft } from './news';

const KEY = {
  career: (slot: number) => `career-${slot}`,
  inbox: (slot: number) => `inbox-${slot}`,
  slots: 'nba-manager-slots-v1', // 칸별 요약 (localStorage)
  last: 'nba-manager-slot-v1', // 마지막으로 하던 칸
  portraits: 'nba-manager-portraits-v1', // 선수 이름 -> 사용자가 올린 이미지 (게임을 새로 시작해도 남는다)
  names: 'nba-manager-names-v1', // 이름 표기 (한글/영문)
};
const INBOX_LIMIT = 200;
export const SLOTS = [1, 2, 3];

export interface SlotInfo { slot: number; teamId: string; season: number; team: string; when: string; done: boolean }
export type ScreenKey = 'home' | 'inbox' | 'squad' | 'tactics' | 'schedule' | 'standings' | 'teams' | 'leaders' | 'records' | 'draft';
export type NameStyle = 'kr' | 'en';
// 여러 날을 한꺼번에 보낼 때 어디서 멈추는가. 플레이오프가 열릴 때, 드래프트에서 내 차례일 때, 새 시즌이 열릴 때는 언제나 멈춘다
export type SimTarget = 'day' | 'nextGame' | 'week' | 'regularEnd' | 'playoffsEnd';

export interface GameState {
  career: NbaCareer | null;
  slot: number; // 지금 쓰는 세이브 칸. 표지에서는 새 게임이 들어갈 빈 칸 (없으면 0)
  slots: (SlotInfo | null)[];
  stage: 'title' | 'new'; // 게임 밖에서 보는 화면: 표지 또는 구단 고르기
  lastSlot: number; // 표지의 "이어하기"가 여는 칸 (없으면 0)
  loading: boolean; // 세이브를 읽는 중
  screen: ScreenKey;
  startSeed: number;
  nameStyle: NameStyle;
  inbox: News[]; // 최신이 앞
  messageId: number | null;
  playerId: string | null; // 열어 본 선수 정보 창
  teamId: string | null; // 열어 본 다른 구단
  portraits: Record<string, string>;
  sim: { target: SimTarget; days: number } | null; // 여러 날을 보내는 중
  notice: string | null; // 저장 실패처럼 알려야 할 것
}
export type PlayingState = GameState & { career: NbaCareer };

const randomSeed = () => Math.floor(Math.random() * 90000) + 1;
const userId = (c: NbaCareer) => c.userTeamId!;

// ---------- 저장 ----------

function slotInfoOf(slot: number, c: NbaCareer): SlotInfo {
  const w = whenOf(c);
  return { slot, teamId: userId(c), season: c.season, team: teamName(c, userId(c)), when: `${w.title} · ${w.sub}`, done: !!c.finished };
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
  void writeBlob(KEY.career(S.slot), S.career).then((ok) => { if (!ok) S.notice = '저장하지 못했습니다. 브라우저의 저장 공간을 확인해 주세요.'; });
  void writeBlob(KEY.inbox(S.slot), S.inbox);
}

const initialState = (): GameState => {
  const slots = readSlots();
  const last = readJson<number>(KEY.last, 1);
  return {
    career: null, stage: 'title', loading: false,
    lastSlot: lastOf(slots, SLOTS.includes(last) ? last : 1), slot: firstEmpty(slots), slots,
    screen: 'home', startSeed: randomSeed(),
    nameStyle: readJson<NameStyle>(KEY.names, 'kr') === 'en' ? 'en' : 'kr',
    inbox: [], messageId: null, playerId: null, teamId: null,
    portraits: readJson<Record<string, string>>(KEY.portraits, {}),
    sim: null, notice: null,
  };
};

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
  S.inbox = [...fresh.reverse(), ...S.inbox].slice(0, INBOX_LIMIT);
}

// 하루를 보낸다. 돌려주는 값: 우리 경기
function runDay(S: PlayingState): GameNote[] {
  const c = S.career;
  const before = snapshot(c);
  const notes: GameNote[] = [];
  const ctx = leagueOf(c, notes);
  playDay(c, ctx); // 드래프트에서 우리 차례면 AI의 눈으로 대신 고른다
  deliver(S, newsAfter(c, before, notes));
  return notes;
}

// 내 차례의 드래프트인가
export const myPick = (c: NbaCareer) => c.phase === 'draft' && !!c.draft && onTheClock(c.draft)?.teamId === c.userTeamId;

// 여러 날을 보낸다. 한 번에 40ms 안팎씩 나눠 돌려 화면이 멈추지 않게 하고, 멈출 때가 되면 저장한다
function simulate(S: PlayingState, rerender: () => void, target: SimTarget) {
  if (S.sim || S.career.finished) return;
  const c = S.career;
  const start = { season: c.season, phase: c.phase, user: c.userTeamId };
  S.sim = { target, days: 0 };
  const reached = (games: GameNote[]) => {
    if (c.finished || c.season !== start.season || c.phase === 'draft') return true;
    if (c.phase !== start.phase) return true; // 플레이오프가 열렸다
    if (target === 'day') return true;
    if (target === 'nextGame') return games.length > 0;
    if (target === 'week') return S.sim!.days >= 7;
    return false; // regularEnd·playoffsEnd: 단계가 바뀔 때 멈춘다
  };
  const step = () => {
    if (!S.sim || S.career !== c) return; // 멈춤을 눌렀거나 다른 게임을 열었다
    const t0 = performance.now();
    while (performance.now() - t0 < 40) {
      const games = runDay(S);
      S.sim.days++;
      if (reached(games)) {
        S.sim = null;
        if (c.phase === 'draft') S.screen = 'draft';
        save(S);
        rerender();
        return;
      }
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
  newGame({ S }: Ctx) { S.stage = 'new'; S.startSeed = randomSeed(); },
  title({ S }: Ctx) { S.stage = 'title'; },
  start({ S }: Ctx, teamId: string) {
    if (!S.slot) return;
    const c = createNbaCareer({ seed: S.startSeed, userTeamId: teamId }, { managers: { [teamId]: userManager } });
    S.career = c;
    S.screen = 'home'; S.inbox = []; S.messageId = null; S.playerId = null; S.teamId = null; S.sim = null;
    deliver(S, [welcome(c)]);
    save(S);
  },
  load({ S, rerender }: Ctx, slot: number) {
    S.loading = true;
    void Promise.all([readBlob<NbaCareer>(KEY.career(slot)), readBlob<News[]>(KEY.inbox(slot))]).then(([c, inbox]) => {
      S.loading = false;
      if (!c?.userTeamId) { S.notice = '저장된 게임을 읽지 못했습니다.'; rerender(); return; }
      resumeNbaCareer(c);
      S.career = c; S.slot = slot; S.inbox = inbox ?? [];
      S.screen = myPick(c) || c.phase === 'draft' ? 'draft' : 'home';
      S.messageId = null; S.playerId = null; S.teamId = null; S.sim = null;
      writeJson(KEY.last, slot);
      rerender();
    });
  },
  deleteSlot({ S }: Ctx, slot: number) {
    void removeBlob(KEY.career(slot)); void removeBlob(KEY.inbox(slot));
    S.slots[slot - 1] = null;
    writeJson(KEY.slots, S.slots);
    if (S.lastSlot === slot) S.lastSlot = lastOf(S.slots, 1);
    S.slot = firstEmpty(S.slots);
  },
  menu({ S }: Ctx) {
    if (S.career) save(S);
    S.sim = null; S.career = null; S.stage = 'title';
    S.lastSlot = S.slot || S.lastSlot; S.slot = firstEmpty(S.slots);
  },
  dismissNotice({ S }: Ctx) { S.notice = null; },

  // 화면
  screen({ S }: Ctx, key: ScreenKey) { S.screen = key; S.teamId = null; S.playerId = null; S.messageId = null; },
  openPlayer({ S }: Ctx, id: string | null) { S.playerId = id; },
  openTeam({ S }: Ctx, id: string | null) { if (id) S.playerId = null; S.teamId = id === playing(S).career.userTeamId ? null : id; if (id === playing(S).career.userTeamId) S.screen = 'squad'; },
  openMessage({ S }: Ctx, id: number | null) {
    S.messageId = id;
    const m = S.inbox.find((x) => x.id === id);
    if (m) m.unread = false;
  },
  readAll({ S }: Ctx) { for (const m of S.inbox) m.unread = false; },
  nameStyle({ S }: Ctx, style: NameStyle) { S.nameStyle = style; writeJson(KEY.names, style); },
  setPortrait({ S }: Ctx, name: string, url: string | null) {
    if (url) S.portraits[name] = url; else delete S.portraits[name];
    if (!writeJson(KEY.portraits, S.portraits)) S.notice = '사진을 저장하지 못했습니다. 더 작은 이미지를 써 주세요.';
  },

  // 시간
  sim({ S, rerender }: Ctx, target: SimTarget) { simulate(playing(S), rerender, target); },
  stopSim({ S }: Ctx) { if (S.sim) { S.sim = null; save(S); } },

  // 드래프트 방
  // 스카우트에게 맡긴다: 우리 차례를 AI의 눈으로 고른다
  draftAuto({ S }: Ctx) {
    const P = playing(S);
    // 이번 드래프트에 남은 우리 지명을 모두 스카우트가 한다 (한 번에 한 순번씩, 드래프트가 끝나면 멈춘다)
    for (let i = 0; i < 20 && P.career.phase === 'draft' && myPick(P.career); i++) runDay(P);
    if (P.career.phase !== 'draft') S.screen = 'home';
    save(S);
  },
  draftPick({ S }: Ctx, prospectId: string | null) {
    const P = playing(S), c = P.career;
    if (!myPick(c)) return;
    const before = snapshot(c);
    const notes: GameNote[] = [];
    draftChoose(c, leagueOf(c, notes), prospectId);
    deliver(S, newsAfter(c, before, notes));
    if (c.phase !== 'draft') S.screen = 'home';
    save(S);
  },

  // 감독
  setTactics({ S }: Ctx, patch: Partial<Tactics> | null) {
    const team = userTeamOf(S);
    if (patch) { team.tactics = { ...team.tactics, ...patch }; team.ownTactics = true; } else team.ownTactics = false; // null: 코치에게 맡긴다 (다음 전술 회의부터)
    save(S);
  },
  setTraining({ S }: Ctx, intensity: TrainingIntensity) { userTeamOf(S).training = intensity; save(S); },
};

type Actions = typeof actions;
type ActionArgs<K extends keyof Actions> = Actions[K] extends (ctx: Ctx, ...args: infer A) => void ? A : never;
// act('이름', ...인자): 입력을 처리하고 다시 그린다
export type Act = <K extends keyof Actions>(name: K, ...args: ActionArgs<K>) => void;

// 지금 어떤 화면을 보고 있는지. 이 값이 바뀌는 입력은 화면 전환으로 본다
const viewKey = (S: GameState) => [S.career ? 'game' : S.stage, S.screen, S.teamId ?? '', S.messageId ?? ''].join('|');
let transitions = 0;

export function useGame(): { S: GameState; act: Act } {
  const [S] = useState(initialState);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const act: Act = (name, ...args) => {
    const before = viewKey(S);
    (actions[name] as (ctx: Ctx, ...rest: unknown[]) => void)({ S, rerender }, ...args);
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
