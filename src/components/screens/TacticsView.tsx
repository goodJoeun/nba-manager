import { Chemistry } from './StaffNotes';
// 전술·훈련: 선발(감독이 정하거나 코치진에게 맡긴다)과 그 다섯의 공 쓰임, 공격 중심·수비 방식·공격 템포와 훈련 강도.
// 전술은 직접 정하거나 코치진에게 맡긴다 (코치진은 20일마다 주전 구성에 맞춰 다시 짠다)
import { useState } from 'react';
import { seasonRules } from '@/game/nba/rules';
import { BALL, BALL_STATE_SHORT, BALL_STATE_TEXT, BALL_TYPE_INFO, BALL_TYPE_LABEL, ballInfo, ballLabel, ballType, lineupBall, OFF_BALL_INFO, type BallState } from '@/game/nba/ball';
import { startersOf } from '@/game/nba/league';
import { ovrOf } from '@/game/nba/player';
import { outLabel } from '@/game/nba/people';
import type { NbaPlayer, TrainingIntensity } from '@/game/nba/types';
import type { Defense } from '@/game/types';
import Court from '@/components/court/Court';
import { Attr, DEFENSE, DEFENSE_BRIEF, FOCUS, FOCUS_BRIEF, PACE, PACE_BRIEF, PageTitle, Panel, POS, PosBadge, pressable, Seg } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import { nameOf } from '@/components/shared/nba';

const TRAINING: Record<TrainingIntensity, string> = { light: '가볍게', normal: '보통', hard: '강하게' };
const TRAINING_BRIEF: Record<TrainingIntensity, string> = {
  light: '선수가 천천히 크지만 덜 다칩니다. 노장이 많은 구단에 맞습니다.',
  normal: '보통으로 크고 보통으로 다칩니다.',
  hard: '선수가 1.15배 빨리 크고, 부상은 1.2배 잦습니다. 젊은 선수를 키울 때 씁니다.',
};
import { Rotation } from './PlayerPlan';
const PANES = { lineup: '선발', rotation: '기용', plan: '전술·훈련' };
const STATES: BallState[] = ['lack', 'ok', 'tight', 'crowded'];
const STATE_ADVICE: Record<BallState, string> = {
  lack: '공을 쥐고 공격을 이끌 선수(주도형·양립형)가 선발에 한두 명 있으면 좋습니다.',
  ok: '공을 쥘 선수와 받아 넣을 선수가 고르게 섞여 있습니다.',
  tight: '공을 쥐려는 선수가 셋이면 저마다 슛이 줄어듭니다. 오프볼 가치가 높은 선수라면 덜 깎입니다.',
  crowded: '공을 쥐려는 선수가 한 코트에 너무 많아 서로의 장점이 크게 줄어듭니다. 한 명을 벤치로 돌리거나 간결형·오프볼형과 바꿔 보세요.',
};

export default function TacticsView({ S, act }: ViewProps) {
  const [pane, setPane] = useState<keyof typeof PANES>('lineup');
  const c = S.career;
  const team = c.teams[c.userTeamId!];
  return (
    <div className="page">
      <PageTitle title="전술·훈련" sub={pane === 'rotation' ? '출전 시간 · 전술 역할 · 개인 훈련' : pane === 'lineup'
        ? (team.lineup ? '감독이 정한 선발로 뜁니다' : '코치진이 경기마다 종합과 포지션으로 선발을 정합니다')
        : (team.ownTactics ? '감독이 정한 전술로 뜁니다' : '코치진이 주전 구성에 맞춰 전술을 짭니다 (20일마다)')}>
        <Seg label="화면" options={PANES} value={pane} onChange={(v) => setPane(v as keyof typeof PANES)} />
      </PageTitle>
      {pane === 'rotation' ? <Rotation S={S} act={act} /> : pane === 'lineup' ? <Lineup S={S} act={act} /> : <Plan S={S} act={act} />}
    </div>
  );
}

// 선발: 코트의 선발을 누른 뒤 벤치 선수(교체)나 다른 선발(자리 바꿈)을 누른다
function Lineup({ S, act }: ViewProps) {
  const c = S.career;
  const team = c.teams[c.userTeamId!];
  const [picked, setPicked] = useState<string | null>(null);
  const starters = startersOf(c, team);
  const bench = team.players.filter((p) => !starters.includes(p)).sort((a, b) => (a.injuredDays ? 1 : 0) - (b.injuredDays ? 1 : 0) || ovrOf(b) - ovrOf(a));
  const slot = starters.findIndex((p) => p.id === picked);
  const pickedPlayer = slot >= 0 ? starters[slot] : null;
  const manual = !!team.lineup;
  const ball = starters.length === 5 ? lineupBall(starters) : null;
  const name = (p: NbaPlayer) => nameOf(p, S.nameStyle);
  const note = (p: NbaPlayer, i: number) => (p.pos === i + 1 ? `종합 ${ovrOf(p)} · ${BALL_TYPE_LABEL[ballType(p)]}` : `${BALL_TYPE_LABEL[ballType(p)]} · 본래 ${POS[p.pos]}`);
  const pickStarter = (id: string) => {
    if (pickedPlayer && id !== pickedPlayer.id) { act('setStarter', slot, id); setPicked(null); }
    else setPicked(pickedPlayer ? null : id);
  };
  const pickBench = (p: NbaPlayer) => {
    if (!pickedPlayer) { act('openPlayer', p.id); return; }
    if (p.injuredDays) return;
    act('setStarter', slot, p.id);
    setPicked(null);
  };
  return (
    <div className="split">
      <div className="stack">
        <Panel
          title="선발"
          action={manual
            ? <button className="btn small" onClick={() => { act('autoLineup'); setPicked(null); }}>코치진에게 맡기기</button>
            : <span className="pill">코치진에게 맡김</span>}
        >
          <Court
            players={starters.map((p, i) => ({ id: p.id, name: name(p), energy: p.condition, selected: p.id === picked, note: note(p, i), out: p.injuredDays > 0 }))}
            onPick={pickStarter}
          />
          {pickedPlayer ? (
            <p className="hint">
              <b>{POS[slot + 1]} {name(pickedPlayer)}</b> 선택됨 · 벤치 선수를 누르면 교체하고, 다른 선발을 누르면 자리를 바꿉니다.{' '}
              <button className="btn small" onClick={() => act('openPlayer', pickedPlayer.id)}>선수 정보</button>{' '}
              <button className="btn small" onClick={() => setPicked(null)}>선택 해제</button>
            </p>
          ) : (
            <p className="hint">
              선발을 누른 뒤 벤치 선수를 누르면 교체합니다. 고리는 컨디션입니다.
              {manual ? ' 정한 선발은 계속 유지되고, 다치거나 쉬는 선수의 자리만 그 경기에 코치진이 채웁니다.' : ' 한 자리라도 바꾸면 그 뒤로는 감독이 정한 선발로 뜁니다.'}
            </p>
          )}
        </Panel>
        {ball && (
          <Panel title="주전 다섯의 공 쓰임">
            <Chemistry team={team} starters={starters} style={S.nameStyle} />
            <div className="ball-scale" role="img" aria-label={`공 쓰임: ${BALL_STATE_SHORT[ball.state]}`}>
              {STATES.map((s) => <span key={s} className={s === ball.state ? `on ${s}` : ''}>{BALL_STATE_SHORT[s]}</span>)}
            </div>
            <p className="ball-state"><b>{BALL_STATE_TEXT[ball.state]}.</b> {STATE_ADVICE[ball.state]}</p>
            <ul className="lines ball-five">
              {starters.map((p, i) => (
                <li key={p.id} title={ballInfo(p)}>
                  <span><PosBadge pos={i + 1} /> {name(p)}</span>
                  <span className="muted">{ballLabel(p)}</span>
                </li>
              ))}
            </ul>
            <p className="hint">공을 오래 쥐어야 제 기량이 나오는 선수(독점형·주도형)가 한 코트에 셋이면 저마다 덜 쏘아 합이 줄어듭니다. 오프볼 가치가 높은 선수는 공 없이도 기량이 남아 함께 서도 덜 깎입니다.</p>
            <details className="ball-legend">
              <summary>유형의 뜻</summary>
              <dl>
                {BALL.types.map(([k]) => <div key={k}><dt>{BALL_TYPE_LABEL[k]}</dt><dd>{BALL_TYPE_INFO[k]}</dd></div>)}
                {[2, 1, 0].map((g) => <div key={g}><dt>오프볼 {'하중상'[g]}</dt><dd>{OFF_BALL_INFO[g]}.</dd></div>)}
              </dl>
            </details>
          </Panel>
        )}
      </div>
      <div className="stack">
        <Panel title="벤치" flush>
          {bench.map((p) => (
            <div
              key={p.id}
              className={`bench-row lineup-bench ${p.injuredDays ? 'off' : ''}`}
              aria-disabled={p.injuredDays && pickedPlayer ? true : undefined}
              aria-label={`${name(p)} 종합 ${ovrOf(p)} ${BALL_TYPE_LABEL[ballType(p)]}`}
              {...pressable(() => pickBench(p))}
            >
              <PosBadge pos={p.pos} />
              <span className="nm">{name(p)}</span>
              <span className="faint" title={ballInfo(p)}>{BALL_TYPE_LABEL[ballType(p)]}</span>
              <Attr v={ovrOf(p)} />
              <span className="faint">{p.injuredDays ? outLabel(p) : ''}</span>
            </div>
          ))}
          <div className="sub-hint">{pickedPlayer ? '바꿔 넣을 벤치 선수를 누르세요. 다친 선수는 세울 수 없습니다.' : '벤치 선수를 누르면 선수 정보를 봅니다.'}</div>
        </Panel>
      </div>
    </div>
  );
}

function Plan({ S, act }: ViewProps) {
  const c = S.career;
  const team = c.teams[c.userTeamId!];
  const rules = seasonRules(c.season);
  const t = team.tactics;
  // 지역방어는 2001-02 시즌부터 허용된다
  const defenses = Object.fromEntries(Object.entries(DEFENSE).filter(([k]) => k !== 'zone' || rules.zone)) as Record<Defense, string>;
  const set = (patch: Record<string, unknown>) => act('setTactics', patch);
  return (
    <div className="split">
      <div className="stack">
        <Panel
          title="팀 전술"
          action={team.ownTactics
            ? <button className="btn small" onClick={() => act('setTactics', null)}>코치진에게 맡기기</button>
            : <span className="pill">코치진에게 맡김</span>}
        >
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
  );
}
