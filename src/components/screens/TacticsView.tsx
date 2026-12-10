// 전술·훈련: 공격 중심·수비 방식·공격 템포와 훈련 강도. 전술은 직접 정하거나 코치진에게 맡긴다 (코치진은 20일마다 주전 구성에 맞춰 다시 짠다)
import { seasonRules } from '@/game/nba/rules';
import { lineupBall } from '@/game/nba/ball';
import { BALL_STATE_TEXT } from '@/game/nba/ball';
import { ovrOf } from '@/game/nba/player';
import type { TrainingIntensity } from '@/game/nba/types';
import type { Defense } from '@/game/types';
import { DEFENSE, DEFENSE_BRIEF, FOCUS, FOCUS_BRIEF, PACE, PACE_BRIEF, PageTitle, Panel, Seg } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';

const TRAINING: Record<TrainingIntensity, string> = { light: '가볍게', normal: '보통', hard: '강하게' };
const TRAINING_BRIEF: Record<TrainingIntensity, string> = {
  light: '선수가 천천히 크지만 덜 다칩니다. 노장이 많은 구단에 맞습니다.',
  normal: '보통으로 크고 보통으로 다칩니다.',
  hard: '선수가 1.15배 빨리 크고, 부상은 1.2배 잦습니다. 젊은 선수를 키울 때 씁니다.',
};

export default function TacticsView({ S, act }: ViewProps) {
  const c = S.career;
  const team = c.teams[c.userTeamId!];
  const rules = seasonRules(c.season);
  const t = team.tactics;
  // 지역방어는 2001-02 시즌부터 허용된다
  const defenses = Object.fromEntries(Object.entries(DEFENSE).filter(([k]) => k !== 'zone' || rules.zone)) as Record<Defense, string>;
  const set = (patch: Record<string, unknown>) => act('setTactics', patch);
  const five = [...team.players].filter((p) => !p.injuredDays).sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 5);
  const ball = five.length === 5 ? lineupBall(five) : null;
  return (
    <div className="page">
      <PageTitle title="전술·훈련" sub={team.ownTactics ? '감독이 정한 전술로 뜁니다' : '코치진이 주전 구성에 맞춰 전술을 짭니다 (20일마다)'}>
        {team.ownTactics
          ? <button className="btn small" onClick={() => act('setTactics', null)}>코치진에게 맡기기</button>
          : <span className="pill">코치진에게 맡김</span>}
      </PageTitle>
      <div className="split">
        <div className="stack">
          <Panel title="팀 전술">
            <div className="tac-rows">
              <div className="tac-row"><span className="hint">공격</span><Seg label="공격 중심" options={FOCUS} titles={FOCUS_BRIEF} value={t.focus ?? 'balanced'} onChange={(v) => set({ focus: v })} /></div>
              <p className="tac-brief">{FOCUS_BRIEF[t.focus ?? 'balanced']}</p>
              <div className="tac-row"><span className="hint">수비</span><Seg label="수비 방식" options={defenses} titles={DEFENSE_BRIEF} value={t.defense ?? 'man'} onChange={(v) => set({ defense: v })} /></div>
              <p className="tac-brief">{DEFENSE_BRIEF[t.defense ?? 'man']}</p>
              <div className="tac-row"><span className="hint tac-pace">공격 템포</span><Seg label="공격 템포" options={PACE} titles={PACE_BRIEF} value={Math.round(t.pace ?? 0)} onChange={(v) => set({ pace: Number(v) })} /></div>
              <p className="tac-brief">{PACE_BRIEF[String(Math.round(t.pace ?? 0))]}</p>
            </div>
            {!rules.zone && <p className="hint">지역방어는 2001-02 시즌부터 쓸 수 있습니다 (그 전에는 규칙으로 금지).</p>}
            <p className="hint">전술을 하나라도 바꾸면 그 뒤로는 감독이 정한 전술로 뜁니다. 다시 맡기면 다음 전술 회의(20일마다)부터 코치진이 짭니다.</p>
          </Panel>
          {ball && (
            <Panel title="주전 다섯의 공 쓰임">
              <p>{BALL_STATE_TEXT[ball.state]}</p>
              <p className="hint">종합 상위 다섯 명(부상 제외) 기준입니다. 공을 오래 가져야 하는 선수가 한 코트에 많으면 서로의 장점이 줄어듭니다.</p>
            </Panel>
          )}
        </div>
        <div className="stack">
          <Panel title="훈련 강도">
            <Seg label="훈련 강도" options={TRAINING} value={team.training} onChange={(v) => act('setTraining', v as TrainingIntensity)} />
            <p className="tac-brief">{TRAINING_BRIEF[team.training]}</p>
            <p className="hint">능력치는 시즌이 끝날 때 나이·출전 시간·훈련 강도·코치진에 따라 한꺼번에 오르내립니다. 경기가 없는 날에는 강도가 낮을수록 컨디션이 더 돌아옵니다.</p>
          </Panel>
          <Panel title="코치진">
            <p>선수 육성 배율 <b>{team.staff.toFixed(2)}</b> <span className="muted">(1이 보통. 구단 수준이 높을수록 좋은 코치가 옵니다)</span></p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
