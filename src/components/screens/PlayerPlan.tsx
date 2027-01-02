import { useState } from 'react';
import type { ViewProps } from '../shared/ui';
import { Panel, POS, RATING_SHORT, OFFENSE_ROLE, DEFENSE_ROLE } from '../shared/ui';
import { nameOf } from '../shared/nba';
import { startersOf } from '@/game/nba/league';
import { DRILLS, DUTIES, MINUTES, SCHEMES, planOf, roleFit, target } from '@/game/nba/plans';
import type { Plan } from '@/game/nba/plans';
import type { NbaPlayer } from '@/game/nba/types';

const skill = (k: string) => k === 'blk' ? '블록' : RATING_SHORT[k as keyof typeof RATING_SHORT] ?? k;

export function PlayerPlan({ S, act, p }: ViewProps & { p: NbaPlayer }) {
  const c = S.career;
  const team = c.teams[c.userTeamId!];
  const plan = planOf(p, team.id);
  const set = (patch: Partial<Omit<Plan, 'team'>> | null) => act('playerPlan', p.id, patch);
  const role = plan?.scheme;
  const drill = plan?.drill;
  const goal = target(plan);
  const others = team.players.reduce((sum, q) => sum + (p === q ? 0 : target(planOf(q, team.id)) ?? 0), 0);
  const pr = p.minutesPromise?.team === team.id ? p.minutesPromise : null;
  const last = p.lastProgress;
  const fit = (key: keyof typeof SCHEMES) => roleFit(p, key);
  const ranked = (Object.keys(SCHEMES) as (keyof typeof SCHEMES)[]).sort((a,b) => fit(b) - fit(a));
  return (
    <Panel title="기용과 육성" className="plan-panel" action={plan && <button disabled={!!S.sim} className="btn small ghost" onClick={() => set(null)}>코치에게 맡기기</button>}>
      <fieldset disabled={!!S.sim} className="player-plan">
        {pr && <p className="plan-alert">{pr.fulfilled == null ? '출전 약속 진행 중' : pr.fulfilled ? '약속 이행' : '약속 불이행'} · {pr.games}/5경기 · {Math.floor(pr.seconds / 60)}/60분</p>}
        <label>기용
          <select value={plan?.duty ?? ''} onChange={e => set({ duty: e.target.value as Plan['duty'] || undefined, minutes: undefined })}>
            <option value="">코치 위임</option>
            {Object.entries(DUTIES).map(([key,label]) => <option key={key} value={key} disabled={others + MINUTES[key as keyof typeof MINUTES] > 240}>{label} · {MINUTES[key as keyof typeof MINUTES]}분</option>)}
          </select>
        </label>
        {goal != null && <>
          <label>목표 시간
            <span className="minute-control">
              <button type="button" aria-label="1분 줄이기" disabled={goal <= 1} onClick={() => set({ minutes: goal - 1 })}>−</button>
              <b>{goal}분</b>
              <button type="button" aria-label="1분 늘리기" disabled={goal >= 48 || others + goal >= 240} onClick={() => set({ minutes: goal + 1 })}>+</button>
            </span>
          </label>
          <p className="hint">시즌 평균 {p.stats.gp ? (p.stats.sec / 60 / p.stats.gp).toFixed(1) + '분' : '기록 없음'} · 체력 {p.ratings.end}</p>
          <p className={others + goal > 240 ? 'plan-alert' : 'hint'}>{others + goal > 240 ? '팀 목표 합계가 240분을 넘습니다. 시간을 줄여 주세요.' : '자동 교체 기준입니다. 파울·체력·점수 차에 따라 달라집니다. 선발은 전술에서 정합니다.'}</p>
        </>}
        <label>전술 역할
          <select value={role ?? ''} onChange={e => set({ scheme: e.target.value as Plan['scheme'] || undefined })}>
            <option value="">선수 성향대로</option>
            {ranked.map(k => <option key={k} value={k}>{SCHEMES[k].label} · {fit(k)}</option>)}
          </select>
        </label>
        <p className="hint">{role ? SCHEMES[role].hint : '추천 역할 · ' + SCHEMES[ranked[0]].label} {role && <span>적합도 {fit(role)} · {SCHEMES[role].skills.map(skill).join(' / ')}</span>}</p>
        <label>개인 훈련
          <select value={drill ?? ''} onChange={e => set({ drill: e.target.value as Plan['drill'] || undefined })}>
            <option value="">균형 성장</option>
            {Object.entries(DRILLS).map(([k,[label]]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        {drill && <p className="hint">{DRILLS[drill].slice(1).map(skill).join(' · ')} 집중 {p.practice?.[drill] ?? 0}일. 시즌 결산 때 반영됩니다. 실전 훈련 효과는 시즌 1,600분까지 커집니다.</p>}
        <details>
          <summary>세부 지시{(plan?.offense || plan?.defense) && ' · 설정됨'}</summary>
          {(['offense', 'defense'] as const).map(k => (
            <label key={k}>{k === 'offense' ? '공격' : '수비'}
              <select value={plan?.[k] ?? ''} onChange={e => set({ [k]: e.target.value || undefined })}>
                <option value="">역할에 맞춤</option><option value="default">기본</option>
                {(k === 'offense' ? OFFENSE_ROLE : DEFENSE_ROLE).map(([v,label]) => <option key={v} value={v}>{label}</option>)}
              </select>
            </label>
          ))}
          <p className="hint">여기서 정한 지시는 매 경기 적용됩니다. 경기 중 변경은 그 경기에서만 유지됩니다.</p>
        </details>
        {last && <details><summary>{last.season} 시즌 성장 · 종합 {last.before} → {last.after}</summary>
          <p className="hint">{last.detail.map(({ key, delta }) => skill(key) + ' ' + (delta > 0 ? '+' : '') + delta).join(' · ') || '능력치 변화 없음'}</p>
        </details>}
      </fieldset>
    </Panel>
  );
}

export function Rotation({ S, act }: ViewProps) {
  const c = S.career;
  const team = c.teams[c.userTeamId!];
  const starters = startersOf(c, team);
  const players = [...starters, ...team.players.filter(p => !starters.includes(p))];
  const [selected, select] = useState('');
  const chosen = players.find(p => p.id === selected);
  const assigned = players.reduce((s,p) => s + (target(planOf(p, team.id)) ?? 0), 0);
  const has = (role: Plan['scheme']) => starters.some(p => planOf(p, team.id)?.scheme === role);
  const pairs = [has('handler') && has('roller') && '픽앤롤', has('handler') && has('popper') && '픽앤팝', has('hub') && has('cutter') && '하이포스트 컷'].filter(Boolean);
  return chosen ? <>
    <button className="btn ghost" onClick={() => select('')}>목록으로 · {nameOf(chosen, S.nameStyle)}</button>
    <PlayerPlan key={selected} S={S} act={act} p={chosen} />
  </> : <Panel title="로테이션" action={<b className={assigned > 240 ? 'bad' : 'muted'}>{assigned} / 240분 지정</b>}>
    <p className="hint">{assigned > 240 ? '목표 시간을 줄여 주세요.' : '원하는 선수만 지정하세요. 나머지 시간은 코치가 배분합니다.'}</p>
    {pairs.length > 0 && <p className="good">선발 조합 · {pairs.join(' · ')}</p>}
    <div className="rotation-list">
      {players.map((p,i) => {
        const plan = planOf(p, team.id);
        const goal = target(plan);
        return <button key={p.id} onClick={() => { select(p.id); window.scrollTo(0, 0); }}>
          <span>{i < starters.length ? POS[i+1] : POS[p.pos]}</span>
          <span><b>{nameOf(p,S.nameStyle)}</b><small>{p.injuredDays ? '부상' : i < starters.length ? '선발' : '벤치'} · {plan?.scheme ? SCHEMES[plan.scheme].label : plan?.duty ? DUTIES[plan.duty] : '기본'}{plan?.drill && ' · ' + DRILLS[plan.drill][0]}</small></span>
          <span>{goal == null ? '자동' : goal + '분'}
            {goal != null && p.stats.gp > 0 && <small>평균 {(p.stats.sec / 60 / p.stats.gp).toFixed(1)}</small>}
          </span>
        </button>;
      })}
    </div>
  </Panel>;
}
