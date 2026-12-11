'use client';

import type { ComponentType } from 'react';
import { useGame } from '@/state/useGame';
import type { GameState, PlayingState, ScreenKey } from '@/state/useGame';
import type { ViewProps } from './shared/ui';
import Shell from './layout/Shell';
import StartView from './screens/StartView';
import TitleView from './screens/TitleView';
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
import MatchView from './screens/MatchView';
import TouchTips from './layout/TouchTips';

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
  if (!isPlaying(S)) return <>{S.stage === 'title' ? <TitleView S={S} act={act} /> : <StartView S={S} act={act} />}<TouchTips /></>;
  const Screen = SCREENS[S.screen];
  const team = S.teamId ? S.career.teams[S.teamId] : undefined;
  return (
    <>
      <Shell S={S} act={act}>
        {S.match ? <MatchView S={S} act={act} match={S.match} /> : S.playerId ? <PlayerView S={S} act={act} /> : team ? <TeamView S={S} act={act} team={team} /> : <Screen S={S} act={act} />}
      </Shell>
      <TouchTips />
    </>
  );
}
