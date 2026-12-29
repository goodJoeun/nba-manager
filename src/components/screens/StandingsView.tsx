// 순위·플레이오프: 콘퍼런스 순위표(플레이오프에 나가는 자리 표시)와 플레이오프 대진
import { useState } from 'react';
import { clubsOf, teamName } from '@/game/nba/league';
import { seriesOver, seriesWinner } from '@/game/nba/playoffs';
import { seasonRules } from '@/game/nba/rules';
import { ROUND_NAME, seasonLabel } from '@/game/nba/calendar';
import type { Conference, NbaCareer, Series } from '@/game/nba/types';
import type { Act } from '@/state/useGame';
import { PageTitle, Panel, Seg, usePhone } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';
import { gamesBehind, winPct } from '@/components/shared/nba';

const CONF: Record<Conference, string> = { east: '동부', west: '서부' };

function Table({ c, conf, act }: { c: NbaCareer; conf: Conference; act: Act }) {
  const rules = seasonRules(c.season);
  const cut = rules.playIn ? 6 : 8; // 바로 나가는 자리 (플레이인이면 7~10위가 플레이인)
  const rows = clubsOf(c.season).filter((x) => x.conference === conf).map((x) => ({ id: x.id, r: c.standings[x.id] })).filter((x) => x.r)
    .sort((a, b) => (c.playoffs?.seeds[a.id] ?? 99) - (c.playoffs?.seeds[b.id] ?? 99) || winPct(b.r) - winPct(a.r) || (b.r.pf - b.r.pa) - (a.r.pf - a.r.pa));
  return (
    <div className="table-wrap"><table className="data">
      <thead><tr><th className="l name">{CONF[conf]}</th><th>승</th><th>패</th><th>승률</th><th>승차</th><th>홈</th><th>연속</th><th>득실</th></tr></thead>
      <tbody>
        {rows.map((x, i) => {
          const diff = x.r.w + x.r.l ? (x.r.pf - x.r.pa) / (x.r.w + x.r.l) : 0;
          return (
            <tr key={x.id} className={`${x.id === c.userTeamId ? 'me' : ''} ${i === cut - 1 || (rules.playIn && i === 9) ? 'cut' : ''}`}>
              <td className="l name"><span className="row"><span className="faint num">{i + 1}</span><Crest id={x.id} season={c.season} size={18} /><button className="name-link" onClick={() => act('openTeam', x.id)}>{teamName(c, x.id)}</button></span></td>
              <td>{x.r.w}</td><td>{x.r.l}</td><td>{winPct(x.r).toFixed(3).replace(/^0/, '')}</td><td>{gamesBehind(rows[0].r, x.r) || '-'}</td>
              <td>{x.r.homeW}-{x.r.homeL}</td>
              <td className={x.r.streak > 0 ? 'good' : x.r.streak < 0 ? 'bad' : ''}>{x.r.streak > 0 ? `${x.r.streak}연승` : x.r.streak < 0 ? `${-x.r.streak}연패` : '-'}</td>
              <td className={diff > 0 ? 'good' : diff < 0 ? 'bad' : ''}>{diff > 0 ? '+' : ''}{diff.toFixed(1)}</td>
            </tr>
          );
        })}
      </tbody>
    </table></div>
  );
}

function SeriesLine({ c, s, act }: { c: NbaCareer; s: Series; act: Act }) {
  const win = seriesWinner(s);
  const seed = (id: string) => c.playoffs?.seeds[id];
  const side = (id: string, w: number) => (
    <span className={`row ${win === id ? 'win' : win ? 'faint' : ''}`}>
      <span className="faint num">{seed(id)}</span><Crest id={id} season={c.season} size={18} />
      <button className="name-link" onClick={() => act('openTeam', id)}>{teamName(c, id)}</button><b>{w}</b>
    </span>
  );
  return (
    <li className={s.high === c.userTeamId || s.low === c.userTeamId ? 'me' : ''}>
      {side(s.high, s.wins[0])}
      <span className="muted">{seriesOver(s) ? '끝' : `${s.bestOf}전`}</span>
      {side(s.low, s.wins[1])}
    </li>
  );
}

export default function StandingsView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const [detail, setDetail] = useState(false);
  const me = clubsOf(c.season).find((x) => x.id === c.userTeamId)?.conference ?? 'east';
  const [conf, setConf] = useState<Conference>(me);
  const po = c.playoffs;
  const rounds = po ? [...new Set(po.series.map((s) => s.round))].sort((a, b) => b - a) : [];
  return (
    <div className="page league-page">
      <PageTitle title="순위·플레이오프" sub={`${seasonLabel(c.season)} · ${c.phase === 'regular' ? '정규 시즌' : c.phase === 'playoffs' ? `플레이오프 ${ROUND_NAME[po?.round ?? 1]}` : '시즌 종료'}`} />
      {po && (
        <Panel title={po.champion ? `플레이오프 · 우승 ${teamName(c, po.champion)}` : '플레이오프'}>
          {po.playIn && po.playIn.some((f) => !f.home.startsWith('?')) && !po.series.length && (
            <>
              <h3 className="hint">플레이인 토너먼트</h3>
              <ul className="lines results">
                {po.playIn.map((f) => (
                  <li key={f.playIn}>
                    <span>{f.home.startsWith('?') ? '미정' : teamName(c, f.home)}</span>
                    <span className="score">{f.score ? `${f.score[0]} - ${f.score[1]}` : 'vs'}</span>
                    <span className="r">{f.away.startsWith('?') ? '미정' : teamName(c, f.away)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {rounds.map((r) => (
            <div key={r}>
              <h3 className="hint">{ROUND_NAME[r]}</h3>
              <ul className="lines series">
                {po.series.filter((s) => s.round === r).map((s) => <SeriesLine key={`${s.high}-${s.low}`} c={c} s={s} act={act} />)}
              </ul>
            </div>
          ))}
        </Panel>
      )}
      {phone ? (
        <>
          <Seg label="콘퍼런스" options={CONF} value={conf} onChange={(v) => setConf(v as Conference)} />
          <Panel title={`${CONF[conf]} 콘퍼런스`} className={detail ? 'league-detail' : 'league-rank'} flush
            action={<button className="btn ghost small" onClick={() => setDetail(!detail)}>{detail ? '승패 보기' : '세부 기록'}</button>}>
            <Table c={c} conf={conf} act={act} /></Panel>
        </>
      ) : (
        <div className="split">
          <Panel title="동부 콘퍼런스" flush><Table c={c} conf="east" act={act} /></Panel>
          <Panel title="서부 콘퍼런스" flush><Table c={c} conf="west" act={act} /></Panel>
        </div>
      )}
      <p className="hint">콘퍼런스마다 {seasonRules(c.season).playIn ? '1~6위가 플레이오프에 바로 나가고 7~10위가 플레이인 토너먼트를 치릅니다' : '8개 구단이 플레이오프에 나갑니다'}. 굵은 선이 그 경계입니다.</p>
    </div>
  );
}
