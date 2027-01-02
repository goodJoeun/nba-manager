import { GrowthReport, SeriesPlan } from './StaffNotes';
// 홈: 다음 경기, 콘퍼런스 순위의 우리 자리, 최근 경기, 팀 기록 1위, 최근 소식
import { startersOf, clubsOf, teamName, tradeOpen } from '@/game/nba/league';
import { ovrOf, rebounds } from '@/game/nba/player';
import { dateLabel, seasonLabel } from '@/game/nba/calendar';
import { moraleLabel, moraleTone, outLabel, teamMorale } from '@/game/nba/people';
import { GOAL_LABEL, goalStatus, OWNER, trustLabel, trustTone } from '@/game/nba/owner';
import { myPick } from '@/state/useGame';
import type { ViewProps } from '@/components/shared/ui';
import { Attr, FormPills, Icon, PageTitle, Panel, PosBadge, usePhone } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';
import { gamesBehind, nameOf, nextGameOf, playoffStatus, userTeam, winPct } from '@/components/shared/nba';

export default function HomeView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const team = userTeam(c);
  const waiting = (c.offers ?? []).filter((o) => o.status === 'open').length; // AI 구단이 낸 트레이드 제안
  const goal = c.goal?.team === team.id ? c.goal : undefined; // 구단주의 목표 (해임 뒤 새 구단을 고르는 동안에는 지난 시즌 것)
  const status = goalStatus(c);
  const trust = c.trust ?? OWNER.start;
  const me = team.id;
  const rec = c.standings[me];
  const next = nextGameOf(c);
  const po = playoffStatus(c);
  const diagnosis = S.inbox.find((m) => m.kind === 'diagnosis');
  const conf = clubsOf(c.season).find((x) => x.id === me)!.conference;
  const table = clubsOf(c.season).filter((x) => x.conference === conf).map((x) => ({ id: x.id, r: c.standings[x.id] })).filter((x) => x.r)
    .sort((a, b) => winPct(b.r) - winPct(a.r) || (b.r.pf - b.r.pa) - (a.r.pf - a.r.pa));
  const pos = table.findIndex((x) => x.id === me);
  const count = phone ? 3 : 7;
  const start = Math.max(0, Math.min(pos - Math.floor(count / 2), table.length - count));
  const around = table.slice(start, start + count);
  const played = c.schedule.filter((f) => f.score && (f.home === me || f.away === me));
  const recent = played.slice(-5).reverse();
  const form = played.map((f) => (f.home === me ? f.score![0] > f.score![1] : f.score![1] > f.score![0])).reverse();
  const hurt = team.players.filter((p) => p.injuredDays > 0);
  const lead = (k: 'pts' | 'reb' | 'ast') => {
    const v = (p: typeof team.players[number]) => (p.stats.gp ? (k === 'reb' ? rebounds(p.stats) : p.stats[k]) / p.stats.gp : 0);
    const best = [...team.players].sort((a, b) => v(b) - v(a))[0];
    return best && best.stats.gp ? { p: best, v: v(best).toFixed(1) } : null;
  };
  const news = S.inbox.slice(0, phone ? 3 : 5);
  const champ = c.history.at(-1);

  return (
    <div className="page home-feed">
      {phone ? <div className="home-season">{seasonLabel(c.season)} 시즌 <b>{conf === 'east' ? '동부' : '서부'} {pos + 1}위</b></div> : <PageTitle title="홈" sub={`${seasonLabel(c.season)} 시즌 · ${rec ? `${rec.w}승 ${rec.l}패` : ''}${pos >= 0 ? ` · ${conf === 'east' ? '동부' : '서부'} ${pos + 1}위` : ''}`} />}

      {c.phase === 'draft' && (
        <div className="notice">
          <Icon name="alert" />
          <span><b>{c.draft?.year} 드래프트</b>{myPick(c) ? ' · 우리 차례입니다. 드래프트 화면에서 지명하세요.' : ' · 지명이 진행 중입니다.'}</span>
          <button className="btn primary small" onClick={() => act('screen', 'draft')}>드래프트로</button>
        </div>
      )}
      {c.finished && (
        <div className="notice good">
          <Icon name="records" />
          {c.ended === 'quit'
            ? <span><b>감독 생활을 마쳤습니다</b> · 기록실의 결산에서 {c.history.length}시즌을 돌아볼 수 있습니다.</span>
            : <span><b>실제 역사 구간({seasonLabel(c.history[0]?.season ?? c.season)}~{seasonLabel(c.lastSeason)})이 끝났습니다</b> · 기록실의 결산에서 {c.history.length}시즌을 돌아볼 수 있습니다. 이어서 하면 {c.lastSeason + 1}년 드래프트부터 이 세계가 만든 선수들이 들어옵니다.</span>}
          <div className="notice-acts">
            <button className="btn primary small" onClick={() => act('recordsTab', 'summary')}>결산 보기</button>
            {c.ended !== 'quit' && <button className="btn small" onClick={() => act('continueGame')}>이어서 하기</button>}
          </div>
        </div>
      )}
      {c.phase === 'market' && (
        <div className="notice">
          <Icon name="alert" />
          <span><b>{c.market?.season} FA 시장</b> · 자유계약 선수에게 제안을 내고 시장을 여세요. 프런트에 맡길 수도 있습니다.</span>
          <button className="btn primary small" onClick={() => act('screen', 'contract')}>FA 시장으로</button>
        </div>
      )}

      <div className="dash">
        <Panel title="다음 경기" className="span-6" action={phone && next ? <span className="game-time">{next.home ? '홈' : '원정'} · {next.timeLabel}</span> : undefined}>
          {next && phone ? (
            <div className="matchup">
              {[me, next.opponentId].map((id) => (
                <button key={id} onClick={() => act('openTeam', id)}>
                  <Crest id={id} season={c.season} size={56} />
                  <b>{teamName(c, id)}</b>
                  {c.standings[id] && <small>{c.standings[id].w}승 {c.standings[id].l}패</small>}
                </button>
              ))}
              <strong>VS</strong>
            </div>
          ) : next ? (
            <div className="versus">
              <b>{next.label}</b>
              <p className="muted">{next.home ? '홈 경기' : '원정 경기'}{next.inDays > 0 ? ` · ${next.inDays}일 뒤` : ''}</p>
              {/* 결과만 보기가 기본이고(진행 버튼), 고비가 되는 경기는 경기장에서 직접 지휘한다 (docs/NBA_PLAN.md 4.4절) */}
              <div className="row next-command">
                <button className="btn primary small" disabled={Boolean(S.sim)} onClick={() => act('command')}><Icon name="ball" />직접 지휘</button>
                <span className="hint">{next.inDays === 0 ? '경기장에서 1쿼터부터 직접 지휘합니다.' : '경기 날까지 보낸 뒤 경기장으로 갑니다.'}</span>
              </div>
            </div>
          ) : (
            <p className="muted">{po ? po.wait : c.phase === 'regular' ? '남은 경기가 없습니다.' : '다음 시즌을 기다립니다.'}</p>
          )}
          {next && <SeriesPlan S={S} act={act} />}
          {/* 플레이오프: 우리 시리즈의 전적. 최근 5경기 표시는 정규 시즌 것이라 플레이오프 동안에는 뺀다 */}
          {po?.series && <button className="line-btn" onClick={() => act('screen', 'standings')}><span><b>{po.series}</b></span><span className="muted">대진 보기</span></button>}
          {!po && recent.length > 0 && <FormPills results={form} />}
        </Panel>

        <Panel title={`${conf === 'east' ? '동부' : '서부'} 순위`} className="span-6" action={<button className="btn ghost small" onClick={() => act('screen', 'standings')}>전체</button>}>
          <div className="table-wrap"><table className="data rank-preview">
            <thead><tr><th className="l name">구단</th><th>승</th><th>패</th><th>승률</th><th>승차</th></tr></thead>
            <tbody>
              {around.map((x) => (
                <tr key={x.id} className={x.id === me ? 'me' : ''}>
                  <td className="l name"><span className="faint num">{table.indexOf(x) + 1}</span> <button className="name-link" onClick={() => act('openTeam', x.id)}>{teamName(c, x.id)}</button></td>
                  <td>{x.r.w}</td><td>{x.r.l}</td><td>{winPct(x.r).toFixed(3).replace(/^0/, '')}</td><td>{gamesBehind(table[0].r, x.r) || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Panel>

        <Panel title="최근 경기" className="span-6" action={<button className="btn ghost small" onClick={() => act('screen', 'schedule')}>일정</button>}>
          {recent.length ? (
            <ul className="lines results">
              {recent.map((f) => {
                const home = f.home === me;
                const [us, them] = home ? f.score! : [f.score![1], f.score![0]];
                return (
                  <li key={`${f.day}-${f.home}`} className="me">
                    <span className="faint">{dateLabel(c.season, f.day)}</span>
                    <span>{home ? 'vs' : '@'} {teamName(c, home ? f.away : f.home)}</span>
                    <span className={`score ${us > them ? 'good' : 'bad'}`}>{us > them ? '승' : '패'} {us}-{them}</span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted">아직 치른 경기가 없습니다.</p>}
        </Panel>

        <Panel title="팀 기록" className="span-6" action={<button className="btn ghost small" onClick={() => act('screen', 'squad')}>선수단</button>}>
          <ul className="lines">
            {(['pts', 'reb', 'ast'] as const).map((k) => {
              const x = lead(k);
              return <li key={k}><span className="muted">{k === 'pts' ? '득점' : k === 'reb' ? '리바운드' : '어시스트'} 1위</span>{x ? <span><button className="name-link" onClick={() => act('openPlayer', x.p.id)}>{nameOf(x.p, S.nameStyle)}</button> <b>{x.v}</b></span> : <span className="faint">-</span>}</li>;
            })}
            <li><span className="muted">결장</span><span>{hurt.length ? hurt.map((p) => `${nameOf(p, S.nameStyle)} (${outLabel(p)})`).join(', ') : '없음'}</span></li>
            {/* 지난 시즌이 끝날 때 코치진이 보낸 전력 진단의 판정 (news.ts diagnosisNews). 누르면 그 소식을 연다 */}
            {diagnosis && <li><span className="muted">전력 진단</span><span><button className="name-link" title={diagnosis.summary} onClick={() => { act('screen', 'inbox'); act('openMessage', diagnosis.id); }}>{diagnosis.title.replace(/^전력 진단: /, '')}</button></span></li>}
            {tradeOpen(c) && <li><span className="muted">트레이드 제안</span><span>{waiting ? <button className="name-link" onClick={() => act('screen', 'trade')}>답을 기다리는 제안 {waiting}건</button> : '없음'}</span></li>}
            {goal && <li><span className="muted">구단주 목표</span><span title="개막 전 전력과 구단 수준으로 정한 올해 목표입니다. 정규 시즌 중의 형편은 콘퍼런스 순위로 가늠합니다.">{GOAL_LABEL[goal.tier]}{status && <> · <b className={status.tone}>{status.text}</b></>}</span></li>}
            {goal && <li><span className="muted">구단주 신임</span><span title={`시즌이 끝나면 목표와 견줘 오르내립니다. ${c.firing ? '바닥나면 해임됩니다.' : "'해임 없음'으로 시작해 바닥나도 자리를 지킵니다."}`}><b className={trustTone(trust)}>{trustLabel(trust)}</b> <span className="faint">{trust}{c.firing ? '' : ' · 해임 없음'}</span></span></li>}
            <li><span className="muted">팀 사기</span><span title="60이 보통입니다. 기대와 견준 승패, 출전 시간, 훈련 강도, 감독의 결정에 따라 오르내리고, 경기력에 영향을 줍니다."><b className={moraleTone(teamMorale(team))}>{moraleLabel(teamMorale(team))}</b> <span className="faint">{Math.round(teamMorale(team))}</span></span></li>
          </ul>
          <h3 className="hint">예상 선발</h3>
          <ul className="lines">
            {startersOf(c, team).map((p, slot) => (
              <li key={p.id}><span><PosBadge pos={slot + 1} /> <button className="name-link" onClick={() => act('openPlayer', p.id)}>{nameOf(p, S.nameStyle)}</button></span><Attr v={ovrOf(p)} /></li>
            ))}
          </ul>
        </Panel>

        <Panel title="받은 소식" className="span-12" action={<button className="btn ghost small" onClick={() => act('screen', 'inbox')}>모두</button>}>
          <ul className="msg-list">
            {news.map((m) => (
              <li key={m.id}>
                <button type="button" className={`msg-news ${m.unread ? 'unread' : ''}`} onClick={() => { act('screen', 'inbox'); act('openMessage', m.id); }}>
                  <b>{m.title}</b><span className="muted">{m.when} · {m.summary}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        {champ && (
          <Panel title={`지난 시즌 (${seasonLabel(champ.season)})`} className="span-12">
            <div className="row"><Crest id={champ.champion} season={champ.season} size={28} /><span>우승 <b>{teamName(c, champ.champion)}</b> · 파이널 {champ.finals[0]}-{champ.finals[1]} {teamName(c, champ.runnerUp)} · MVP {champ.awards.mvp ? champ.names[champ.awards.mvp] : '-'}</span></div>
            <GrowthReport season={champ} style={S.nameStyle} />
          </Panel>
        )}
      </div>
    </div>
  );
}
