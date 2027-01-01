'use client';

import { Activity, useEffect, useLayoutEffect, useRef, type ComponentType } from 'react';
import { exitApp, holdPortrait, listenBack, measureTextZoom, onPause, platformKind } from '@/platform';
import { installErrorLog } from '@/platform/errors';
import ScreenGuard from './shared/ScreenGuard';
import { useGame } from '@/state/useGame';
import type { GameState, PlayingState, ScreenKey } from '@/state/useGame';
import type { ViewProps } from './shared/ui';
import Shell from './layout/Shell';
import StartView from './screens/StartView';
import TitleView from './screens/TitleView';
import WorldsView from './screens/WorldsView';
import EditorView from './screens/EditorView';
import HomeView from './screens/HomeView';
import InboxView from './screens/InboxView';
import SquadView from './screens/SquadView';
import TacticsView from './screens/TacticsView';
import ScheduleView from './screens/ScheduleView';
import StandingsView from './screens/StandingsView';
import DraftView from './screens/DraftView';
import TeamsView, { TeamView } from './screens/TeamsView';
import LeadersView from './screens/LeadersView';
import RecordsView from './screens/RecordsView';
import OffseasonView from './screens/OffseasonView';
import TradeView from './screens/TradeView';
import ContractView from './screens/ContractView';
import PlayerView from './screens/PlayerView';
import MatchView, { leaveLiveMatch } from './screens/MatchView';
import TouchTips from './layout/TouchTips';
import { askConfirm, ConfirmHost } from './shared/confirm';

const SCREENS: Record<ScreenKey, ComponentType<ViewProps>> = {
  home: HomeView,
  inbox: InboxView,
  squad: SquadView,
  tactics: TacticsView,
  schedule: ScheduleView,
  standings: StandingsView,
  draft: DraftView,
  offseason: OffseasonView,
  trade: TradeView,
  contract: ContractView,
  teams: TeamsView,
  leaders: LeadersView,
  records: RecordsView,
};

const isPlaying = (S: GameState): S is PlayingState => S.career !== null;

export default function Game() {
  const { S, act } = useGame();
  useLayoutEffect(measureTextZoom, []); // 첫 화면을 그리기 전에
  const inMatch = Boolean(S.match);
  useEffect(() => holdPortrait(!inMatch), [inMatch]); // 휴대폰 앱: 경기 화면만 눕혀 볼 수 있다
  // Android의 뒤로 가기 버튼: 열린 창은 Esc처럼 닫고(platform listenBack), 아무 창도 없으면 한 화면 위로 올라간다. 표지에서는 끝낼지 묻는다
  const latest = useRef({ S, act });
  latest.current = { S, act };
  useEffect(() => {
    installErrorLog();
    let off = () => {};
    void listenBack(() => {
      const { S, act } = latest.current;
      if (!S.career) {
        if (S.stage === 'title') void askConfirm('게임을 끝낼까요?', { ok: '끝내기' }).then((yes) => { if (yes) void exitApp(); });
        else act(S.stage === 'editor' || S.stage === 'new' ? 'worlds' : 'title');
        return;
      }
      if (S.match) { leaveLiveMatch(S as PlayingState, act); return; } // 경기 안의 창은 경기 화면이 Esc로 먼저 닫는다
      if (S.playerId || S.teamId || S.messageId) act('screen', S.screen);
      else if (S.screen !== 'home') act('screen', 'home');
      else void askConfirm('표지로 나갈까요?', { detail: '게임은 저장됩니다.', ok: '표지로' }).then((yes) => { if (yes) latest.current.act('menu'); });
    }).then((f) => { off = f; });
    // 앱이 뒤로 가면(다른 앱, 화면 꺼짐) 진행 중인 게임을 바로 저장한다. 보고 있지 않은 동안 경기가 흘러가지 않게 경기도 멈춘다
    // (Steam은 다른 창에 가려지기만 해도 숨은 것으로 치므로 멈추지 않는다)
    let offPause = () => {};
    void onPause(() => {
      const { S, act } = latest.current;
      if (!S.career) return;
      if (S.match?.playing && platformKind() !== 'electron') act('pause');
      act('saveNow');
    }).then((f) => { offPause = f; });
    return () => { off(); offPause(); };
  }, []);
  if (!isPlaying(S)) {
    const Stage = { title: TitleView, worlds: WorldsView, new: StartView, editor: EditorView }[S.stage];
    return <><Stage S={S} act={act} /><TouchTips /><ConfirmHost /></>;
  }
  const Screen = SCREENS[S.screen];
  const team = S.teamId ? S.career.teams[S.teamId] : undefined;
  return (
    <>
      <Shell S={S} act={act}>
        <ScreenGuard resetKey={`${S.screen}|${S.playerId ?? ''}|${S.teamId ?? ''}|${S.match ? 'm' : ''}`} onHome={() => act('screen', 'home')}>
          {/* 구단이나 선수를 열면 그 아래의 화면은 지우지 않고 감춰 둔다: 닫으면 고른 탭·정렬·거르기가 그대로다 */}
          {S.match ? <MatchView S={S} act={act} match={S.match} /> : (
            <>
              <Activity mode={S.playerId || team ? 'hidden' : 'visible'}><Screen key={S.screen} S={S} act={act} /></Activity>
              {team && <Activity mode={S.playerId ? 'hidden' : 'visible'}><TeamView key={team.id} S={S} act={act} team={team} /></Activity>}
              {S.playerId && <PlayerView S={S} act={act} />}
            </>
          )}
        </ScreenGuard>
      </Shell>
      <TouchTips />
      <ConfirmHost />
    </>
  );
}
