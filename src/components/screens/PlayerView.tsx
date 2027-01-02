import { GrowthHistory } from './StaffNotes';
// 선수 상세: 사진·능력치·계약·이번 시즌과 커리어 기록·수상. 우리 선수든 다른 구단·자유계약 선수든 같은 화면이다
import { PlayerPlan } from './PlayerPlan';
import { useEffect, useRef } from 'react';
import { teamName, tradeOpen } from '@/game/nba/league';
import { ovrOf, rebounds } from '@/game/nba/player';
import { moraleLabel, moraleOf, moraleTone, outLabel, TRAITS, traitOf } from '@/game/nba/people';
import { BALL_TYPE_INFO, BALL_TYPE_LABEL, ballInfo, ballLabel, ballType, offBallGrade, OFF_BALL_INFO } from '@/game/nba/ball';
import { upside } from '@/game/nba/contracts';
import { seasonLabel } from '@/game/nba/calendar';
import type { NbaCareer, NbaPlayer, StatTotals } from '@/game/nba/types';
import { ATTR_GROUPS, Attr, CondBar, Icon, PageTitle, Panel, PosBadge, POS_NAME, RATING_SHORT, usePhone } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import Portrait from '@/components/shared/Portrait';
import { Crest } from '@/components/shared/crest';
import { avg, money, mpg, nameOf, pctOf, rpg } from '@/components/shared/nba';

// 어디에 있는 선수인가: 구단 로스터, 해외(지명 뒤 합류 전), 자유계약
export function findPlayer(c: NbaCareer, id: string): { p: NbaPlayer; teamId: string | null; abroad?: boolean } | null {
  for (const t of Object.values(c.teams)) {
    const p = t.players.find((x) => x.id === id);
    if (p) return { p, teamId: t.id };
    const s = t.stash.find((x) => x.id === id);
    if (s) return { p: s, teamId: t.id, abroad: true };
  }
  const f = c.freeAgents.find((x) => x.id === id);
  return f ? { p: f, teamId: null } : null;
}

const line = (s: StatTotals) => (s.gp ? `${avg(s, 'pts')}점 ${rpg(s)}리바운드 ${avg(s, 'ast')}어시스트` : '기록 없음');

export default function PlayerView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { window.scrollTo(0, 0); }, [S.playerId]);
  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      act('openPlayer', null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act]);
  const found = findPlayer(c, S.playerId!);
  const retired = found ? null : c.retired.find((r) => r.id === S.playerId);
  if (!found) {
    return (
      <div className="page">
        <button ref={back} className="btn small ghost" onClick={() => act('openPlayer', null)}><Icon name="back" />돌아가기</button>
        {retired ? (
          <>
            <PageTitle title={nameOf(retired, S.nameStyle)} sub={`은퇴 · ${retired.from}~${retired.to} · ${retired.teams.map((t) => teamName(c, t)).join(' → ')}`} />
            <GrowthHistory history={c.history} id={retired.id} />
            <Panel title="커리어">
              <ul className="lines">
                <li><span className="muted">경기</span><b>{retired.gp}</b></li>
                <li><span className="muted">평균</span><span>{retired.gp ? `${(retired.pts / retired.gp).toFixed(1)}점 ${(retired.reb / retired.gp).toFixed(1)}리바운드 ${(retired.ast / retired.gp).toFixed(1)}어시스트` : '-'}</span></li>
                <li><span className="muted">가장 높았던 종합</span><Attr v={retired.peakOvr} /></li>
                <li><span className="muted">우승</span><span>{retired.titles}번</span></li>
                {retired.honors.length > 0 && <li><span className="muted">수상</span><span>{retired.honors.join(' · ')}</span></li>}
              </ul>
            </Panel>
          </>
        ) : <p className="muted">선수를 찾지 못했습니다.</p>}
      </div>
    );
  }
  const { p, teamId, abroad } = found;
  const ovr = ovrOf(p);
  const ahead = p.age <= 27 ? Math.round(upside(p)) : 0;
  const mine = teamId === c.userTeamId;
  const seasons = [...p.career].reverse();

  return (
    <div className="page">
      <div className="row between profile-nav">
        <button ref={back} className="btn small ghost" onClick={() => act('openPlayer', null)}><Icon name="back" />돌아가기</button>
        <span className="row" style={{ gap: 8 }}>
          {teamId && !mine && !abroad && tradeOpen(c) && <button className="btn small" onClick={() => act('tradeWith', teamId, p.id)}><Icon name="swap" />트레이드 제안</button>}
          {teamId && !mine && <button className="btn small ghost" onClick={() => { act('openPlayer', null); act('openTeam', teamId); }}>{teamName(c, teamId)} 로스터<Icon name="next" /></button>}
        </span>
      </div>

      <div className="profile-head">
        <div className="profile-photo">
          <Portrait name={p.name} size={phone ? 120 : 176} />
        </div>
        <div className="who">
          <span className="row">
            {teamId ? <><Crest id={teamId} season={c.season} size={20} /><span className="muted">{teamName(c, teamId)}{abroad ? ` · 해외 (${p.arrives}년 합류)` : ''}</span></> : <span className="pill">자유계약</span>}
          </span>
          <h1>{nameOf(p, S.nameStyle)}</h1>
          <div className="row">
            <PosBadge pos={p.pos} /><span>{POS_NAME[p.pos]}</span><span className="muted">·</span><span>{p.age}세</span><span className="muted">·</span>
            <span>{p.exp ? `${p.exp + 1}년차` : '신인'}</span>
            {p.injuredDays > 0 && <span className="pill bad">{outLabel(p)}</span>}
          </div>
          <div className="row"><span className="pill club" title={ballInfo(p)}>{ballLabel(p)}</span><span className="pill" title={TRAITS[traitOf(p)].info}>{TRAITS[traitOf(p)].label}</span><span className="muted">{S.nameStyle === 'en' ? p.name : p.en}</span></div>
          {p.draft && <div className="row muted">{p.draft.year} 드래프트 {p.draft.round}라운드 {p.draft.pick}순위 · {teamName(c, p.draft.teamId)}</div>}
        </div>
        <div className="ratings-sum">
          <div>종합<Attr v={ovr} big /></div>
          {ahead > 0 && <div title="나이와 지금까지의 성장으로 본 앞날입니다. 출전 시간·훈련·코치진에 따라 달라집니다.">성장 전망<b className="good">+{ahead}</b></div>}
          {mine && p.scouted != null && <div title="드래프트 때 우리 스카우트가 본 전성기 수준">드래프트 때 평가<b>{Math.round(p.scouted)}</b></div>}
          <div>컨디션 {Math.round(p.condition)}<CondBar value={p.condition} /></div>
          {mine && <div title="60이 보통입니다. 기대와 견준 승패, 출전 시간, 훈련 강도, 감독의 결정에 따라 오르내리고, 경기력에 영향을 줍니다.">사기 {Math.round(moraleOf(p))}<b className={moraleTone(moraleOf(p))}>{moraleLabel(moraleOf(p))}</b></div>}
          {mine && p.extraDev ? <div title="감독의 결정(개인 훈련·멘토 등)으로 이번 시즌 육성 배율에 더한 몫. 시즌이 끝날 때 성장에 쓰입니다.">결정의 몫<b className="good">성장 +{Math.round(p.extraDev * 100)}%</b></div> : null}
          <div>연봉<b>{money(c.season, p.contract.salary)}</b><span className="muted">{p.contract.years > 0 ? `${p.contract.years}년 남음${p.contract.rookie ? ' · 신인 계약' : ''}` : '계약 없음'}{p.contract.ext ? ` · 연장 ${p.contract.ext.years}년 ${money(c.season + p.contract.years, p.contract.ext.salary)}` : ''}</span></div>
        </div>
      </div>

      {mine && !abroad && <PlayerPlan key={p.id} S={S} act={act} p={p} />}
      <div className="split">
        <div className="stack">
          <Panel title="능력치">
            <div className="attr-cols">
              {ATTR_GROUPS.map((g) => (
                <div key={g.title} className="attr-col">
                  <h3>{g.title}</h3>
                  {g.keys.map((k) => <div key={k} className="attr-row"><span>{RATING_SHORT[k]}</span><Attr v={p.ratings[k]} /></div>)}
                  {g.title === '수비' && p.ratings.blk != null && <div className="attr-row"><span>블록</span><Attr v={p.ratings.blk} /></div>}
                </div>
              ))}
            </div>
            <p className="hint">색이 푸를수록 뛰어납니다. 능력치는 시즌이 끝날 때 나이·출전 시간·훈련 강도·코치진에 따라 한꺼번에 오르내립니다.</p>
          </Panel>
          <Panel title="공 쓰임">
            <dl className="ball-legend-1">
              <dt>{BALL_TYPE_LABEL[ballType(p)]}</dt><dd>{BALL_TYPE_INFO[ballType(p)]}</dd>
              <dt>오프볼 {'하중상'[offBallGrade(p)]}</dt><dd>{OFF_BALL_INFO[offBallGrade(p)]}.</dd>
            </dl>
            <p className="hint">전성기의 기록에서 매긴 공 쓰는 방식입니다. 주전 다섯의 짜임은 전술·훈련의 '선발'에서 봅니다.</p>
          </Panel>
          {p.honors && p.honors.length > 0 && (
            <Panel title="수상">
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{p.honors.map((h, i) => <span key={i} className="pill">{h}</span>)}</div>
            </Panel>
          )}
        </div>
        <div className="stack">
          <Panel title={`${seasonLabel(c.season)} 시즌`}>
            <ul className="lines">
              <li><span className="muted">경기 (선발)</span><span>{p.stats.gp} ({p.stats.gs})</span></li>
              <li><span className="muted">출전</span><span>{mpg(p.stats)}분</span></li>
              <li><span className="muted">평균</span><span>{line(p.stats)}</span></li>
              <li><span className="muted">야투 · 3점 · 자유투</span><span>{pctOf(p.stats.fgm, p.stats.fga)} · {pctOf(p.stats.tpm, p.stats.tpa)} · {pctOf(p.stats.ftm, p.stats.fta)}</span></li>
              <li><span className="muted">가로채기 · 블록 · 실책</span><span>{avg(p.stats, 'stl')} · {avg(p.stats, 'blk')} · {avg(p.stats, 'tov')}</span></li>
            </ul>
          </Panel>
          <GrowthHistory history={c.history} id={p.id} />
          <Panel title="커리어" flush>
            {seasons.length ? (
              <div className="table-wrap"><table className="data">
                <thead><tr><th className="l">시즌</th><th className="l">구단</th><th>나이</th><th>경기</th><th>분</th><th>득점</th><th>리바</th><th>어시</th><th>종합</th></tr></thead>
                <tbody>
                  {seasons.map((s) => (
                    <tr key={s.season}>
                      <td className="l">{seasonLabel(s.season)}</td>
                      <td className="l">{[...(s.teams ?? []), s.teamId].map((t) => t).filter((t, i, a) => a.indexOf(t) === i).join('·')}</td>
                      <td>{s.age}</td><td>{s.gp}</td><td>{mpg(s)}</td><td><b>{avg(s, 'pts')}</b></td>
                      <td>{s.gp ? (rebounds(s) / s.gp).toFixed(1) : '0.0'}</td><td>{avg(s, 'ast')}</td><td><Attr v={s.ovr} /></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            ) : <p className="muted pad">이 세계에서 마친 시즌이 아직 없습니다.</p>}
          </Panel>
        </div>
      </div>
    </div>
  );
}
