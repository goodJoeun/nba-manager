// 기록실: 시즌마다의 우승·수상·드래프트 1순위, 구단별 우승, 은퇴한 큰 선수들
import { useState } from 'react';
import { teamName } from '@/game/nba/league';
import { seasonLabel } from '@/game/nba/calendar';
import { HONOR } from '@/game/nba/awards';
import { PageTitle, Panel, Seg, usePhone } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';

const VIEWS = { seasons: '시즌', titles: '구단별 우승', legends: '은퇴한 선수' };

export default function RecordsView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const [view, setView] = useState<keyof typeof VIEWS>('seasons');
  const seasons = [...c.history].reverse();
  const titles = Object.entries(c.titles).sort((a, b) => b[1] - a[1]);
  const legends = [...c.retired].sort((a, b) => b.peakOvr - a.peakOvr || b.pts - a.pts).slice(0, 40);
  const mine = c.history.map((h) => ({ h, me: h.standings.find((x) => x.teamId === c.userTeamId) })).filter((x) => x.me);
  return (
    <div className="page">
      <PageTitle title="기록실" sub={`이 세계의 ${c.history.length}시즌`} />
      <Seg label="기록 종류" options={VIEWS} value={view} onChange={(v) => setView(v as keyof typeof VIEWS)} />
      {view === 'seasons' && (
        <>
          {mine.length > 0 && (
            <Panel title="우리 구단" flush>
              <div className="table-wrap"><table className="data">
                <thead><tr><th className="l">시즌</th><th>승</th><th>패</th><th>시드</th><th className="l">플레이오프</th></tr></thead>
                <tbody>
                  {[...mine].reverse().map(({ h, me }) => (
                    <tr key={h.season}>
                      <td className="l">{seasonLabel(h.season)}</td><td>{me!.wins}</td><td>{me!.losses}</td><td>{me!.seed ?? '-'}</td>
                      <td className="l">{me!.round === 5 ? <b className="good">우승</b> : me!.round === 4 ? '파이널' : me!.round === 3 ? '콘퍼런스 결승' : me!.round === 2 ? '콘퍼런스 준결승' : me!.round === 1 ? '1라운드' : <span className="faint">탈락</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </Panel>
          )}
          <Panel title="시즌별 우승과 수상" flush>
            {seasons.length ? (
              <div className="table-wrap"><table className="data">
                <thead><tr><th className="l">시즌</th><th className="l">우승</th><th className="c">파이널</th><th className="l">{HONOR.mvp}</th>{!phone && <><th className="l">{HONOR.finalsMvp}</th><th className="l">{HONOR.roy}</th><th className="l">1순위</th></>}</tr></thead>
                <tbody>
                  {seasons.map((h) => {
                    const n = (id?: string) => (id ? <button className="name-link" onClick={() => act('openPlayer', id)}>{h.names[id] ?? id}</button> : '-');
                    const first = h.draft?.[0];
                    return (
                      <tr key={h.season} className={h.champion === c.userTeamId ? 'me' : ''}>
                        <td className="l">{seasonLabel(h.season)}</td>
                        <td className="l"><span className="row"><Crest id={h.champion} season={h.season} size={18} />{teamName(c, h.champion)}</span></td>
                        <td className="c">{h.finals[0]}-{h.finals[1]} <span className="faint">{teamName(c, h.runnerUp)}</span></td>
                        <td className="l">{n(h.awards.mvp)}</td>
                        {!phone && <><td className="l">{n(h.awards.finalsMvp)}</td><td className="l">{n(h.awards.roy)}</td>
                          <td className="l">{first ? <>{first.name} <span className="faint">{teamName(c, first.teamId)}</span></> : '-'}</td></>}
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            ) : <p className="muted pad">첫 시즌이 끝나면 여기에 우승과 수상이 쌓입니다.</p>}
          </Panel>
        </>
      )}
      {view === 'titles' && (
        <Panel title="구단별 우승 (이 세계)">
          {titles.length ? (
            <ul className="lines">
              {titles.map(([id, n]) => <li key={id} className={id === c.userTeamId ? 'me' : ''}><span className="row"><Crest id={id} season={c.season} size={20} />{teamName(c, id)}</span><b>{n}번</b></li>)}
            </ul>
          ) : <p className="muted">아직 우승한 구단이 없습니다.</p>}
        </Panel>
      )}
      {view === 'legends' && (
        <Panel title="은퇴한 선수 (가장 높았던 종합 순)" flush>
          {legends.length ? (
            <div className="table-wrap"><table className="data">
              <thead><tr><th className="l name">선수</th><th className="l">시즌</th><th>경기</th><th>득점</th><th>최고 종합</th><th>우승</th>{!phone && <th className="l">수상</th>}</tr></thead>
              <tbody>
                {legends.map((r) => (
                  <tr key={r.id} className="click" onClick={() => act('openPlayer', r.id)}>
                    <td className="l name"><button type="button" className="name-link">{S.nameStyle === 'en' ? r.en : r.name}</button></td>
                    <td className="l">{r.from}~{r.to}</td><td>{r.gp}</td><td>{r.gp ? (r.pts / r.gp).toFixed(1) : '-'}</td><td>{r.peakOvr}</td><td>{r.titles || ''}</td>
                    {!phone && <td className="l muted">{r.honors.filter((h) => !h.endsWith(HONOR.title)).slice(0, 4).join(' · ')}</td>}
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : <p className="muted pad">아직 은퇴한 선수가 없습니다.</p>}
        </Panel>
      )}
    </div>
  );
}
